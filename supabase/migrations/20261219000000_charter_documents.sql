-- ============================================================================
-- 20261219000000_charter_documents.sql — 회칙·세칙 공포 (docs/specs/2026-12-19-charter-db-design.md §3)
--
-- 표 3개(charter-documents, charter-editions, charter-amendments)는 app_tables
-- 문서다 — 이 파일은 표를 만들지 않는다. rel_* 투영 대상도 아니다: 투영 동기화
-- (app_sync_relational_table)는 모르는 이름이면 아무것도 하지 않는다.
--
-- flow_promulgate_charter_amendment: 초안 개정안을 공포해 문서마다 새 판을
-- 만든다. 판은 이 흐름(과 이관 시드)만 쓴다 — 공포된 판은 고치지 않는다.
-- 이관 시드는 20261219000100_charter_seed.sql.
-- Idempotent — 다시 적용해도 결과가 같다.
-- ============================================================================

-- 공포 — 한 트랜잭션에서:
--   잠금 → 행위자(관리자이면서 공포일 학기의 회장) → 개정안이 초안인지 →
--   초안마다 바탕 판이 그 문서의 최신 판인지 → 공포 뒤 모든 문서의 노드 id가
--   겹치지 않고 모든 참조·근거 조문이 있는 노드를 가리키는지 → 판·새 문서 쓰기 →
--   개정안 promulgated → 감사 로그.
--   p = { amendmentId, actor, now (KST ISO), effectiveAt ("YYYY-MM-DD" | null),
--         editionIds: [초안 순서대로 새 판 id], auditId, auditAt }
-- 공포일은 now의 KST 날짜다(고를 수 없다 — 회장 판정과 같은 시점). 시행일을
-- 정하지 않으면 공포일(제29조 ②)이고, 공포일과 바탕 판의 시행일보다 앞일 수 없다
-- (판의 날짜 순서 = 공포 순서).
-- 거부 (코드 / DETAIL):
--   FORBIDDEN / -            관리자가 아님(app_require_actor)
--   FORBIDDEN / not-president   공포일 학기에 "회장" 직책이 없음
--   NOT_FOUND / -            개정안이 없음
--   CONFLICT / not-draft     이미 공포됐거나 철회됨
--   CONFLICT / stale-base    바탕 판 뒤에 다른 판이 공포됨, 또는 새 문서 id가 이미 있음
--   VALIDATION_FAILED / no-drafts | edition-ids | effective-date |
--                       duplicate-node-id | dangling-ref
create or replace function flow_promulgate_charter_amendment(p jsonb) returns jsonb
language plpgsql set search_path = public as $$
declare
  v_actor      jsonb;
  v_term       text;
  v_today      text;
  v_effective  text;
  v_amendments jsonb;
  v_am         jsonb;
  v_docs       jsonb;
  v_editions   jsonb;
  v_draft      jsonb;
  v_doc        jsonb;
  v_base       jsonb;
  v_edition    jsonb;
  v_new_ids    jsonb := coalesce(p -> 'editionIds', '[]'::jsonb);
  v_created    jsonb := '[]'::jsonb;
  v_new_docs   jsonb := '[]'::jsonb;
  v_final      jsonb;
  v_ids        text[];
  v_i          int := 0;
begin
  perform app_require(p, array['amendmentId', 'actor', 'now', 'auditId', 'auditAt']);
  perform app_lock(array['charter-amendments', 'charter-documents', 'charter-editions',
                         'members', 'private-info', 'registrations']);

  -- 행위자: 관리자(기존 계약) + 공포일 학기의 회장(제28조 ②, 제29조 ①)
  v_actor := app_require_actor(p -> 'actor', 'admin');
  v_term := app_term_of(p ->> 'now');
  if not exists (
    select 1 from jsonb_array_elements(coalesce(v_actor -> 'roles', '[]'::jsonb)) r
     where r ->> 'term' = v_term and r ->> 'title' = '회장'
  ) then
    raise exception 'FORBIDDEN' using detail = 'not-president';
  end if;

  v_amendments := app_rows('charter-amendments');
  v_am := app_find(v_amendments, p ->> 'amendmentId');
  if v_am is null then raise exception 'NOT_FOUND'; end if;
  if v_am ->> 'status' <> 'draft' then
    raise exception 'CONFLICT' using detail = 'not-draft';
  end if;
  if jsonb_array_length(v_am -> 'drafts') = 0 then
    raise exception 'VALIDATION_FAILED' using detail = 'no-drafts';
  end if;

  v_today := to_char((p ->> 'now')::timestamptz at time zone 'UTC' + interval '9 hours', 'YYYY-MM-DD');
  v_effective := coalesce(app_nullable(p -> 'effectiveAt') #>> '{}', v_today);
  if v_effective !~ '^\d{4}-\d{2}-\d{2}$' or v_effective < v_today then
    raise exception 'VALIDATION_FAILED' using detail = 'effective-date';
  end if;

  v_docs := app_rows('charter-documents');
  v_editions := app_rows('charter-editions');
  if jsonb_typeof(v_new_ids) <> 'array'
     or jsonb_array_length(v_new_ids) <> jsonb_array_length(v_am -> 'drafts')
     or exists (select 1 from jsonb_array_elements(v_new_ids) x
                 where jsonb_typeof(x) <> 'string' or x #>> '{}' = ''
                    or app_find(v_editions, x #>> '{}') is not null)
     or (select count(distinct x) from jsonb_array_elements(v_new_ids) x)
        <> jsonb_array_length(v_new_ids) then
    raise exception 'VALIDATION_FAILED' using detail = 'edition-ids';
  end if;

  for v_draft in select value from jsonb_array_elements(v_am -> 'drafts') loop
    v_doc := app_find(v_docs, v_draft ->> 'documentId');
    if app_nullable(v_draft -> 'newDocument') is not null then
      -- 새 세칙: 아직 없는 문서여야 한다
      if v_doc is not null or app_find(v_new_docs, v_draft ->> 'documentId') is not null then
        raise exception 'CONFLICT' using detail = 'stale-base';
      end if;
      v_new_docs := v_new_docs || jsonb_build_array(
        jsonb_build_object('id', v_draft ->> 'documentId') || (v_draft -> 'newDocument'));
      v_base := null;
    else
      -- 바탕 판이 그 문서의 최신 판(저장 순서의 마지막)이어야 한다 — 그 사이에
      -- 공포된 개정을 이 초안이 되돌리지 않게(개정안 병합은 하지 않는다)
      select e into v_base from jsonb_array_elements(v_editions) with ordinality x(e, n)
       where e ->> 'documentId' = v_draft ->> 'documentId' order by n desc limit 1;
      if v_doc is null or v_base is null or v_base ->> 'id' <> v_draft ->> 'baseEditionId' then
        raise exception 'CONFLICT' using detail = 'stale-base';
      end if;
      if v_effective < coalesce(v_base ->> 'effectiveAt', '') then
        raise exception 'VALIDATION_FAILED' using detail = 'effective-date';
      end if;
    end if;
    v_edition := jsonb_build_object(
      'id', v_new_ids ->> v_i,
      'documentId', v_draft ->> 'documentId',
      'amendmentId', v_am ->> 'id',
      'promulgatedAt', v_today,
      'effectiveAt', v_effective,
      'body', v_draft -> 'body',
      'addenda', coalesce(v_base -> 'addenda', '[]'::jsonb) ||
        case when jsonb_array_length(v_draft -> 'addendum') > 0
             then jsonb_build_array(jsonb_build_object(
                    'amendmentId', v_am ->> 'id', 'nodes', v_draft -> 'addendum'))
             else '[]'::jsonb end);
    v_created := v_created || jsonb_build_array(v_edition);
    v_i := v_i + 1;
  end loop;

  -- 공포 뒤 각 문서의 판: 이번에 만든 판, 아니면 그 문서의 최신 판
  select coalesce(jsonb_agg(f.e), '[]'::jsonb) into v_final from (
    select e from jsonb_array_elements(v_created) e
    union all
    select l.e from (
      select distinct on (e ->> 'documentId') e
        from jsonb_array_elements(v_editions) with ordinality x(e, n)
       where not exists (select 1 from jsonb_array_elements(v_created) c
                          where c ->> 'documentId' = e ->> 'documentId')
       order by e ->> 'documentId', n desc) l
  ) f;

  -- 노드 id는 모든 문서를 통틀어 하나뿐이어야 참조가 한 노드를 가리킨다
  select coalesce(array_agg(id), '{}') into v_ids from (
    select jsonb_path_query(f -> 'body', 'strict $.**.id') #>> '{}' as id
      from jsonb_array_elements(v_final) f
    union all
    select jsonb_path_query(b -> 'nodes', 'strict $.**.id') #>> '{}'
      from jsonb_array_elements(v_final) f, jsonb_array_elements(f -> 'addenda') b) s;
  if cardinality(v_ids) <> (select count(distinct x) from unnest(v_ids) x) then
    raise exception 'VALIDATION_FAILED' using detail = 'duplicate-node-id';
  end if;
  -- 모든 문서(이번에 바뀌지 않은 세칙 포함)의 참조와 세칙의 근거 조문
  if exists (
       select 1 from (
         select jsonb_path_query(f -> 'body', 'strict $.**.ref') #>> '{}' as r
           from jsonb_array_elements(v_final) f
         union all
         select jsonb_path_query(b -> 'nodes', 'strict $.**.ref') #>> '{}'
           from jsonb_array_elements(v_final) f, jsonb_array_elements(f -> 'addenda') b) refs
        where refs.r <> all (v_ids))
     or exists (
       select 1 from (select d from jsonb_array_elements(v_docs) d
                      union all select d from jsonb_array_elements(v_new_docs) d) docs
        where app_nullable(docs.d -> 'basisNodeId') is not null
          and docs.d ->> 'basisNodeId' <> all (v_ids))
  then
    raise exception 'VALIDATION_FAILED' using detail = 'dangling-ref';
  end if;

  perform app_put('charter-editions', v_editions || v_created);
  if jsonb_array_length(v_new_docs) > 0 then
    perform app_put('charter-documents', v_docs || v_new_docs);
  end if;
  v_am := v_am || jsonb_build_object(
    'status', 'promulgated',
    'promulgatedBy', v_actor ->> 'id',
    'promulgatedAt', v_today,
    'effectiveAt', v_effective,
    'editionIds', v_new_ids,
    'updatedAt', p ->> 'now');
  perform app_put('charter-amendments', app_replace(v_amendments, v_am ->> 'id', v_am));
  insert into audit_log(id, at, actor, action, target_tb, target_id, detail)
    values (p ->> 'auditId', (p ->> 'auditAt')::timestamptz, v_actor ->> 'id',
            'charter.promulgate', 'charter-amendments', v_am ->> 'id',
            jsonb_build_object('editionIds', v_new_ids, 'effectiveAt', v_effective));

  return jsonb_build_object(
    'touched', jsonb_build_array('charter-amendments', 'charter-documents', 'charter-editions'),
    'editionIds', v_new_ids,
    'promulgatedAt', v_today,
    'effectiveAt', v_effective);
end $$;

do $$ declare f text; begin
  foreach f in array array['flow_promulgate_charter_amendment(jsonb)'] loop
    execute format('revoke all on function %s from public', f);
    if exists(select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists(select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
    if exists(select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;
