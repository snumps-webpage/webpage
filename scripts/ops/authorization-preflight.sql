-- Read-only preflight. Run against the intended deployment DB before rollout.
-- Contains member IDs only; never emails or credential values.
begin transaction read only;
select count(*) filter (where coalesce((m->>'isAdmin')::boolean,false)
    and m->>'status'<>'withdrawn') as active_admins,
  count(*) filter (where coalesce((m->>'isAdmin')::boolean,false)
    and m->>'status'='withdrawn') as withdrawn_admins
from jsonb_array_elements(app_rows('members')) m;
select m->>'id' as withdrawn_admin_id
from jsonb_array_elements(app_rows('members')) m
where coalesce((m->>'isAdmin')::boolean,false) and m->>'status'='withdrawn';
-- Existing data may contain invalid open-study organizers. Do not invent a replacement.
select s->>'id' as study_id, '<empty-organizer-list>' as invalid_organizer_id
from jsonb_array_elements(app_rows('studies')) s
where s->>'status' not in ('finished','cancelled') and jsonb_array_length(coalesce(s->'organizerIds','[]'::jsonb))=0
union all
select s->>'id' as study_id, o.id as invalid_organizer_id
from jsonb_array_elements(app_rows('studies')) s
cross join lateral jsonb_array_elements_text(s->'organizerIds') o(id)
where s->>'status' not in ('finished','cancelled') and not exists (
  select 1 from jsonb_array_elements(app_rows('members')) m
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
rollback;
