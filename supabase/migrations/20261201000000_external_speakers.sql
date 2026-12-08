-- ============================================================================
-- 20261201000000_external_speakers.sql — 외부 연사 (docs/specs/2026-11-30-external-speakers-design.md)
--
-- 1. seminars·seminar-requests 행에 externalSpeakers·presenterEmails를 채운다.
--    이전의 자유 텍스트 externalPresenters는 원문 그대로 한 항목으로 옮긴다.
--    원래 키는 지우지 않는다: 이 migration과 새 코드 승격 사이에 도는 이전
--    코드가 그 키를 필수로 읽는다. 새 코드는 읽지 않으며 다시 쓸 때 사라진다.
-- 2. app_seminar_managed_by: 세미나를 관리하는 회원 규칙(domain/speakers.ts
--    seminarManagerIds와 같은 규칙).
-- 3. flow_approve_seminar_request: 외부 연사를 speakers 명단에 등록·갱신하고
--    세미나에 명단 id가 붙은 사본과 발표자 이메일을 복사한다.
-- 4. flow_cancel_seminar, flow_save_presenter_attendance: 회원 발표자 대신
--    app_seminar_managed_by로 판정한다(외부 연사만 있으면 신청자).
-- Idempotent — 다시 적용해도 결과가 같다.
-- ============================================================================

create or replace function app_backfill_external_speakers() returns void
language plpgsql set search_path = public as $$
declare
  rows_in jsonb;
  rows_out jsonb;
  s jsonb;
  legacy text;
  changed boolean;
begin
  perform app_lock(array['seminar-requests', 'seminars']);

  rows_in := app_rows('seminars'); rows_out := '[]'::jsonb; changed := false;
  for s in select value from jsonb_array_elements(rows_in) loop
    if not s ? 'externalSpeakers' then
      legacy := btrim(coalesce(s ->> 'externalPresenters', ''));
      s := s || jsonb_build_object('externalSpeakers',
        case when legacy = '' then '[]'::jsonb
             else jsonb_build_array(jsonb_build_object(
               'speakerId', null, 'name', legacy,
               'affiliation', '', 'bio', '', 'email', '')) end);
      changed := true;
    end if;
    if not s ? 'presenterEmails' then
      s := s || jsonb_build_object('presenterEmails', '{}'::jsonb);
      changed := true;
    end if;
    rows_out := rows_out || jsonb_build_array(s);
  end loop;
  if changed then perform app_put('seminars', rows_out); end if;

  rows_in := app_rows('seminar-requests'); rows_out := '[]'::jsonb; changed := false;
  for s in select value from jsonb_array_elements(rows_in) loop
    if not (s ? 'externalSpeakers' and s ? 'presenterEmails') then
      s := jsonb_build_object('externalSpeakers', '[]'::jsonb, 'presenterEmails', '{}'::jsonb) || s;
      changed := true;
    end if;
    rows_out := rows_out || jsonb_build_array(s);
  end loop;
  if changed then perform app_put('seminar-requests', rows_out); end if;
end $$;

-- 세미나를 관리(출석 저장·개설자 취소)하는 회원인가. 회원 발표자가 있으면
-- 그들, 없으면 신청한 회원. 신청 없이 관리자가 만든 기록은 아무도 아니다
-- (관리자 경로는 별도). 호출자가 seminar-requests를 잠근 뒤 부른다.
create or replace function app_seminar_managed_by(p_sem jsonb, p_member text) returns boolean
language sql stable set search_path = public as $$
  select case
    when p_member is null or p_member = '' then false
    when jsonb_array_length(coalesce(p_sem -> 'presenterIds', '[]'::jsonb)) > 0
      then (p_sem -> 'presenterIds') ? p_member
    else exists (
      select 1 from jsonb_array_elements(app_rows('seminar-requests')) r
       where r ->> 'id' = app_nullable(p_sem -> 'sourceRequestId') #>> '{}'
         and r ->> 'requesterId' = p_member)
  end
$$;

-- 승인: 기존 승인(시리즈 연결 포함)은 그대로 두고, 같은 transaction에서
-- 외부 연사를 명단에 반영한 뒤 세미나에 사본을 적는다.
--   p = { id, seminarId, term, speakerIds: [새 명단 id 후보...], now }
-- 명단 id가 있고 명단에 있으면: 신청의 빈 이메일·약력을 명단 값으로 채우고,
-- 명단 행은 신청의 이름·소속과 비어 있지 않은 이메일·약력으로 갱신한다.
-- 없으면: 후보 id로 새 명단 행을 만든다.
do $$ begin
  if to_regprocedure('app_approve_seminar_request_without_speakers(jsonb)') is null then
    alter function flow_approve_seminar_request(jsonb) rename to app_approve_seminar_request_without_speakers;
  end if;
end $$;
create or replace function flow_approve_seminar_request(p jsonb) returns jsonb
language plpgsql set search_path = public as $$
declare
  result     jsonb;
  v_req      jsonb;
  v_seminars jsonb;
  v_sem      jsonb;
  v_speakers jsonb;
  v_row      jsonb;
  ext        jsonb;
  v_out      jsonb := '[]'::jsonb;
  v_new_ids  jsonb := coalesce(p -> 'speakerIds', '[]'::jsonb);
  v_next     int := 0;
  v_now      text := p ->> 'now';
begin
  perform app_require(p, array['id', 'now']);
  perform app_lock(array['seminar-requests', 'seminar-series', 'seminars', 'speakers']);
  v_req := app_find(app_rows('seminar-requests'), p ->> 'id');
  result := app_approve_seminar_request_without_speakers(p);

  v_seminars := app_rows('seminars');
  select s into v_sem from jsonb_array_elements(v_seminars) s
   where s ->> 'sourceRequestId' = p ->> 'id' limit 1;
  if v_sem is null then raise exception 'NOT_FOUND'; end if;
  v_speakers := app_rows('speakers');

  for ext in select value from jsonb_array_elements(coalesce(v_req -> 'externalSpeakers', '[]'::jsonb)) loop
    v_row := app_find(v_speakers, app_nullable(ext -> 'speakerId') #>> '{}');
    if v_row is not null then
      ext := ext || jsonb_build_object(
        'email', coalesce(nullif(ext ->> 'email', ''), v_row ->> 'email', ''),
        'bio', coalesce(nullif(ext ->> 'bio', ''), v_row ->> 'bio', ''));
      v_row := v_row || jsonb_build_object(
        'name', ext -> 'name', 'affiliation', ext -> 'affiliation',
        'email', ext -> 'email', 'bio', ext -> 'bio', 'updatedAt', v_now);
      v_speakers := app_replace(v_speakers, v_row ->> 'id', v_row);
    else
      if v_next >= jsonb_array_length(v_new_ids) then
        raise exception 'VALIDATION_FAILED' using detail = 'speaker-ids-exhausted';
      end if;
      v_row := jsonb_build_object(
        'id', v_new_ids ->> v_next, 'name', ext -> 'name',
        'affiliation', coalesce(ext -> 'affiliation', '""'::jsonb),
        'bio', coalesce(ext -> 'bio', '""'::jsonb),
        'email', coalesce(ext -> 'email', '""'::jsonb),
        'createdAt', v_now, 'updatedAt', v_now);
      v_next := v_next + 1;
      v_speakers := v_speakers || jsonb_build_array(v_row);
      ext := ext || jsonb_build_object('speakerId', v_row -> 'id');
    end if;
    v_out := v_out || jsonb_build_array(ext);
  end loop;

  if jsonb_array_length(v_out) > 0 then perform app_put('speakers', v_speakers); end if;
  -- 기존 승인이 적는 옛 자유 텍스트 칸은 새 세미나에 남기지 않는다.
  v_sem := (v_sem - 'externalPresenters') || jsonb_build_object(
    'externalSpeakers', v_out,
    'presenterEmails', coalesce(v_req -> 'presenterEmails', '{}'::jsonb));
  perform app_put('seminars', app_replace(v_seminars, v_sem ->> 'id', v_sem));
  return result || jsonb_build_object('touched',
    coalesce(result -> 'touched', '[]'::jsonb) || jsonb_build_array('seminars', 'speakers'));
end $$;

-- 개설자 취소: 회원 발표자 대신 세미나 관리자(app_seminar_managed_by). 나머지는
-- 20260928000000_atomic_flows.sql과 같다.
create or replace function flow_cancel_seminar(p jsonb) returns jsonb
language plpgsql set search_path = public as $$
declare
  v_id        text := p ->> 'id';
  v_is_admin  boolean := coalesce((p ->> 'isAdmin')::boolean, false);
  v_seminars  jsonb;
  v_sem       jsonb;
  v_sched     jsonb;
  v_status    text;
  v_started   boolean;
  v_flipped   boolean := false;
  v_announced boolean := false;
  v_events    jsonb;
  v_next      jsonb;
  v_touched   text[] := '{}';
begin
  perform app_require(p, array['id', 'now', 'isAdmin']);
  if not v_is_admin then perform app_require(p, array['memberId']); end if;
  perform app_lock(array['events', 'seminar-requests', 'seminars']);
  v_seminars := app_rows('seminars');
  v_sem := app_find(v_seminars, v_id);
  if v_sem is null then raise exception 'NOT_FOUND'; end if;
  v_status := app_seminar_status(v_sem);
  v_sched := app_nullable(v_sem -> 'schedule');
  v_started := app_seminar_started(v_sem, (p ->> 'now')::timestamptz);

  if not v_is_admin then
    if not app_seminar_managed_by(v_sem, p ->> 'memberId')
       or v_started then
      raise exception 'FORBIDDEN';
    end if;
  elsif v_started and not coalesce((p ->> 'acknowledgeStarted')::boolean, false) then
    raise exception 'CONFLICT';
  end if;

  if v_status <> 'cancelled' then
    v_announced := v_status = 'published' and v_sem ->> 'announcedAt' is not null;
    v_sem := v_sem || jsonb_build_object('publicationStatus', 'cancelled');
    perform app_put('seminars', app_replace(v_seminars, v_id, v_sem));
    v_touched := v_touched || array['seminars'];
    v_flipped := true;
  end if;

  v_events := app_rows('events');
  select coalesce(jsonb_agg(
           case when app_is_seminar_event(e, v_sem) and e ->> 'status' <> 'cancelled'
                then e || jsonb_build_object('status', 'cancelled') else e end
           order by n), '[]'::jsonb)
    into v_next
    from jsonb_array_elements(v_events) with ordinality as x(e, n);
  if v_next <> v_events then
    perform app_put('events', v_next);
    v_touched := v_touched || array['events'];
  end if;

  return jsonb_build_object(
    'touched', to_jsonb(v_touched),
    'seminar', v_sem,
    'flipped', v_flipped,
    'wasAnnounced', v_announced,
    'started', v_started);
end $$;

-- 발표자 출석 저장: 이벤트의 회원 발표자이거나, 그 활동의 세미나를 관리하는
-- 회원(외부 연사만 있는 세미나의 신청자). 나머지는 20260928000000과 같다.
-- presenterId는 저장을 요청한 회원이다.
create or replace function flow_save_presenter_attendance(p jsonb) returns jsonb
language plpgsql set search_path = public as $$
declare
  v_event_id text := p ->> 'eventId';
  v_selected jsonb := p -> 'attendeeIds';
  v_event    jsonb;
  v_pool     jsonb;
  v_acts     jsonb;
  v_act      jsonb;
  v_next     jsonb;
begin
  perform app_require(p, array['eventId', 'presenterId', 'attendeeIds', 'seminarTypes']);
  if jsonb_typeof(v_selected) <> 'array' or jsonb_typeof(p -> 'seminarTypes') <> 'array' then
    raise exception 'VALIDATION_FAILED';
  end if;
  perform app_lock(array['activities']);
  perform 1 from app_tables where name in ('events', 'seminar-requests', 'seminars')
   order by name for share;

  -- Member-visible, as services/visibility.ts getMemberVisibleEvents: not
  -- cancelled, and not on the activity of a seminar that is not published.
  -- (Its other half — every event of the activity cancelled — cannot hold
  -- for an event that is not cancelled itself.)
  v_event := app_find(app_rows('events'), v_event_id);
  if v_event is null or v_event ->> 'status' = 'cancelled'
     or exists (select 1 from jsonb_array_elements(app_rows('seminars')) s
                 where s ->> 'activityId' = v_event ->> 'activityId'
                   and app_seminar_status(s) <> 'published') then
    raise exception 'NOT_FOUND';
  end if;
  if not coalesce(v_event -> 'presenterIds', '[]'::jsonb) ? (p ->> 'presenterId')
     and not exists (select 1 from jsonb_array_elements(app_rows('seminars')) s
                      where s ->> 'activityId' = v_event ->> 'activityId'
                        and app_seminar_managed_by(s, p ->> 'presenterId')) then
    raise exception 'FORBIDDEN';
  end if;
  if not (p -> 'seminarTypes') ? (v_event ->> 'type') then
    raise exception 'VALIDATION_FAILED';
  end if;

  v_acts := app_rows('activities');
  v_act := app_find(v_acts, v_event ->> 'activityId');
  if v_act is null then raise exception 'NOT_FOUND'; end if;
  v_pool := coalesce(v_event -> 'applicantIds', '[]'::jsonb);
  if exists (select 1 from jsonb_array_elements(v_selected) x
              where jsonb_typeof(x) <> 'string' or not v_pool ? (x #>> '{}')) then
    raise exception 'VALIDATION_FAILED';
  end if;

  -- outside-the-pool attendees first, then the selection; first occurrence wins
  select coalesce(jsonb_agg(to_jsonb(id) order by part, n), '[]'::jsonb) into v_next
    from (select distinct on (id) id, part, n
            from (select a.id, 0 as part, a.n
                    from jsonb_array_elements_text(v_act -> 'attendeeIds') with ordinality a(id, n)
                   where not v_pool ? a.id
                  union all
                  select s.id, 1, s.n
                    from jsonb_array_elements_text(v_selected) with ordinality s(id, n)) u
           order by id, part, n) d;

  if v_next = v_act -> 'attendeeIds' then
    return jsonb_build_object('touched', '[]'::jsonb);
  end if;
  perform app_put('activities', app_replace(v_acts, v_act ->> 'id',
    jsonb_set(v_act, '{attendeeIds}', v_next)));
  return jsonb_build_object('touched', jsonb_build_array('activities'));
end $$;

select app_backfill_external_speakers();

do $$ declare f text; begin
  foreach f in array array['app_backfill_external_speakers()',
    'app_seminar_managed_by(jsonb,text)', 'flow_approve_seminar_request(jsonb)',
    'app_approve_seminar_request_without_speakers(jsonb)',
    'flow_cancel_seminar(jsonb)', 'flow_save_presenter_attendance(jsonb)'] loop
    execute format('revoke all on function %s from public', f);
    if exists(select 1 from pg_roles where rolname = 'service_role') then
      execute format('revoke all on function %s from anon, authenticated', f);
      execute format('grant execute on function %s to service_role', f);
    end if;
  end loop;
end $$;
