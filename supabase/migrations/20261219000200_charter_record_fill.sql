-- ============================================================================
-- 20261219000200_charter_record_fill.sql — 비어 있는 개정 기록 채우기
-- (docs/specs/2026-12-19-charter-db-design.md §5·§7)
--
-- 이관 시드는 모르는 날짜·발의 기구·개정 이유를 null로, 개정명을 자리표시
-- ("YYYY-MM-DD 개정")로 넣었다. 판은 불변이므로 일반 쓰기로는 채울 수 없다.
-- flow_fill_charter_record는 공포된 개정안과 그 바탕이 된 이관 판의 **비어 있는
-- 기록 칸만** 채운다 — 값이 있는 칸은 덮어쓰지 않고, 본문·부칙은 건드리지 않는다.
-- Idempotent — 다시 적용해도 결과가 같다.
-- ============================================================================

-- p = { amendmentId, actor, now, auditId, auditAt,
--       fields:   { title?, reason?, proposedBy?, proposedAt?, resolvedAt?,
--                   promulgatedAt?, effectiveAt? },
--       editions: { <판 id>: { promulgatedAt?, effectiveAt? } } }
-- 채울 수 있는 것:
--   개정안   공포된 개정안의 null 칸. 개정명은 이관 기록(createdAt null)이 아직
--            자리표시 이름일 때만. 공포일·시행일은 이 개정이 만든 판에도 같이 쓴다.
--   판       이 개정안 초안의 바탕 판 중 이관한 최초 판(amendmentId null)의 null 칸.
-- 확인: 개정안 발의일 ≤ 의결일 ≤ 공포일 ≤ 시행일, 판마다 공포일 ≤ 시행일, 문서마다
--   저장 순서의 판이 (시행일, 공포일) 순으로도 같은 순서(현행본 선택이 날짜로 정해진다 —
--   domain/charter/editions.ts orderEditions, 모르는 날짜는 맨 앞).
-- 거부 (코드 / DETAIL):
--   FORBIDDEN / -                관리자가 아님(app_require_actor)
--   NOT_FOUND / -                개정안이 없음
--   CONFLICT / not-promulgated   공포되지 않은 개정안(초안은 편집 화면에서 고친다)
--   CONFLICT / already-set       이미 값이 있는 칸(개정명은 자리표시가 아님)
--   VALIDATION_FAILED / nothing | bad-field | bad-edition | date-order
create or replace function flow_fill_charter_record(p jsonb) returns jsonb
language plpgsql set search_path = public as $$
declare
  v_actor      jsonb;
  v_fields     jsonb := coalesce(app_nullable(p -> 'fields'), '{}'::jsonb);
  v_ed_fields  jsonb := coalesce(app_nullable(p -> 'editions'), '{}'::jsonb);
  v_amendments jsonb;
  v_am         jsonb;
  v_editions   jsonb;
  v_key        text;
  v_val        jsonb;
  v_ed_id      text;
  v_ed_patch   jsonb;
  v_ed         jsonb;
  v_filled     jsonb := '[]'::jsonb;
  v_dates      text[];
  v_prev       text;
  v_cur        text;
  v_prev2      text;
  v_cur2       text;
  v_doc        text;
  v_prev_doc   text;
  r            record;
begin
  perform app_require(p, array['amendmentId', 'actor', 'now', 'auditId', 'auditAt']);
  perform app_lock(array['charter-amendments', 'charter-editions',
                         'members', 'private-info', 'registrations']);
  v_actor := app_require_actor(p -> 'actor', 'admin');

  if jsonb_typeof(v_fields) <> 'object' or jsonb_typeof(v_ed_fields) <> 'object' then
    raise exception 'VALIDATION_FAILED' using detail = 'bad-field';
  end if;

  v_amendments := app_rows('charter-amendments');
  v_am := app_find(v_amendments, p ->> 'amendmentId');
  if v_am is null then raise exception 'NOT_FOUND'; end if;
  if v_am ->> 'status' <> 'promulgated' then
    raise exception 'CONFLICT' using detail = 'not-promulgated';
  end if;
  v_editions := app_rows('charter-editions');

  -- 개정안 칸
  for v_key, v_val in select key, value from jsonb_each(v_fields) loop
    if v_key not in ('title', 'reason', 'proposedBy', 'proposedAt', 'resolvedAt',
                     'promulgatedAt', 'effectiveAt')
       or jsonb_typeof(v_val) <> 'string' then
      raise exception 'VALIDATION_FAILED' using detail = 'bad-field';
    end if;
    if v_key = 'title' then
      if app_nullable(v_am -> 'createdAt') is not null
         or v_am ->> 'title' !~ '^\d{4}-\d{2}-\d{2} 개정$' then
        raise exception 'CONFLICT' using detail = 'already-set';
      end if;
      if v_val #>> '{}' <> btrim(v_val #>> '{}') or length(v_val #>> '{}') not between 1 and 100
         or v_val #>> '{}' ~ '^\d{4}-\d{2}-\d{2} 개정$' then
        raise exception 'VALIDATION_FAILED' using detail = 'bad-field';
      end if;
    else
      if app_nullable(v_am -> v_key) is not null then
        raise exception 'CONFLICT' using detail = 'already-set';
      end if;
      if (v_key = 'reason' and length(v_val #>> '{}') not between 1 and 5000)
         or (v_key = 'proposedBy'
             and v_val #>> '{}' not in ('executive-meeting', 'special-committee'))
         or (v_key like '%At' and not app_charter_valid_date(v_val #>> '{}')) then
        raise exception 'VALIDATION_FAILED' using detail = 'bad-field';
      end if;
    end if;
    v_am := v_am || jsonb_build_object(v_key, v_val);
    v_filled := v_filled || to_jsonb(v_key);
  end loop;

  -- 이 개정이 만든 판: 개정안의 공포일·시행일을 같이 쓴다
  for v_key in select unnest(array['promulgatedAt', 'effectiveAt']) loop
    if v_fields ? v_key then
      select coalesce(jsonb_agg(case
               when e ->> 'id' in (select jsonb_array_elements_text(v_am -> 'editionIds')) then
                 case when app_nullable(e -> v_key) is null
                      then e || jsonb_build_object(v_key, v_fields -> v_key)
                      when e ->> v_key = v_fields ->> v_key then e
                      else null end
               else e end order by n), '[]'::jsonb)
        into v_editions
        from jsonb_array_elements(v_editions) with ordinality x(e, n);
      if exists (select 1 from jsonb_array_elements(v_editions) e where e = 'null'::jsonb) then
        raise exception 'CONFLICT' using detail = 'already-set';
      end if;
    end if;
  end loop;

  -- 바탕이 된 이관 판
  for v_ed_id, v_ed_patch in select key, value from jsonb_each(v_ed_fields) loop
    v_ed := app_find(v_editions, v_ed_id);
    if v_ed is null or app_nullable(v_ed -> 'amendmentId') is not null
       or not exists (select 1 from jsonb_array_elements(v_am -> 'drafts') d
                       where d ->> 'baseEditionId' = v_ed_id)
       or jsonb_typeof(v_ed_patch) <> 'object' then
      raise exception 'VALIDATION_FAILED' using detail = 'bad-edition';
    end if;
    for v_key, v_val in select key, value from jsonb_each(v_ed_patch) loop
      if v_key not in ('promulgatedAt', 'effectiveAt') or jsonb_typeof(v_val) <> 'string'
         or not app_charter_valid_date(v_val #>> '{}') then
        raise exception 'VALIDATION_FAILED' using detail = 'bad-field';
      end if;
      if app_nullable(v_ed -> v_key) is not null then
        raise exception 'CONFLICT' using detail = 'already-set';
      end if;
      v_ed := v_ed || jsonb_build_object(v_key, v_val);
      v_filled := v_filled || to_jsonb(v_ed_id || '.' || v_key);
    end loop;
    v_editions := app_replace(v_editions, v_ed_id, v_ed);
  end loop;

  if jsonb_array_length(v_filled) = 0 then
    raise exception 'VALIDATION_FAILED' using detail = 'nothing';
  end if;

  -- 날짜 순서: 개정안 발의 ≤ 의결 ≤ 공포 ≤ 시행 (아는 날짜끼리)
  v_dates := array[v_am ->> 'proposedAt', v_am ->> 'resolvedAt',
                   v_am ->> 'promulgatedAt', v_am ->> 'effectiveAt'];
  v_prev := null;
  foreach v_cur in array v_dates loop
    if v_cur is not null then
      if v_prev is not null and v_cur < v_prev then
        raise exception 'VALIDATION_FAILED' using detail = 'date-order';
      end if;
      v_prev := v_cur;
    end if;
  end loop;
  -- 판마다 공포일 ≤ 시행일, 문서마다 저장 순서 = 날짜 순서
  v_prev := null;
  v_prev_doc := null;
  for r in select e, n from jsonb_array_elements(v_editions) with ordinality x(e, n)
            order by e ->> 'documentId', n loop
    if r.e ->> 'promulgatedAt' is not null and r.e ->> 'effectiveAt' is not null
       and r.e ->> 'effectiveAt' < r.e ->> 'promulgatedAt' then
      raise exception 'VALIDATION_FAILED' using detail = 'date-order';
    end if;
    -- 모르는 날짜('')가 가장 앞. 날짜 글자는 숫자와 '-'뿐이라 "C" 정렬이 날짜 순서다
    v_doc := r.e ->> 'documentId';
    v_cur := coalesce(r.e ->> 'effectiveAt', '');
    v_cur2 := coalesce(r.e ->> 'promulgatedAt', '');
    if v_doc = v_prev_doc
       and (v_cur collate "C" < v_prev collate "C"
            or (v_cur = v_prev and v_cur2 collate "C" < v_prev2 collate "C")) then
      raise exception 'VALIDATION_FAILED' using detail = 'date-order';
    end if;
    v_prev := v_cur;
    v_prev2 := v_cur2;
    v_prev_doc := v_doc;
  end loop;

  perform app_put('charter-editions', v_editions);
  perform app_put('charter-amendments', app_replace(v_amendments, v_am ->> 'id', v_am));
  insert into audit_log(id, at, actor, action, target_tb, target_id, detail)
    values (p ->> 'auditId', (p ->> 'auditAt')::timestamptz, v_actor ->> 'id',
            'charter.record-fill', 'charter-amendments', v_am ->> 'id',
            jsonb_build_object('filled', v_filled));

  return jsonb_build_object(
    'touched', jsonb_build_array('charter-amendments', 'charter-editions'),
    'filled', v_filled);
end $$;

-- "YYYY-MM-DD"이고 실제 있는 날짜인가 (2000–2099)
create or replace function app_charter_valid_date(p text) returns boolean
language plpgsql immutable set search_path = public as $$
begin
  if p is null or p !~ '^20\d{2}-\d{2}-\d{2}$' then return false; end if;
  return to_char(p::date, 'YYYY-MM-DD') = p;
exception when others then
  return false;
end $$;

do $$ declare f text; begin
  foreach f in array array['flow_fill_charter_record(jsonb)', 'app_charter_valid_date(text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists(select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists(select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
    if exists(select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;
