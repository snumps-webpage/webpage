-- Batched conditional multi-table read RPC:
-- Accepts { "known": { "<tableName>": <version | null>, ... } } and returns
-- { "tables": { "<tableName>": { "exists": bool, "version": int | null, "changed": bool, "doc"?: jsonb } } }
-- in a single PostgREST/Postgres round-trip, omitting `doc` whenever the caller's
-- known version matches the stored version.
create or replace function flow_read_tables(p jsonb) returns jsonb
language sql stable set search_path = public as $$
  with req as (
    select
      e.key as name,
      case
        when jsonb_typeof(e.value) = 'number' then (e.value)::bigint
        else null
      end as known_version
    from jsonb_each(coalesce(p -> 'known', '{}'::jsonb)) as e(key, value)
  ),
  resolved as (
    select
      r.name,
      case
        when t.name is null then
          jsonb_build_object('exists', false, 'version', null, 'changed', true)
        when r.known_version is not null and t.version = r.known_version then
          jsonb_build_object('exists', true, 'version', t.version, 'changed', false)
        else
          jsonb_build_object('exists', true, 'version', t.version, 'changed', true, 'doc', t.doc)
      end as entry
    from req r
    left join app_tables t on t.name = r.name
  )
  select jsonb_build_object(
    'tables',
    coalesce((select jsonb_object_agg(name, entry) from resolved), '{}'::jsonb)
  );
$$;

do $$ begin
  revoke all on function flow_read_tables(jsonb) from public;
  if exists(select 1 from pg_roles where rolname = 'service_role') then
    revoke all on function flow_read_tables(jsonb) from anon, authenticated;
    grant execute on function flow_read_tables(jsonb) to service_role;
  end if;
end $$;
