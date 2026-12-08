-- The caller supplies authenticated identity, never a cached grant. Callers
-- lock members/private-info/registrations and their target documents first.
create or replace function app_require_actor(a jsonb, requirement text, term text default null)
returns jsonb language plpgsql set search_path = public as $$
declare
  m jsonb;
  info jsonb;
  aid text := a->>'memberId';
  eh text := a->>'emailHash';
begin
  if a is null or aid is null or eh is null or eh !~ '^[0-9a-f]{64}$'
     or requirement not in ('admin','participate','self') then raise exception 'FORBIDDEN'; end if;
  select i into info from jsonb_array_elements(app_rows('private-info')) i
    where encode(sha256(convert_to(lower(trim(i->>'email')),'UTF8')),'hex') = eh limit 1;
  if a->>'kind' = 'bootstrap' then
    if requirement <> 'admin' or info is not null
       or not coalesce(a->'bootstrapEmailHashes','[]'::jsonb) ? eh
       or aid <> 'env-admin-' || left(eh,8) then raise exception 'FORBIDDEN'; end if;
    return jsonb_build_object('id',aid,'isAdmin',true,'status','regular');
  end if;
  if a->>'kind' is distinct from 'member' or info is null
     or info->>'memberId' is distinct from aid then raise exception 'FORBIDDEN'; end if;
  m := app_find(app_rows('members'),aid);
  if m is null then raise exception 'FORBIDDEN'; end if;
  if requirement = 'self' then return m; end if;
  if m->>'status' = 'withdrawn' then raise exception 'FORBIDDEN'; end if;
  if requirement = 'admin' then
    if not coalesce((m->>'isAdmin')::boolean,false) then raise exception 'FORBIDDEN'; end if;
  elsif term is null or not exists (
    select 1 from jsonb_array_elements(app_rows('registrations')) r
      where r->>'memberId'=aid and r->>'term'=term
  ) then raise exception 'FORBIDDEN'; end if;
  return m;
end $$;

create or replace function flow_set_admin_authorized(p jsonb) returns jsonb
language plpgsql set search_path = public as $$
declare
  rows jsonb;
  target jsonb;
  actor jsonb;
  target_id text := p->>'targetId';
  value boolean := (p->>'isAdmin')::boolean;
begin
  perform app_require(p,array['targetId','isAdmin','actor','auditId','auditAt']);
  perform app_lock(array['members','private-info','registrations']);
  actor := app_require_actor(p->'actor','admin');
  if actor->>'id'=target_id and not value then
    raise exception 'CONFLICT' using detail='self-revocation'; end if;
  rows := app_rows('members');
  target := app_find(rows,target_id);
  if target is null then raise exception 'NOT_FOUND'; end if;
  if value and target->>'status'='withdrawn' then raise exception 'FORBIDDEN'; end if;
  rows := app_replace(rows,target_id,target||jsonb_build_object('isAdmin',value));
  if not exists(select 1 from jsonb_array_elements(rows) m
    where coalesce((m->>'isAdmin')::boolean,false) and m->>'status'<>'withdrawn') then
    raise exception 'CONFLICT' using detail='last-admin'; end if;
  perform app_put('members',rows);
  insert into audit_log(id,at,actor,action,target_tb,target_id,detail)
    values(p->>'auditId',(p->>'auditAt')::timestamptz,actor->>'id','member.set-admin','members',target_id,
      jsonb_build_object('isAdmin',value));
  return jsonb_build_object('touched',jsonb_build_array('members'));
end $$;

-- Login email is an authority binding. Serialize its edits with revocation.
-- Audit remains the existing best-effort policy for general private-info edits.
create or replace function flow_update_private_info_authorized(p jsonb) returns jsonb
language plpgsql set search_path = public as $$
declare
  rows jsonb;
  target jsonb;
  patch jsonb := p->'patch';
  email text;
begin
  perform app_require(p,array['targetId','patch','actor']);
  perform app_lock(array['members','private-info','registrations']);
  perform app_require_actor(p->'actor','admin');
  rows := app_rows('private-info');
  select i into target from jsonb_array_elements(rows) i where i->>'memberId'=p->>'targetId' limit 1;
  if target is null then raise exception 'NOT_FOUND'; end if;
  if patch ? 'email' then
    email := lower(trim(patch->>'email'));
    if email is null or email='' then raise exception 'VALIDATION_FAILED'; end if;
    if exists(select 1 from jsonb_array_elements(rows) i where i->>'id'<>target->>'id'
      and lower(trim(i->>'email'))=email) then
      raise exception 'CONFLICT' using detail='duplicate-email'; end if;
    patch := patch || jsonb_build_object('email',email);
  end if;
  -- Keep the writable field set narrow even for internal callers.
  patch := (select coalesce(jsonb_object_agg(key,value),'{}'::jsonb)
    from jsonb_each(patch) where key in ('email','phone','background'));
  perform app_put('private-info',app_replace(rows,target->>'id',target||patch));
  return jsonb_build_object('touched',jsonb_build_array('private-info'));
end $$;

do $$ declare f text; begin
  foreach f in array array['app_require_actor(jsonb,text,text)','flow_set_admin_authorized(jsonb)','flow_update_private_info_authorized(jsonb)'] loop
    execute format('revoke all on function %s from public',f);
    if exists(select 1 from pg_roles where rolname='anon') then execute format('revoke all on function %s from anon',f); end if;
    if exists(select 1 from pg_roles where rolname='authenticated') then execute format('revoke all on function %s from authenticated',f); end if;
    if exists(select 1 from pg_roles where rolname='service_role') then execute format('grant execute on function %s to service_role',f); end if;
  end loop;
end $$;
