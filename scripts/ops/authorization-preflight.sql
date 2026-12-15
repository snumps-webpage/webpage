-- Read-only preflight. Run against the intended deployment DB before rollout, with
-- `sb.sh db query ... --read-only` (the CLI wraps it in a read-only transaction; it
-- refuses BEGIN/ROLLBACK under --read-only, so the file carries none).
-- Contains member IDs only; never emails or credential values.
-- Reads app_tables directly instead of calling app_rows(): a read-only query role may
-- lack EXECUTE on the app_* helpers (revoked from public), but can read the table.
-- The first row shows the query role; with RLS on app_tables a role that cannot bypass RLS
-- sees no rows, which would make every count below 0 — trust the counts only if it can.
select current_user as query_role,
  (select rolbypassrls or rolsuper from pg_roles where rolname = current_user) as bypasses_rls,
  (select count(*) from app_tables) as app_tables_visible;
select count(*) filter (where coalesce((m->>'isAdmin')::boolean,false)
    and m->>'status'<>'withdrawn') as active_admins,
  count(*) filter (where coalesce((m->>'isAdmin')::boolean,false)
    and m->>'status'='withdrawn') as withdrawn_admins
from jsonb_array_elements(coalesce((select doc->'rows' from app_tables where name='members'),'[]'::jsonb)) m;
select m->>'id' as withdrawn_admin_id
from jsonb_array_elements(coalesce((select doc->'rows' from app_tables where name='members'),'[]'::jsonb)) m
where coalesce((m->>'isAdmin')::boolean,false) and m->>'status'='withdrawn';
-- app_require_actor (20261111000000) resolves the actor from private-info by email and requires
-- that row's memberId to be the admin. An active admin with no such row, or with an email that
-- resolves to another member's row first, is FORBIDDEN on every admin flow after rollout.
-- active_admins_bound must equal active_admins. unbound_admin_id lists the difference.
with info as (
  select i->>'memberId' as member_id, lower(trim(i->>'email')) as email
  from jsonb_array_elements(coalesce((select doc->'rows' from app_tables where name='private-info'),'[]'::jsonb)) i
), admins as (
  select m->>'id' as id from jsonb_array_elements(coalesce((select doc->'rows' from app_tables where name='members'),'[]'::jsonb)) m
  where coalesce((m->>'isAdmin')::boolean,false) and m->>'status'<>'withdrawn'
), bound as (
  select a.id from admins a where
    (select count(*) from info i where i.member_id=a.id)=1
    and exists (select 1 from info i where i.member_id=a.id and coalesce(i.email,'')<>''
      and (select count(*) from info d where d.email=i.email)=1)
)
select (select count(*) from bound) as active_admins_bound,
  (select count(*) from admins) - (select count(*) from bound) as active_admins_unbound;
with info as (
  select i->>'memberId' as member_id, lower(trim(i->>'email')) as email
  from jsonb_array_elements(coalesce((select doc->'rows' from app_tables where name='private-info'),'[]'::jsonb)) i
)
select m->>'id' as unbound_admin_id
from jsonb_array_elements(coalesce((select doc->'rows' from app_tables where name='members'),'[]'::jsonb)) m
where coalesce((m->>'isAdmin')::boolean,false) and m->>'status'<>'withdrawn'
  and not ((select count(*) from info i where i.member_id=m->>'id')=1
    and exists (select 1 from info i where i.member_id=m->>'id' and coalesce(i.email,'')<>''
      and (select count(*) from info d where d.email=i.email)=1));
-- Login and actor checks take the first row for an email, so duplicates make that choice ambiguous.
select count(*) as duplicate_private_info_emails from (
  select 1 from jsonb_array_elements(coalesce((select doc->'rows' from app_tables where name='private-info'),'[]'::jsonb)) i
  where coalesce(trim(i->>'email'),'')<>''
  group by lower(trim(i->>'email')) having count(*)>1) d;
-- 20261201000000_external_speakers wraps whichever flow_approve_seminar_request is live at first
-- apply. It must be the series-aware wrapper (calls app_approve_seminar_request_without_series).
select count(*) as approve_seminar_request_fns,
  coalesce(bool_and(p.prosrc like '%without_series%'),false) as approve_seminar_request_series_aware
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname='flow_approve_seminar_request';
-- Existing data may contain invalid open-study organizers. Do not invent a replacement.
select s->>'id' as study_id, '<empty-organizer-list>' as invalid_organizer_id
from jsonb_array_elements(coalesce((select doc->'rows' from app_tables where name='studies'),'[]'::jsonb)) s
where s->>'status' not in ('finished','cancelled') and jsonb_array_length(coalesce(s->'organizerIds','[]'::jsonb))=0
union all
select s->>'id' as study_id, o.id as invalid_organizer_id
from jsonb_array_elements(coalesce((select doc->'rows' from app_tables where name='studies'),'[]'::jsonb)) s
cross join lateral jsonb_array_elements_text(s->'organizerIds') o(id)
where s->>'status' not in ('finished','cancelled') and not exists (
  select 1 from jsonb_array_elements(coalesce((select doc->'rows' from app_tables where name='members'),'[]'::jsonb)) m
  where (m->>'id'=o.id or m->>'legacyMemberId'=o.id) and m->>'status'<>'withdrawn');
select p.proname as function_name,
  has_function_privilege('anon',p.oid,'execute') as anon_execute,
  has_function_privilege('authenticated',p.oid,'execute') as authenticated_execute,
  has_function_privilege('service_role',p.oid,'execute') as service_execute
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in (
  'app_require_actor','flow_set_admin_authorized','flow_update_private_info_authorized',
  'flow_request_withdrawal','flow_member_withdrawal','flow_study_mutation',
  'flow_create_study_session','flow_update_study_session','flow_admin_study_session',
  'flow_admin_study_authorized','flow_approve_study_request','flow_reject_study_request_authorized','flow_admin_study_create_session') order by p.proname;
