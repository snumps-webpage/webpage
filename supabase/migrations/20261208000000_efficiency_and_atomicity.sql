-- SQL efficiency, deterministic ordering, and atomic event+activity creation.
-- Preserves all authorization checks established in 20261111000000..20261201000000.

-- 1. O(N) parent lookup & no-op touched list in flow_link_seminar_series.
create or replace function flow_link_seminar_series(p jsonb) returns jsonb
language plpgsql set search_path = public as $$
declare
  sessions jsonb;
  parents jsonb;
  existing_parents jsonb;
  s jsonb;
  next_sessions jsonb := '[]'::jsonb;
  parent_id text;
  changed boolean := false;
  parent_changed boolean := false;
  touched jsonb := '[]'::jsonb;
begin
  perform app_lock(array['seminar-series','seminars']);
  sessions := app_rows('seminars');
  parents := app_rows('seminar-series');
  select coalesce(jsonb_object_agg(x->>'id', true), '{}'::jsonb)
    into existing_parents
    from jsonb_array_elements(parents) x
   where x->>'id' is not null;

  for s in select value from jsonb_array_elements(sessions) loop
    parent_id := coalesce(nullif(s->>'seriesId',''), s->>'id');
    if not (existing_parents ? parent_id) then
      parents := parents || jsonb_build_array(jsonb_build_object(
        'id',parent_id,'title',s->>'title','description',coalesce(s->>'description','')));
      existing_parents := existing_parents || jsonb_build_object(parent_id, true);
      parent_changed := true;
    end if;
    if nullif(s->>'seriesId','') is null or s->>'sessionNo' is null then
      s := s || jsonb_build_object('seriesId',parent_id,'sessionNo',coalesce((s->>'sessionNo')::integer,1));
      changed := true;
    end if;
    next_sessions := next_sessions || jsonb_build_array(s);
  end loop;

  if parent_changed then
    perform app_put('seminar-series',parents);
    touched := touched || jsonb_build_array('seminar-series');
  end if;
  if changed then
    perform app_put('seminars',next_sessions);
    touched := touched || jsonb_build_array('seminars');
  end if;
  return jsonb_build_object('touched',touched);
end $$;

-- 2. O(N) lookup in preserve_seminar_session_metadata trigger (replaces O(N^2) app_find loop).
create or replace function app_preserve_seminar_session_metadata() returns trigger
language plpgsql set search_path = public as $$
declare
  prev_by_id jsonb;
  s jsonb;
  previous jsonb;
  rows_out jsonb := '[]'::jsonb;
begin
  if new.name <> 'seminars' then return new; end if;
  select coalesce(jsonb_object_agg(x->>'id', x), '{}'::jsonb)
    into prev_by_id
    from jsonb_array_elements(coalesce(old.doc->'rows', '[]'::jsonb)) x
   where x->>'id' is not null;

  for s in select value from jsonb_array_elements(coalesce(new.doc->'rows', '[]'::jsonb)) loop
    previous := prev_by_id -> (s->>'id');
    if previous is not null then
      if nullif(s->>'seriesId','') is null and previous->>'seriesId' is not null then
        s := s || jsonb_build_object('seriesId',previous->'seriesId','sessionNo',previous->'sessionNo');
      elsif s->>'sessionNo' is null and previous->>'sessionNo' is not null then
        s := s || jsonb_build_object('sessionNo',previous->'sessionNo');
      end if;
    end if;
    rows_out := rows_out || jsonb_build_array(s);
  end loop;
  new.doc := jsonb_set(new.doc,'{rows}',rows_out);
  return new;
end $$;

-- 3. Remove duplicate app_require_actor call and skip no-op app_put in flow_study_mutation.
create or replace function flow_study_mutation(p jsonb) returns jsonb
language plpgsql set search_path=public as $$
declare
  s jsonb; m jsonb; rows jsonb; next jsonb; e jsonb; a jsonb;
  ids jsonb; target_id text := p->>'memberId'; op text := p->>'op';
  next_status text := p->>'status';
begin
  perform app_lock(array['activities','events','members','private-info','registrations','studies']);
  m := app_require_actor(p->'actor','participate',p->>'term');
  rows := app_rows('studies');
  s := app_find(rows,p->>'studyId');
  if s is null then raise exception 'NOT_FOUND'; end if;
  if op in ('join','leave','accept-transfer','decline-transfer') then
    if target_id is distinct from m->>'id' then raise exception 'FORBIDDEN'; end if;
  else
    if not (coalesce(s->'organizerIds','[]'::jsonb) ? (m->>'id')) and
       not (coalesce(s->'organizerIds','[]'::jsonb) ? coalesce(m->>'legacyMemberId','')) then
      raise exception 'FORBIDDEN';
    end if;
  end if;
  if op <> 'attendance' and s->>'status' in ('finished','cancelled') then
    if op='join' then raise exception 'STUDY_NOT_RECRUITING'; end if;
    raise exception 'CONFLICT' using detail='study-'||(s->>'status');
  end if;
  next := s;
  if op='join' then
    if s->>'status'<>'recruiting' then raise exception 'STUDY_NOT_RECRUITING'; end if;
    if not (s->'participantIds' ? target_id or s->'pendingParticipantIds' ? target_id) then
      next := s || jsonb_build_object('pendingParticipantIds',(s->'pendingParticipantIds')||jsonb_build_array(target_id));
    end if;
  elsif op in ('leave','remove') then
    if s->'organizerIds' ? target_id or (target_id=m->>'id' and s->'organizerIds' ? coalesce(m->>'legacyMemberId','')) then
      raise exception 'CONFLICT'; end if;
    next := s || jsonb_build_object('participantIds',(s->'participantIds')-target_id,'pendingParticipantIds',(s->'pendingParticipantIds')-target_id);
  elsif op='approve-participant' then
    if not (s->'participantIds' ? target_id) then
      if not (s->'pendingParticipantIds' ? target_id) then raise exception 'NOT_FOUND'; end if;
      next := s || jsonb_build_object('participantIds',(s->'participantIds')||jsonb_build_array(target_id),
        'pendingParticipantIds',(s->'pendingParticipantIds')-target_id);
    end if;
  elsif op='status' then
    if ((s->>'status'='recruiting' and next_status in ('ongoing','cancelled')) or
      (s->>'status'='ongoing' and next_status in ('recruiting','finished'))) is not true then raise exception 'CONFLICT' using detail='study-transition'; end if;
    next := s || jsonb_build_object('status',next_status);
    if next_status in ('finished','cancelled') then next := next || jsonb_build_object('pendingParticipantIds','[]'::jsonb,'pendingTransfer',null); end if;
  elsif op='propose-transfer' then
    if target_id=m->>'id' or target_id=coalesce(m->>'legacyMemberId','') then raise exception 'VALIDATION_FAILED'; end if;
    perform app_require_organizer_candidate(target_id);
    if s->'pendingTransfer' <> 'null'::jsonb then raise exception 'CONFLICT'; end if;
    next := s || jsonb_build_object('pendingTransfer',jsonb_build_object('toMemberId',target_id,'requestedAt',p->>'at'));
  elsif op='cancel-transfer' then
    next := s || jsonb_build_object('pendingTransfer',null);
  elsif op in ('accept-transfer','decline-transfer') then
    if s->'pendingTransfer' is null or s->'pendingTransfer'='null'::jsonb then raise exception 'NOT_FOUND'; end if;
    if s->'pendingTransfer'->>'toMemberId' is distinct from m->>'id' then raise exception 'FORBIDDEN'; end if;
    next := case when op='accept-transfer' then app_study_handover(s,m->>'id',false,p->>'at')
      else s || jsonb_build_object('pendingTransfer',null) end;
  elsif op in ('cancel-session','attendance') then
    e := app_find(app_rows('events'),p->>'eventId');
    if e is null or e->>'studyId' is distinct from s->>'id' then raise exception 'NOT_FOUND'; end if;
    if op='cancel-session' then
      perform app_put('events',app_replace(app_rows('events'),e->>'id',e||jsonb_build_object('status','cancelled')));
      return jsonb_build_object('touched',jsonb_build_array('events'));
    end if;
    if e->>'status'='cancelled' then raise exception 'CONFLICT' using detail='session-cancelled'; end if;
    a := app_find(app_rows('activities'),e->>'activityId');
    if a is null or (a->>'studyId' is not null and a->>'studyId' is distinct from s->>'id') then raise exception 'NOT_FOUND'; end if;
    if jsonb_typeof(p->'selectedIds') is distinct from 'array' or exists (
      select 1 from jsonb_array_elements(p->'selectedIds') x
      where jsonb_typeof(x)<>'string' or not (s->'participantIds' @> jsonb_build_array(x))) then raise exception 'VALIDATION_FAILED'; end if;
    -- Match mergeAttendees order: preserve existing outsiders, then selected,
    -- retaining only the first occurrence of each ID.
    select coalesce(jsonb_agg(x order by first_n),'[]'::jsonb) into ids from (
      select x,min(n) first_n from jsonb_array_elements(
        coalesce((select jsonb_agg(v order by ord) from jsonb_array_elements(a->'attendeeIds') with ordinality q(v,ord)
          where not (s->'participantIds' @> jsonb_build_array(v))),'[]'::jsonb) || (p->'selectedIds')) with ordinality q(x,n)
      group by x) chosen;
    perform app_put('activities',app_replace(app_rows('activities'),a->>'id',a||jsonb_build_object('attendeeIds',ids)));
    return jsonb_build_object('touched',jsonb_build_array('activities'));
  else raise exception 'VALIDATION_FAILED';
  end if;
  if next = s then
    return jsonb_build_object('touched','[]'::jsonb);
  end if;
  perform app_put('studies',app_replace(rows,s->>'id',next));
  return jsonb_build_object('touched',jsonb_build_array('studies'));
end $$;

-- 4. Verify actor before revealing study existence in study session flows.
create or replace function flow_create_study_session(p jsonb) returns jsonb
language plpgsql set search_path = public as $$
declare
  v_study_id text := p ->> 'studyId';
  v_key      text := (p ->> 'studyId') || ':' || (p ->> 'date');
  v_actor    jsonb;
  v_study    jsonb;
  v_events   jsonb;
  v_event    jsonb;
  v_acts     jsonb;
  v_act      jsonb;
  v_no       int;
  v_title    text;
  v_touched  text[] := '{}';
begin
  perform app_require(p, array['studyId', 'date', 'activityId', 'eventId', 'pathId', 'attendCode']);
  perform app_lock(array['activities','events','members','private-info','registrations','studies']);
  v_actor := app_require_actor(p->'actor','participate',p->>'term');
  v_study := app_find(app_rows('studies'), v_study_id);
  if v_study is null then raise exception 'NOT_FOUND'; end if;
  if not (coalesce(v_study->'organizerIds','[]'::jsonb) ? (v_actor->>'id')) and
     not (coalesce(v_study->'organizerIds','[]'::jsonb) ? coalesce(v_actor->>'legacyMemberId','')) then
    raise exception 'FORBIDDEN';
  end if;
  if v_study ->> 'status' in ('finished', 'cancelled') then
    raise exception 'CONFLICT' using detail = 'study-' || (v_study ->> 'status');
  end if;

  v_events := app_rows('events');
  select e into v_event from jsonb_array_elements(v_events) e
   where e ->> 'sourceRequestId' = v_key limit 1;
  if v_event is not null and v_event ->> 'status' = 'cancelled' then
    raise exception 'CONFLICT' using detail = 'session-slot-cancelled';
  end if;
  if v_event is not null then
    return jsonb_build_object('touched', '[]'::jsonb, 'event', v_event);
  end if;

  select coalesce(max((e ->> 'sessionNo')::int), 0) + 1 into v_no
    from jsonb_array_elements(v_events) e
   where e ->> 'studyId' = v_study_id;
  v_title := coalesce(nullif(p ->> 'title', ''), (v_study ->> 'title') || ' ' || v_no || '회차');

  v_acts := app_rows('activities');
  select a into v_act from jsonb_array_elements(v_acts) a
   where a ->> 'sourceRequestId' = v_key limit 1;
  if v_act is null then
    v_act := jsonb_build_object(
      'id', p ->> 'activityId',
      'title', v_title,
      'date', jsonb_build_object('start', p ->> 'date', 'end', null),
      'type', '스터디',
      'attendeeIds', '[]'::jsonb,
      'studyId', p ->> 'studyId',
      'sourceRequestId', v_key);
    perform app_put('activities', v_acts || jsonb_build_array(v_act));
    v_touched := v_touched || array['activities'];
  end if;

  v_event := jsonb_build_object(
    'id', p ->> 'eventId',
    'title', v_title,
    'date', jsonb_build_object('start', p ->> 'date', 'end', null),
    'type', '스터디',
    'status', 'active',
    'pathId', p ->> 'pathId',
    'attendCode', p ->> 'attendCode',
    'activityId', v_act ->> 'id',
    'applicantIds', '[]'::jsonb,
    'presenterIds', '[]'::jsonb,
    'studyId', v_study_id,
    'sessionNo', v_no,
    'autoGenerated', coalesce((p ->> 'autoGenerated')::boolean, false),
    'sourceRequestId', v_key);
  perform app_put('events', v_events || jsonb_build_array(v_event));
  v_touched := v_touched || array['events'];

  return jsonb_build_object('touched', to_jsonb(v_touched), 'event', v_event);
end $$;

create or replace function flow_update_study_session(p jsonb) returns jsonb
language plpgsql set search_path = public as $$
declare
  v_actor  jsonb;
  v_study  jsonb;
  v_events jsonb;
  v_event  jsonb;
  v_acts   jsonb;
  v_act    jsonb;
  v_title  text := nullif(p ->> 'title', '');
  v_date   jsonb := case when coalesce(p ->> 'date', '') = '' then null
                         else jsonb_build_object('start', p ->> 'date', 'end', null) end;
begin
  perform app_require(p, array['studyId', 'eventId']);
  perform app_lock(array['activities','events','members','private-info','registrations','studies']);
  v_actor := app_require_actor(p->'actor','participate',p->>'term');
  v_study := app_find(app_rows('studies'), p ->> 'studyId');
  if v_study is null then raise exception 'NOT_FOUND'; end if;
  if not (coalesce(v_study->'organizerIds','[]'::jsonb) ? (v_actor->>'id')) and
     not (coalesce(v_study->'organizerIds','[]'::jsonb) ? coalesce(v_actor->>'legacyMemberId','')) then
    raise exception 'FORBIDDEN';
  end if;
  if v_study ->> 'status' in ('finished', 'cancelled') then
    raise exception 'CONFLICT' using detail = 'study-' || (v_study ->> 'status');
  end if;
  v_events := app_rows('events');
  select e into v_event from jsonb_array_elements(v_events) e
   where e ->> 'id' = p ->> 'eventId' and e ->> 'studyId' = p ->> 'studyId' limit 1;
  if v_event is null then raise exception 'NOT_FOUND'; end if;
  if v_event ->> 'status' = 'cancelled' then
    raise exception 'CONFLICT' using detail = 'session-cancelled';
  end if;

  perform app_put('events', app_replace(v_events, v_event ->> 'id',
    v_event || jsonb_build_object(
      'title', coalesce(v_title, v_event ->> 'title'),
      'date', coalesce(v_date, v_event -> 'date'))));

  v_acts := app_rows('activities');
  v_act := app_find(v_acts, v_event ->> 'activityId');
  if v_act is not null then
    perform app_put('activities', app_replace(v_acts, v_act ->> 'id',
      v_act || jsonb_build_object(
        'title', coalesce(v_title, v_act ->> 'title'),
        'date', coalesce(v_date, v_act -> 'date'))));
  end if;
  return jsonb_build_object('touched', jsonb_build_array('activities', 'events'));
end $$;

create or replace function flow_admin_study_create_session(p jsonb) returns jsonb
language plpgsql set search_path = public as $$
declare
  v_study_id text := p ->> 'studyId';
  v_key      text := (p ->> 'studyId') || ':' || (p ->> 'date');
  v_study    jsonb;
  v_events   jsonb;
  v_event    jsonb;
  v_acts     jsonb;
  v_act      jsonb;
  v_no       int;
  v_title    text;
  v_touched  text[] := '{}';
begin
  perform app_require(p, array['studyId', 'date', 'activityId', 'eventId', 'pathId', 'attendCode']);
  perform app_lock(array['activities','events','members','private-info','registrations','studies']);
  perform app_require_actor(p->'actor','admin');
  v_study := app_find(app_rows('studies'), v_study_id);
  if v_study is null then raise exception 'NOT_FOUND'; end if;

  v_events := app_rows('events');
  select e into v_event from jsonb_array_elements(v_events) e
   where e ->> 'sourceRequestId' = v_key limit 1;
  if v_event is not null and v_event ->> 'status' = 'cancelled' then
    raise exception 'CONFLICT' using detail = 'session-slot-cancelled';
  end if;
  if v_event is not null then
    return jsonb_build_object('touched', '[]'::jsonb, 'event', v_event);
  end if;

  select coalesce(max((e ->> 'sessionNo')::int), 0) + 1 into v_no
    from jsonb_array_elements(v_events) e
   where e ->> 'studyId' = v_study_id;
  v_title := coalesce(nullif(p ->> 'title', ''), (v_study ->> 'title') || ' ' || v_no || '회차');

  v_acts := app_rows('activities');
  select a into v_act from jsonb_array_elements(v_acts) a
   where a ->> 'sourceRequestId' = v_key limit 1;
  if v_act is null then
    v_act := jsonb_build_object(
      'id', p ->> 'activityId',
      'title', v_title,
      'date', jsonb_build_object('start', p ->> 'date', 'end', null),
      'type', '스터디',
      'attendeeIds', '[]'::jsonb,
      'studyId', p ->> 'studyId',
      'sourceRequestId', v_key);
    perform app_put('activities', v_acts || jsonb_build_array(v_act));
    v_touched := v_touched || array['activities'];
  end if;

  v_event := jsonb_build_object(
    'id', p ->> 'eventId',
    'title', v_title,
    'date', jsonb_build_object('start', p ->> 'date', 'end', null),
    'type', '스터디',
    'status', 'active',
    'pathId', p ->> 'pathId',
    'attendCode', p ->> 'attendCode',
    'activityId', v_act ->> 'id',
    'applicantIds', '[]'::jsonb,
    'presenterIds', '[]'::jsonb,
    'studyId', v_study_id,
    'sessionNo', v_no,
    'autoGenerated', coalesce((p ->> 'autoGenerated')::boolean, false),
    'sourceRequestId', v_key);
  perform app_put('events', v_events || jsonb_build_array(v_event));
  v_touched := v_touched || array['events'];

  return jsonb_build_object('touched', to_jsonb(v_touched), 'event', v_event);
end $$;

-- 5. Deterministic attendance ordering in flow_admin_study_session (matches mergeAttendees).
create or replace function flow_admin_study_session(p jsonb) returns jsonb
language plpgsql set search_path = public as $$
declare
  v_study jsonb;
  v_events jsonb;
  v_event jsonb;
  v_acts jsonb;
  v_act jsonb;
  v_result jsonb;
  v_date jsonb;
  v_ids jsonb;
begin
  perform app_require(p, array['studyId', 'auditId', 'auditAt', 'op']);
  perform app_lock(array['activities','events','members','private-info','registrations','studies']);
  perform app_require_actor(p->'actor','admin');
  v_study := app_find(app_rows('studies'), p ->> 'studyId');
  if v_study is null then raise exception 'NOT_FOUND'; end if;
  if p ->> 'op' = 'create' then
    v_result := flow_admin_study_create_session(p);
    -- Idempotent repeat must not append another audit row.
    if v_result -> 'touched' = '[]'::jsonb then return v_result; end if;
    v_event := v_result -> 'event';
  else
    perform app_require(p, array['eventId']);
    v_events := app_rows('events');
    v_event := app_find(v_events, p ->> 'eventId');
    if v_event is null or v_event ->> 'studyId' is distinct from p ->> 'studyId' then
      raise exception 'NOT_FOUND';
    end if;
    if v_event ->> 'status' = 'cancelled' then
      raise exception 'CONFLICT' using detail = 'session-cancelled';
    end if;
    v_acts := app_rows('activities');
    v_act := app_find(v_acts, v_event ->> 'activityId');
    if v_act is null or v_act ->> 'studyId' is distinct from p ->> 'studyId' then
      raise exception 'NOT_FOUND';
    end if;
    if p ->> 'op' = 'cancel' then
      v_event := v_event || jsonb_build_object('status', 'cancelled');
      perform app_put('events', app_replace(v_events, v_event ->> 'id', v_event));
      v_result := jsonb_build_object('touched', jsonb_build_array('events'));
    elsif p ->> 'op' = 'update' then
      v_date := case when coalesce(p ->> 'date', '') = '' then v_event -> 'date'
        else jsonb_build_object('start', p ->> 'date', 'end', null) end;
      v_event := v_event || jsonb_build_object('title', coalesce(nullif(p ->> 'title',''), v_event ->> 'title'), 'date', v_date);
      v_act := v_act || jsonb_build_object('title', v_event ->> 'title', 'date', v_date);
      perform app_put('events', app_replace(v_events, v_event ->> 'id', v_event));
      perform app_put('activities', app_replace(v_acts, v_act ->> 'id', v_act));
      v_result := jsonb_build_object('touched', jsonb_build_array('events','activities'));
    elsif p ->> 'op' = 'attendance' then
      if jsonb_typeof(p -> 'selectedIds') is distinct from 'array' or exists (
        select 1 from jsonb_array_elements(p -> 'selectedIds') x
        where jsonb_typeof(x) <> 'string' or not (v_study -> 'participantIds' @> jsonb_build_array(x))) then
        raise exception 'VALIDATION_FAILED';
      end if;
      -- Match mergeAttendees order: preserve existing outsiders, then selected,
      -- retaining only the first occurrence of each ID.
      select coalesce(jsonb_agg(x order by first_n), '[]'::jsonb) into v_ids from (
        select x, min(n) first_n from jsonb_array_elements(
          coalesce((select jsonb_agg(v order by ord) from jsonb_array_elements(v_act -> 'attendeeIds') with ordinality q(v, ord)
            where not (v_study -> 'participantIds' @> jsonb_build_array(v))), '[]'::jsonb) || (p -> 'selectedIds')
        ) with ordinality q(x, n)
        group by x
      ) chosen;
      perform app_put('activities', app_replace(v_acts, v_act ->> 'id',
        v_act || jsonb_build_object('attendeeIds', v_ids)));
      v_result := jsonb_build_object('touched', jsonb_build_array('activities'));
    else
      raise exception 'VALIDATION_FAILED';
    end if;
  end if;
  perform app_audit(p ->> 'auditId', p ->> 'auditAt', p->'actor'->>'memberId',
    'study.session-' || (p ->> 'op'), 'events', v_event ->> 'id');
  return v_result || jsonb_build_object('event', v_event);
end $$;

-- 6. Atomic event + activity creation (eliminates orphan activity on partial failure).
create or replace function flow_create_event_with_activity(p jsonb) returns jsonb
language plpgsql set search_path = public as $$
declare
  v_activity jsonb := p -> 'activity';
  v_event    jsonb := p -> 'event';
  v_acts     jsonb;
  v_events   jsonb;
begin
  perform app_require(v_activity, array['id', 'title', 'type']);
  perform app_require(v_event, array['id', 'title', 'type', 'activityId', 'pathId', 'attendCode']);
  if v_event ->> 'activityId' is distinct from v_activity ->> 'id' then
    raise exception 'VALIDATION_FAILED';
  end if;
  perform app_lock(array['activities', 'events']);
  v_acts := app_rows('activities');
  v_events := app_rows('events');
  if app_find(v_acts, v_activity ->> 'id') is not null
     or app_find(v_events, v_event ->> 'id') is not null then
    raise exception 'CONFLICT';
  end if;
  perform app_put('activities', v_acts || jsonb_build_array(v_activity));
  perform app_put('events', v_events || jsonb_build_array(v_event));
  return jsonb_build_object(
    'touched', jsonb_build_array('activities', 'events'),
    'event', v_event
  );
end $$;

do $$ declare f text; begin
  foreach f in array array[
    'flow_link_seminar_series(jsonb)',
    'app_preserve_seminar_session_metadata()',
    'flow_study_mutation(jsonb)',
    'flow_create_study_session(jsonb)',
    'flow_update_study_session(jsonb)',
    'flow_admin_study_create_session(jsonb)',
    'flow_admin_study_session(jsonb)',
    'flow_create_event_with_activity(jsonb)'
  ] loop
    execute format('revoke all on function %s from public', f);
    if exists(select 1 from pg_roles where rolname = 'service_role') then
      execute format('revoke all on function %s from anon, authenticated', f);
      execute format('grant execute on function %s to service_role', f);
    end if;
  end loop;
end $$;
