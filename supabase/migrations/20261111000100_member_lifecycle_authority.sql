-- D-000267/270/271/272: withdrawal removes authority; registration never restores it.
create or replace function flow_request_withdrawal(p jsonb) returns jsonb
language plpgsql set search_path = public as $$
declare
  v_id      text := p ->> 'memberId';
  v_members jsonb;
  v_m       jsonb;
begin
  perform app_require(p, array['memberId', 'now', 'auditId', 'auditAt', 'actor']);
  perform app_lock(array['members','private-info','registrations']);
  perform app_require_actor(p->'actor','self');
  if p->'actor'->>'memberId' is distinct from v_id then raise exception 'FORBIDDEN'; end if;
  perform 1 from app_tables where name = 'studies' for share;
  v_members := app_rows('members');
  v_m := app_find(v_members, v_id);
  if v_m is null then raise exception 'NOT_FOUND'; end if;
  if v_m ->> 'status' = 'withdrawn' then raise exception 'CONFLICT'; end if;
  if not coalesce((p ->> 'ackInfo')::boolean, false)
     or not coalesce((p ->> 'ackDataPolicy')::boolean, false)
     or p ->> 'confirmName' is distinct from v_m ->> 'name' then
    raise exception 'VALIDATION_FAILED';
  end if;
  if coalesce((v_m->>'isAdmin')::boolean,false) and not exists (
    select 1 from jsonb_array_elements(v_members) m where m->>'id'<>v_id
      and coalesce((m->>'isAdmin')::boolean,false) and m->>'status'<>'withdrawn'
  ) then raise exception 'CONFLICT' using detail='last-admin'; end if;
  -- Migrated studies list a returning member by their legacy id — both ids
  -- are theirs (the same rule as auth-guards ensureOrganizer; audit LB02-6).
  if exists (select 1 from jsonb_array_elements(app_rows('studies')) s
              where s -> 'organizerIds' ?| array_remove(array[v_id, v_m ->> 'legacyMemberId'], null)
                and s ->> 'status' not in ('finished', 'cancelled')) then
    raise exception 'CONFLICT';
  end if;

  perform app_put('members', app_replace(v_members, v_id, v_m || jsonb_build_object(
    'status', 'withdrawn', 'isAdmin', false,
    'statusChangedAt', p ->> 'now',
    'withdrawal', jsonb_build_object(
      'requestedAt', p ->> 'now',
      'previousStatus', v_m ->> 'status',
      'holdBy', null,
      'holdAt', null))));
  perform app_audit(p ->> 'auditId', p ->> 'auditAt', v_id, 'withdrawal.request', 'members', v_id);
  return jsonb_build_object('touched', jsonb_build_array('members'));
end $$;

create or replace function flow_member_withdrawal(p jsonb) returns jsonb
language plpgsql set search_path = public as $$
declare
  v_id      text := p ->> 'memberId';
  v_op      text := p ->> 'op';
  v_members jsonb;
  v_m       jsonb;
  v_w       jsonb;
  v_next    jsonb;
begin
  perform app_require(p, array['memberId', 'op', 'actorId', 'now', 'auditId', 'auditAt', 'actor']);
  if v_op not in ('cancel', 'hold', 'release') then raise exception 'VALIDATION_FAILED'; end if;
  perform app_lock(array['members','private-info','registrations']);
  perform app_require_actor(p->'actor',case when v_op='cancel' then 'self' else 'admin' end);
  if v_op='cancel' and p->'actor'->>'memberId' is distinct from v_id then raise exception 'FORBIDDEN'; end if;
  if p->'actor'->>'memberId' is distinct from p->>'actorId' then raise exception 'FORBIDDEN'; end if;
  v_members := app_rows('members');
  v_m := app_find(v_members, v_id);
  if v_m is null then raise exception 'NOT_FOUND'; end if;
  v_w := app_nullable(v_m -> 'withdrawal');
  if v_m ->> 'status' <> 'withdrawn' or v_w is null then
    -- nothing to cancel is "not found" for the member; a hold on it is a conflict
    if v_op = 'cancel' then raise exception 'NOT_FOUND'; end if;
    raise exception 'CONFLICT';
  end if;

  if v_op = 'cancel' then
    v_next := v_m || jsonb_build_object(
      'status', v_w ->> 'previousStatus', 'isAdmin', false,
      'statusChangedAt', p ->> 'now',
      'withdrawal', null);
  elsif v_op = 'hold' then
    v_next := v_m || jsonb_build_object('withdrawal', v_w || jsonb_build_object(
      'holdBy', p ->> 'actorId', 'holdAt', p ->> 'now'));
  else
    if app_nullable(v_w -> 'holdBy') is null then raise exception 'CONFLICT'; end if;
    v_next := v_m || jsonb_build_object('withdrawal', v_w || jsonb_build_object(
      'holdBy', null, 'holdAt', null, 'requestedAt', p ->> 'now'));
  end if;

  perform app_put('members', app_replace(v_members, v_id, v_next));
  perform app_audit(p ->> 'auditId', p ->> 'auditAt', p ->> 'actorId',
    case v_op when 'cancel' then 'withdrawal.cancel'
              when 'hold' then 'withdrawal.hold'
              else 'withdrawal.release-hold' end,
    'members', v_id);
  return jsonb_build_object('touched', jsonb_build_array('members'));
end $$;

create or replace function flow_approve_application(p jsonb) returns jsonb
language plpgsql set search_path = public as $$
declare
  v_id        text := p ->> 'id';
  v_apps      jsonb;
  v_app       jsonb;
  v_email     text;
  v_admin     boolean;
  v_members   jsonb;
  v_member    jsonb;
  v_infos     jsonb;
  v_info      jsonb;
  v_lp_info   jsonb;
  v_lp_member jsonb;
  v_member_id text;
  v_regs      jsonb;
  v_touched   text[] := array['applications'];
begin
  perform app_require(p, array['id', 'now', 'today', 'term', 'memberId', 'privateInfoId', 'registrationId']);
  perform app_lock(array['applications', 'members', 'private-info', 'registrations']);
  v_apps := app_rows('applications');
  v_app := app_find(v_apps, v_id);
  if v_app is null then
    -- gone: converted already (its registration exists) or never there
    if exists (select 1 from jsonb_array_elements(app_rows('registrations')) r
                where r ->> 'sourceRequestId' = v_id) then
      raise exception 'CONFLICT';
    end if;
    raise exception 'NOT_FOUND';
  end if;

  v_email := lower(trim(v_app ->> 'email'));
  -- bootstrap admins are stamped on conversion; the record is the truth after
  -- (sha256 hex of normalized emails: the addresses stay out of RPC arguments)
  v_admin := coalesce(p -> 'adminEmailHashes', '[]'::jsonb)
             ? encode(sha256(convert_to(v_email, 'UTF8')), 'hex');
  v_members := app_rows('members');
  v_infos := app_rows('private-info');
  select i into v_info from jsonb_array_elements(v_infos) i
   where lower(trim(i ->> 'email')) = v_email limit 1;

  if v_info is not null then
    -- returning member: refresh contact details from the application
    v_member_id := v_info ->> 'memberId';
    -- D-000272: existing members never regain admin from env on registration.
    perform app_put('private-info', app_replace(v_infos, v_info ->> 'id',
      v_info || jsonb_build_object(
        'phone', v_app -> 'phone',
        'studentId', coalesce(nullif(v_app ->> 'studentId', ''), v_info ->> 'studentId', ''),
        'background', v_app -> 'background')));
    v_touched := v_touched || array['private-info'];
  else
    -- new member. Continuity fields come from the legacy archive (join date,
    -- officer history, project); status, alumni flags and publicContact do
    -- not (charter reclassification, consent re-check).
    select i into v_lp_info from jsonb_array_elements(app_rows('legacy-private-info')) i
     where lower(trim(i ->> 'email')) = v_email limit 1;
    if v_lp_info is not null then
      v_lp_member := app_find(app_rows('legacy-members'), v_lp_info ->> 'memberId');
    end if;

    select m into v_member from jsonb_array_elements(v_members) m
     where m ->> 'sourceRequestId' = v_id limit 1;
    if v_member is null then
      v_member := jsonb_build_object(
        'id', p ->> 'memberId',
        'name', v_app -> 'name',
        'department', v_app -> 'department',
        'joinedAt', coalesce(app_nullable(v_lp_member -> 'joinedAt'), to_jsonb(p ->> 'today')),
        'status', 'associate',
        'statusChangedAt', p ->> 'now',
        'withdrawal', null,
        'isAlumni', false,
        'alumniRevoked', false,
        'alumniRevocationReason', null,
        'roles', coalesce(v_lp_member -> 'roles', '[]'::jsonb),
        'isAdmin', v_admin,
        'publicContact', null, -- deprecated, written by nobody (#19)
        'project', coalesce(v_lp_member -> 'project', 'null'::jsonb),
        'legacyMemberId', coalesce(v_lp_info -> 'memberId', 'null'::jsonb),
        'sourceRequestId', v_id);
      -- no new member without a join date (#3, audit LC11-3)
      if coalesce(v_member ->> 'joinedAt', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
        raise exception 'VALIDATION_FAILED' using detail = 'missing-joinedAt';
      end if;
      perform app_put('members', v_members || jsonb_build_array(v_member));
      v_touched := v_touched || array['members'];
    end if;
    v_member_id := v_member ->> 'id';

    if not exists (select 1 from jsonb_array_elements(v_infos) i
                    where i ->> 'sourceRequestId' = v_id) then
      perform app_put('private-info', v_infos || jsonb_build_array(jsonb_build_object(
        'id', p ->> 'privateInfoId',
        'memberId', v_member_id,
        'email', v_app -> 'email',
        'phone', v_app -> 'phone',
        'studentId', coalesce(v_app -> 'studentId', '""'::jsonb),
        'background', v_app -> 'background',
        'mailPrefs', jsonb_build_object('announcements', true),
        'hidePublicPhone', false,
        'sourceRequestId', v_id)));
      v_touched := v_touched || array['private-info'];
    end if;
  end if;

  -- S9: this term's registration — the source of every membership right
  v_regs := app_rows('registrations');
  if not exists (select 1 from jsonb_array_elements(v_regs) r
                  where r ->> 'sourceRequestId' = v_id) then
    perform app_put('registrations', v_regs || jsonb_build_array(jsonb_build_object(
      'id', p ->> 'registrationId',
      'memberId', v_member_id,
      'term', p ->> 'term',
      'registeredAt', p ->> 'now',
      'sourceRequestId', v_id)));
    v_touched := v_touched || array['registrations'];
  end if;

  perform app_put('applications', app_without(v_apps, 'id', v_id));

  return jsonb_build_object(
    'touched', to_jsonb(v_touched),
    'name', v_app ->> 'name',
    'email', v_app ->> 'email',
    'memberId', v_member_id);
end $$;

do $$ declare f text; begin
  foreach f in array array['flow_request_withdrawal(jsonb)','flow_member_withdrawal(jsonb)','flow_approve_application(jsonb)'] loop
    execute format('revoke all on function %s from public',f);
    if exists(select 1 from pg_roles where rolname='anon') then execute format('revoke all on function %s from anon',f); end if;
    if exists(select 1 from pg_roles where rolname='authenticated') then execute format('revoke all on function %s from authenticated',f); end if;
    if exists(select 1 from pg_roles where rolname='service_role') then execute format('grant execute on function %s to service_role',f); end if;
  end loop;
end $$;
