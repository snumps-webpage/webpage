-- Read-only preflight. Run against the intended deployment DB before rollout:
--   bash scripts/ops/sb.sh db query --linked --project-ref <ref> --read-only --output-format json \
--     -f scripts/ops/authorization-preflight.sql
-- ONE statement, ONE row: the CLI (Management API) returns only the last statement's result,
-- and --read-only refuses BEGIN/ROLLBACK (it wraps the query in a read-only transaction itself).
-- Contains member IDs only; never emails or credential values.
-- Reads app_tables directly instead of calling app_rows(): a read-only query role may lack
-- EXECUTE on the app_* helpers (revoked from public), but can read the table.
--
-- How to read the row:
--   bypasses_rls must be true and app_tables_visible > 0 — otherwise RLS hid the rows and every
--     count is 0 for that reason alone.
--   active_admins >= 1, and active_admins_bound = active_admins (unbound_admin_ids lists the rest):
--     app_require_actor (20261111000000) resolves the actor from private-info by email and needs
--     exactly one row bound to the admin with a unique email; an unbound admin is FORBIDDEN on
--     every admin flow after rollout.
--   duplicate_private_info_emails = 0: login and actor checks take the first row for an email.
--   approve_seminar_request_series_aware = true before the release: 20261201000000 wraps whichever
--     flow_approve_seminar_request is live at first apply; it must be the series-aware wrapper.
--   invalid_open_study_organizers = []: open studies whose organizer list is empty or names no
--     active member. Do not invent a replacement — the owners decide.
--   authority_functions: before the release only the functions that already exist are listed;
--     every listed one must have anon_execute = authenticated_execute = false.
with
  members as (
    select m from jsonb_array_elements(coalesce(
      (select doc->'rows' from app_tables where name = 'members'), '[]'::jsonb)) m
  ),
  info as (
    select i->>'memberId' as member_id, lower(trim(i->>'email')) as email
    from jsonb_array_elements(coalesce(
      (select doc->'rows' from app_tables where name = 'private-info'), '[]'::jsonb)) i
  ),
  studies as (
    select s from jsonb_array_elements(coalesce(
      (select doc->'rows' from app_tables where name = 'studies'), '[]'::jsonb)) s
  ),
  admins as (
    select m->>'id' as id from members
    where coalesce((m->>'isAdmin')::boolean, false) and m->>'status' <> 'withdrawn'
  ),
  bound as (
    select a.id from admins a
    where (select count(*) from info i where i.member_id = a.id) = 1
      and exists (
        select 1 from info i
        where i.member_id = a.id and coalesce(i.email, '') <> ''
          and (select count(*) from info d where d.email = i.email) = 1)
  ),
  bad_organizers as (
    select s->>'id' as study_id, '<empty-organizer-list>' as organizer_id from studies
    where s->>'status' not in ('finished', 'cancelled')
      and jsonb_array_length(coalesce(s->'organizerIds', '[]'::jsonb)) = 0
    union all
    select s->>'id', o.id from studies
    cross join lateral jsonb_array_elements_text(s->'organizerIds') o(id)
    where s->>'status' not in ('finished', 'cancelled')
      and not exists (
        select 1 from members
        where (m->>'id' = o.id or m->>'legacyMemberId' = o.id) and m->>'status' <> 'withdrawn')
  ),
  approve_fn as (
    select p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'flow_approve_seminar_request'
  ),
  authority_fns as (
    select p.proname as function_name,
      has_function_privilege('anon', p.oid, 'execute') as anon_execute,
      has_function_privilege('authenticated', p.oid, 'execute') as authenticated_execute,
      has_function_privilege('service_role', p.oid, 'execute') as service_execute
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in (
      'app_require_actor', 'flow_set_admin_authorized', 'flow_update_private_info_authorized',
      'flow_request_withdrawal', 'flow_member_withdrawal', 'flow_study_mutation',
      'flow_create_study_session', 'flow_update_study_session', 'flow_admin_study_session',
      'flow_admin_study_authorized', 'flow_approve_study_request',
      'flow_reject_study_request_authorized', 'flow_admin_study_create_session')
  )
select
  current_user as query_role,
  (select rolbypassrls or rolsuper from pg_roles where rolname = current_user) as bypasses_rls,
  (select count(*) from app_tables) as app_tables_visible,
  (select count(*) from admins) as active_admins,
  (select count(*) from members
    where coalesce((m->>'isAdmin')::boolean, false) and m->>'status' = 'withdrawn') as withdrawn_admins,
  (select coalesce(jsonb_agg(m->>'id' order by m->>'id'), '[]'::jsonb) from members
    where coalesce((m->>'isAdmin')::boolean, false) and m->>'status' = 'withdrawn') as withdrawn_admin_ids,
  (select count(*) from bound) as active_admins_bound,
  (select count(*) from admins) - (select count(*) from bound) as active_admins_unbound,
  (select coalesce(jsonb_agg(a.id order by a.id), '[]'::jsonb) from admins a
    where a.id not in (select id from bound)) as unbound_admin_ids,
  (select count(*) from (
    select 1 from info where coalesce(email, '') <> '' group by email having count(*) > 1) d
  ) as duplicate_private_info_emails,
  (select count(*) from approve_fn) as approve_seminar_request_fns,
  (select coalesce(bool_and(prosrc like '%without_series%'), false) from approve_fn)
    as approve_seminar_request_series_aware,
  (select coalesce(jsonb_agg(jsonb_build_object('study_id', study_id, 'organizer_id', organizer_id)
    order by study_id, organizer_id), '[]'::jsonb) from bad_organizers) as invalid_open_study_organizers,
  (select coalesce(jsonb_agg(to_jsonb(f) order by f.function_name), '[]'::jsonb) from authority_fns f)
    as authority_functions;
