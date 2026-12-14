-- ============================================================================
-- 20261208020000_relational_normalization.sql — Phase 1 Expand (Zero-Downtime)
--
-- Spec: docs/specs/2026-12-08-relational-normalization-design.md
-- Creates 24 normalized relational tables (`rel_*`) with typed indexed columns
-- and deny-all RLS, attaches transactional sync triggers on `app_tables` and
-- `app_queues`, backfills all existing data idempotently, and adds 4 indexed
-- hot-path read RPCs (`flow_resolve_member_by_email`,
-- `flow_has_application_by_email`, `flow_list_pending_attendance`,
-- `flow_get_event_by_path`).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Normalized relational tables (23 entity tables + rel_attendance_records)
-- ---------------------------------------------------------------------------

create table if not exists rel_members (
  id               text primary key,
  name             text,
  department       text,
  joined_at        text,
  status           text,
  is_admin         boolean,
  is_alumni        boolean,
  alumni_revoked   boolean,
  legacy_member_id text,
  payload          jsonb not null
);

create table if not exists rel_legacy_members (
  id               text primary key,
  name             text,
  department       text,
  joined_at        text,
  status           text,
  is_admin         boolean,
  is_alumni        boolean,
  alumni_revoked   boolean,
  legacy_member_id text,
  payload          jsonb not null
);

create table if not exists rel_private_info (
  id        text primary key,
  member_id text,
  email     text,
  phone     text,
  payload   jsonb not null
);

create table if not exists rel_legacy_private_info (
  id        text primary key,
  member_id text,
  email     text,
  phone     text,
  payload   jsonb not null
);

create table if not exists rel_registrations (
  id            text primary key,
  member_id     text,
  term          text,
  registered_at text,
  payload       jsonb not null
);

create table if not exists rel_applications (
  id         text primary key,
  name       text,
  email      text,
  department text,
  created_at text,
  payload    jsonb not null
);

create table if not exists rel_role_titles (
  id         text primary key,
  title      text,
  updated_at text,
  payload    jsonb not null
);

create table if not exists rel_executive_profiles (
  id         text primary key,
  member_id  text,
  updated_at text,
  payload    jsonb not null
);

create table if not exists rel_seminar_series (
  id          text primary key,
  title       text,
  description text,
  payload     jsonb not null
);

create table if not exists rel_seminars (
  id                 text primary key,
  series_id          text,
  session_no         integer,
  title              text,
  semester           text,
  publication_status text,
  kind               text,
  activity_id        text,
  starts_at          text,
  payload            jsonb not null
);

create table if not exists rel_seminar_requests (
  id           text primary key,
  title        text,
  requester_id text,
  status       text,
  created_at   text,
  payload      jsonb not null
);

create table if not exists rel_speakers (
  id          text primary key,
  name        text,
  affiliation text,
  email       text,
  created_at  text,
  updated_at  text,
  payload     jsonb not null
);

create table if not exists rel_studies (
  id       text primary key,
  title    text,
  semester text,
  status   text,
  payload  jsonb not null
);

create table if not exists rel_study_requests (
  id           text primary key,
  title        text,
  semester     text,
  requester_id text,
  status       text,
  created_at   text,
  payload      jsonb not null
);

create table if not exists rel_activities (
  id        text primary key,
  title     text,
  type      text,
  starts_at text,
  ends_at   text,
  study_id  text,
  payload   jsonb not null
);

create table if not exists rel_events (
  id          text primary key,
  title       text,
  type        text,
  status      text,
  path_id     text,
  attend_code text,
  activity_id text,
  study_id    text,
  session_no  integer,
  starts_at   text,
  ends_at     text,
  payload     jsonb not null
);

create table if not exists rel_gallery_dinner (
  id          text primary key,
  year        text,
  activity_id text,
  payload     jsonb not null
);

create table if not exists rel_mail_templates (
  id         text primary key,
  key        text,
  enabled    boolean,
  updated_at text,
  payload    jsonb not null
);

create table if not exists rel_mail_rules (
  id           text primary key,
  event        text,
  template_key text,
  recipient    text,
  enabled      boolean,
  updated_at   text,
  payload      jsonb not null
);

create table if not exists rel_mail_rule_history (
  event      text primary key,
  updated_at text,
  payload    jsonb not null
);

create table if not exists rel_mail_variables (
  id         text primary key,
  key        text,
  updated_at text,
  payload    jsonb not null
);

create table if not exists rel_mail_broadcasts (
  id          text primary key,
  message_id  text,
  status      text,
  sent_by     text,
  started_at  text,
  finished_at text,
  payload     jsonb not null
);

create table if not exists rel_mail_broadcast_drafts (
  id         text primary key,
  s3_key     text,
  message_id text,
  saved_by   text,
  saved_at   text,
  payload    jsonb not null
);

create table if not exists rel_attendance_records (
  id         text primary key,
  event_id   text not null,
  member_id  text,
  start_time text,
  end_time   text,
  status     text,
  payload    jsonb not null
);

-- ---------------------------------------------------------------------------
-- 2. Indexes
-- ---------------------------------------------------------------------------

create index if not exists idx_rel_members_status
  on rel_members (status);
create index if not exists idx_rel_members_legacy
  on rel_members (legacy_member_id) where legacy_member_id is not null;

create index if not exists idx_rel_legacy_members_status
  on rel_legacy_members (status);
create index if not exists idx_rel_legacy_members_name
  on rel_legacy_members (name);

create index if not exists idx_rel_private_info_email_lower
  on rel_private_info (lower(email));
create index if not exists idx_rel_private_info_member_id
  on rel_private_info (member_id);

create index if not exists idx_rel_legacy_private_info_email_lower
  on rel_legacy_private_info (lower(email));
create index if not exists idx_rel_legacy_private_info_member_id
  on rel_legacy_private_info (member_id);

create index if not exists idx_rel_registrations_member_term
  on rel_registrations (member_id, term);
create index if not exists idx_rel_registrations_term
  on rel_registrations (term);

create index if not exists idx_rel_applications_email_lower
  on rel_applications (lower(email));
create index if not exists idx_rel_applications_created_at
  on rel_applications (created_at);

create index if not exists idx_rel_role_titles_title
  on rel_role_titles (title);

create index if not exists idx_rel_executive_profiles_member_id
  on rel_executive_profiles (member_id);

create index if not exists idx_rel_seminar_series_title
  on rel_seminar_series (title);

create index if not exists idx_rel_seminars_series_session
  on rel_seminars (series_id, session_no);
create index if not exists idx_rel_seminars_pub_semester
  on rel_seminars (publication_status, semester);
create index if not exists idx_rel_seminars_activity_id
  on rel_seminars (activity_id) where activity_id is not null;

create index if not exists idx_rel_seminar_requests_status_created
  on rel_seminar_requests (status, created_at);
create index if not exists idx_rel_seminar_requests_requester
  on rel_seminar_requests (requester_id);

create index if not exists idx_rel_speakers_name
  on rel_speakers (name);
create index if not exists idx_rel_speakers_email_lower
  on rel_speakers (lower(email));

create index if not exists idx_rel_studies_status_semester
  on rel_studies (status, semester);

create index if not exists idx_rel_study_requests_status_created
  on rel_study_requests (status, created_at);
create index if not exists idx_rel_study_requests_requester
  on rel_study_requests (requester_id);

create index if not exists idx_rel_activities_study_id
  on rel_activities (study_id) where study_id is not null;
create index if not exists idx_rel_activities_type
  on rel_activities (type);
create index if not exists idx_rel_activities_starts_at
  on rel_activities (starts_at);

create index if not exists idx_rel_events_path_id
  on rel_events (path_id);
create index if not exists idx_rel_events_activity_id
  on rel_events (activity_id);
create index if not exists idx_rel_events_study_id
  on rel_events (study_id) where study_id is not null;
create index if not exists idx_rel_events_status
  on rel_events (status);

create index if not exists idx_rel_gallery_dinner_year
  on rel_gallery_dinner (year);
create index if not exists idx_rel_gallery_dinner_activity_id
  on rel_gallery_dinner (activity_id) where activity_id is not null;

create index if not exists idx_rel_mail_templates_key
  on rel_mail_templates (key);

create index if not exists idx_rel_mail_rules_event_enabled
  on rel_mail_rules (event, enabled);

create index if not exists idx_rel_mail_rule_history_updated_at
  on rel_mail_rule_history (updated_at);

create index if not exists idx_rel_mail_variables_key
  on rel_mail_variables (key);

create index if not exists idx_rel_mail_broadcasts_message_id
  on rel_mail_broadcasts (message_id);
create index if not exists idx_rel_mail_broadcasts_status_started
  on rel_mail_broadcasts (status, started_at);

create index if not exists idx_rel_mail_broadcast_drafts_message_id
  on rel_mail_broadcast_drafts (message_id);

create index if not exists idx_rel_attendance_event_status
  on rel_attendance_records (event_id, status);
create index if not exists idx_rel_attendance_pending
  on rel_attendance_records (event_id, start_time, id)
  where status = 'pending';
create index if not exists idx_rel_attendance_member
  on rel_attendance_records (member_id);

-- ---------------------------------------------------------------------------
-- 3. Deny-all RLS on all 24 normalized tables (matches 20260901000000 §2)
-- ---------------------------------------------------------------------------

do $$ declare t text; begin
  foreach t in array array[
    'rel_members',
    'rel_legacy_members',
    'rel_private_info',
    'rel_legacy_private_info',
    'rel_registrations',
    'rel_applications',
    'rel_role_titles',
    'rel_executive_profiles',
    'rel_seminar_series',
    'rel_seminars',
    'rel_seminar_requests',
    'rel_speakers',
    'rel_studies',
    'rel_study_requests',
    'rel_activities',
    'rel_events',
    'rel_gallery_dinner',
    'rel_mail_templates',
    'rel_mail_rules',
    'rel_mail_rule_history',
    'rel_mail_variables',
    'rel_mail_broadcasts',
    'rel_mail_broadcast_drafts',
    'rel_attendance_records'
  ] loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Set-based transactional sync functions & triggers
-- ---------------------------------------------------------------------------

create or replace function app_sync_relational_table(p_name text, p_doc jsonb)
returns void language plpgsql set search_path = public as $$
declare
  v_rows jsonb;
begin
  -- A malformed envelope (not schemaVersion 1 with a `rows` array) must not
  -- leave the previous projection in place: readers of rel_* (login) would keep
  -- authorizing from rows the document no longer vouches for. Sync it as an
  -- empty document instead, the same way the DELETE trigger path does, so the
  -- projection is cleared. Never raise here: that would fail the document write.
  if p_doc is null
     or jsonb_typeof(p_doc) <> 'object'
     or coalesce(p_doc ->> 'schemaVersion', '') <> '1'
     or jsonb_typeof(p_doc -> 'rows') <> 'array' then
    v_rows := '[]'::jsonb;
  else
    v_rows := p_doc -> 'rows';
  end if;

  if p_name = 'members' then
    with src as (
      select distinct on (r ->> 'id')
        r ->> 'id' as id,
        r ->> 'name' as name,
        r ->> 'department' as department,
        r ->> 'joinedAt' as joined_at,
        r ->> 'status' as status,
        case when jsonb_typeof(r -> 'isAdmin') = 'boolean' then (r ->> 'isAdmin')::boolean end as is_admin,
        case when jsonb_typeof(r -> 'isAlumni') = 'boolean' then (r ->> 'isAlumni')::boolean end as is_alumni,
        case when jsonb_typeof(r -> 'alumniRevoked') = 'boolean' then (r ->> 'alumniRevoked')::boolean end as alumni_revoked,
        nullif(r ->> 'legacyMemberId', '') as legacy_member_id,
        r as payload
      from jsonb_array_elements(v_rows) r
      where jsonb_typeof(r) = 'object' and nullif(r ->> 'id', '') is not null
    ),
    del as (
      delete from rel_members t where not exists (select 1 from src s where s.id = t.id)
    )
    insert into rel_members (id, name, department, joined_at, status, is_admin, is_alumni, alumni_revoked, legacy_member_id, payload)
    select id, name, department, joined_at, status, is_admin, is_alumni, alumni_revoked, legacy_member_id, payload from src
    on conflict (id) do update set
      name = excluded.name,
      department = excluded.department,
      joined_at = excluded.joined_at,
      status = excluded.status,
      is_admin = excluded.is_admin,
      is_alumni = excluded.is_alumni,
      alumni_revoked = excluded.alumni_revoked,
      legacy_member_id = excluded.legacy_member_id,
      payload = excluded.payload
    where rel_members.payload is distinct from excluded.payload;

  elsif p_name = 'legacy-members' then
    with src as (
      select distinct on (r ->> 'id')
        r ->> 'id' as id,
        r ->> 'name' as name,
        r ->> 'department' as department,
        r ->> 'joinedAt' as joined_at,
        r ->> 'status' as status,
        case when jsonb_typeof(r -> 'isAdmin') = 'boolean' then (r ->> 'isAdmin')::boolean end as is_admin,
        case when jsonb_typeof(r -> 'isAlumni') = 'boolean' then (r ->> 'isAlumni')::boolean end as is_alumni,
        case when jsonb_typeof(r -> 'alumniRevoked') = 'boolean' then (r ->> 'alumniRevoked')::boolean end as alumni_revoked,
        nullif(r ->> 'legacyMemberId', '') as legacy_member_id,
        r as payload
      from jsonb_array_elements(v_rows) r
      where jsonb_typeof(r) = 'object' and nullif(r ->> 'id', '') is not null
    ),
    del as (
      delete from rel_legacy_members t where not exists (select 1 from src s where s.id = t.id)
    )
    insert into rel_legacy_members (id, name, department, joined_at, status, is_admin, is_alumni, alumni_revoked, legacy_member_id, payload)
    select id, name, department, joined_at, status, is_admin, is_alumni, alumni_revoked, legacy_member_id, payload from src
    on conflict (id) do update set
      name = excluded.name,
      department = excluded.department,
      joined_at = excluded.joined_at,
      status = excluded.status,
      is_admin = excluded.is_admin,
      is_alumni = excluded.is_alumni,
      alumni_revoked = excluded.alumni_revoked,
      legacy_member_id = excluded.legacy_member_id,
      payload = excluded.payload
    where rel_legacy_members.payload is distinct from excluded.payload;

  elsif p_name = 'private-info' then
    with src as (
      select distinct on (r ->> 'id')
        r ->> 'id' as id,
        r ->> 'memberId' as member_id,
        r ->> 'email' as email,
        r ->> 'phone' as phone,
        r as payload
      from jsonb_array_elements(v_rows) r
      where jsonb_typeof(r) = 'object' and nullif(r ->> 'id', '') is not null
    ),
    del as (
      delete from rel_private_info t where not exists (select 1 from src s where s.id = t.id)
    )
    insert into rel_private_info (id, member_id, email, phone, payload)
    select id, member_id, email, phone, payload from src
    on conflict (id) do update set
      member_id = excluded.member_id,
      email = excluded.email,
      phone = excluded.phone,
      payload = excluded.payload
    where rel_private_info.payload is distinct from excluded.payload;

  elsif p_name = 'legacy-private-info' then
    with src as (
      select distinct on (r ->> 'id')
        r ->> 'id' as id,
        r ->> 'memberId' as member_id,
        r ->> 'email' as email,
        r ->> 'phone' as phone,
        r as payload
      from jsonb_array_elements(v_rows) r
      where jsonb_typeof(r) = 'object' and nullif(r ->> 'id', '') is not null
    ),
    del as (
      delete from rel_legacy_private_info t where not exists (select 1 from src s where s.id = t.id)
    )
    insert into rel_legacy_private_info (id, member_id, email, phone, payload)
    select id, member_id, email, phone, payload from src
    on conflict (id) do update set
      member_id = excluded.member_id,
      email = excluded.email,
      phone = excluded.phone,
      payload = excluded.payload
    where rel_legacy_private_info.payload is distinct from excluded.payload;

  elsif p_name = 'registrations' then
    with src as (
      select distinct on (r ->> 'id')
        r ->> 'id' as id,
        r ->> 'memberId' as member_id,
        r ->> 'term' as term,
        r ->> 'registeredAt' as registered_at,
        r as payload
      from jsonb_array_elements(v_rows) r
      where jsonb_typeof(r) = 'object' and nullif(r ->> 'id', '') is not null
    ),
    del as (
      delete from rel_registrations t where not exists (select 1 from src s where s.id = t.id)
    )
    insert into rel_registrations (id, member_id, term, registered_at, payload)
    select id, member_id, term, registered_at, payload from src
    on conflict (id) do update set
      member_id = excluded.member_id,
      term = excluded.term,
      registered_at = excluded.registered_at,
      payload = excluded.payload
    where rel_registrations.payload is distinct from excluded.payload;

  elsif p_name = 'applications' then
    with src as (
      select distinct on (r ->> 'id')
        r ->> 'id' as id,
        r ->> 'name' as name,
        r ->> 'email' as email,
        r ->> 'department' as department,
        r ->> 'createdAt' as created_at,
        r as payload
      from jsonb_array_elements(v_rows) r
      where jsonb_typeof(r) = 'object' and nullif(r ->> 'id', '') is not null
    ),
    del as (
      delete from rel_applications t where not exists (select 1 from src s where s.id = t.id)
    )
    insert into rel_applications (id, name, email, department, created_at, payload)
    select id, name, email, department, created_at, payload from src
    on conflict (id) do update set
      name = excluded.name,
      email = excluded.email,
      department = excluded.department,
      created_at = excluded.created_at,
      payload = excluded.payload
    where rel_applications.payload is distinct from excluded.payload;

  elsif p_name = 'role-titles' then
    with src as (
      select distinct on (r ->> 'id')
        r ->> 'id' as id,
        r ->> 'title' as title,
        r ->> 'updatedAt' as updated_at,
        r as payload
      from jsonb_array_elements(v_rows) r
      where jsonb_typeof(r) = 'object' and nullif(r ->> 'id', '') is not null
    ),
    del as (
      delete from rel_role_titles t where not exists (select 1 from src s where s.id = t.id)
    )
    insert into rel_role_titles (id, title, updated_at, payload)
    select id, title, updated_at, payload from src
    on conflict (id) do update set
      title = excluded.title,
      updated_at = excluded.updated_at,
      payload = excluded.payload
    where rel_role_titles.payload is distinct from excluded.payload;

  elsif p_name = 'executive-profiles' then
    with src as (
      select distinct on (r ->> 'id')
        r ->> 'id' as id,
        r ->> 'memberId' as member_id,
        r ->> 'updatedAt' as updated_at,
        r as payload
      from jsonb_array_elements(v_rows) r
      where jsonb_typeof(r) = 'object' and nullif(r ->> 'id', '') is not null
    ),
    del as (
      delete from rel_executive_profiles t where not exists (select 1 from src s where s.id = t.id)
    )
    insert into rel_executive_profiles (id, member_id, updated_at, payload)
    select id, member_id, updated_at, payload from src
    on conflict (id) do update set
      member_id = excluded.member_id,
      updated_at = excluded.updated_at,
      payload = excluded.payload
    where rel_executive_profiles.payload is distinct from excluded.payload;

  elsif p_name = 'seminar-series' then
    with src as (
      select distinct on (r ->> 'id')
        r ->> 'id' as id,
        r ->> 'title' as title,
        r ->> 'description' as description,
        r as payload
      from jsonb_array_elements(v_rows) r
      where jsonb_typeof(r) = 'object' and nullif(r ->> 'id', '') is not null
    ),
    del as (
      delete from rel_seminar_series t where not exists (select 1 from src s where s.id = t.id)
    )
    insert into rel_seminar_series (id, title, description, payload)
    select id, title, description, payload from src
    on conflict (id) do update set
      title = excluded.title,
      description = excluded.description,
      payload = excluded.payload
    where rel_seminar_series.payload is distinct from excluded.payload;

  elsif p_name = 'seminars' then
    with src as (
      select distinct on (r ->> 'id')
        r ->> 'id' as id,
        nullif(r ->> 'seriesId', '') as series_id,
        case
          when jsonb_typeof(r -> 'sessionNo') = 'number'
           and (r ->> 'sessionNo') ~ '^[0-9]{1,9}$' -- always fits int4; larger -> null
          then (r ->> 'sessionNo')::integer
        end as session_no,
        r ->> 'title' as title,
        r ->> 'semester' as semester,
        r ->> 'publicationStatus' as publication_status,
        r ->> 'kind' as kind,
        nullif(r ->> 'activityId', '') as activity_id,
        r -> 'schedule' ->> 'startsAt' as starts_at,
        r as payload
      from jsonb_array_elements(v_rows) r
      where jsonb_typeof(r) = 'object' and nullif(r ->> 'id', '') is not null
    ),
    del as (
      delete from rel_seminars t where not exists (select 1 from src s where s.id = t.id)
    )
    insert into rel_seminars (id, series_id, session_no, title, semester, publication_status, kind, activity_id, starts_at, payload)
    select id, series_id, session_no, title, semester, publication_status, kind, activity_id, starts_at, payload from src
    on conflict (id) do update set
      series_id = excluded.series_id,
      session_no = excluded.session_no,
      title = excluded.title,
      semester = excluded.semester,
      publication_status = excluded.publication_status,
      kind = excluded.kind,
      activity_id = excluded.activity_id,
      starts_at = excluded.starts_at,
      payload = excluded.payload
    where rel_seminars.payload is distinct from excluded.payload;

  elsif p_name = 'seminar-requests' then
    with src as (
      select distinct on (r ->> 'id')
        r ->> 'id' as id,
        r ->> 'title' as title,
        r ->> 'requesterId' as requester_id,
        r ->> 'status' as status,
        r ->> 'createdAt' as created_at,
        r as payload
      from jsonb_array_elements(v_rows) r
      where jsonb_typeof(r) = 'object' and nullif(r ->> 'id', '') is not null
    ),
    del as (
      delete from rel_seminar_requests t where not exists (select 1 from src s where s.id = t.id)
    )
    insert into rel_seminar_requests (id, title, requester_id, status, created_at, payload)
    select id, title, requester_id, status, created_at, payload from src
    on conflict (id) do update set
      title = excluded.title,
      requester_id = excluded.requester_id,
      status = excluded.status,
      created_at = excluded.created_at,
      payload = excluded.payload
    where rel_seminar_requests.payload is distinct from excluded.payload;

  elsif p_name = 'speakers' then
    with src as (
      select distinct on (r ->> 'id')
        r ->> 'id' as id,
        r ->> 'name' as name,
        r ->> 'affiliation' as affiliation,
        r ->> 'email' as email,
        r ->> 'createdAt' as created_at,
        r ->> 'updatedAt' as updated_at,
        r as payload
      from jsonb_array_elements(v_rows) r
      where jsonb_typeof(r) = 'object' and nullif(r ->> 'id', '') is not null
    ),
    del as (
      delete from rel_speakers t where not exists (select 1 from src s where s.id = t.id)
    )
    insert into rel_speakers (id, name, affiliation, email, created_at, updated_at, payload)
    select id, name, affiliation, email, created_at, updated_at, payload from src
    on conflict (id) do update set
      name = excluded.name,
      affiliation = excluded.affiliation,
      email = excluded.email,
      created_at = excluded.created_at,
      updated_at = excluded.updated_at,
      payload = excluded.payload
    where rel_speakers.payload is distinct from excluded.payload;

  elsif p_name = 'studies' then
    with src as (
      select distinct on (r ->> 'id')
        r ->> 'id' as id,
        r ->> 'title' as title,
        r ->> 'semester' as semester,
        r ->> 'status' as status,
        r as payload
      from jsonb_array_elements(v_rows) r
      where jsonb_typeof(r) = 'object' and nullif(r ->> 'id', '') is not null
    ),
    del as (
      delete from rel_studies t where not exists (select 1 from src s where s.id = t.id)
    )
    insert into rel_studies (id, title, semester, status, payload)
    select id, title, semester, status, payload from src
    on conflict (id) do update set
      title = excluded.title,
      semester = excluded.semester,
      status = excluded.status,
      payload = excluded.payload
    where rel_studies.payload is distinct from excluded.payload;

  elsif p_name = 'study-requests' then
    with src as (
      select distinct on (r ->> 'id')
        r ->> 'id' as id,
        r ->> 'title' as title,
        r ->> 'semester' as semester,
        r ->> 'requesterId' as requester_id,
        r ->> 'status' as status,
        r ->> 'createdAt' as created_at,
        r as payload
      from jsonb_array_elements(v_rows) r
      where jsonb_typeof(r) = 'object' and nullif(r ->> 'id', '') is not null
    ),
    del as (
      delete from rel_study_requests t where not exists (select 1 from src s where s.id = t.id)
    )
    insert into rel_study_requests (id, title, semester, requester_id, status, created_at, payload)
    select id, title, semester, requester_id, status, created_at, payload from src
    on conflict (id) do update set
      title = excluded.title,
      semester = excluded.semester,
      requester_id = excluded.requester_id,
      status = excluded.status,
      created_at = excluded.created_at,
      payload = excluded.payload
    where rel_study_requests.payload is distinct from excluded.payload;

  elsif p_name = 'activities' then
    with src as (
      select distinct on (r ->> 'id')
        r ->> 'id' as id,
        r ->> 'title' as title,
        r ->> 'type' as type,
        r -> 'date' ->> 'start' as starts_at,
        r -> 'date' ->> 'end' as ends_at,
        nullif(r ->> 'studyId', '') as study_id,
        r as payload
      from jsonb_array_elements(v_rows) r
      where jsonb_typeof(r) = 'object' and nullif(r ->> 'id', '') is not null
    ),
    del as (
      delete from rel_activities t where not exists (select 1 from src s where s.id = t.id)
    )
    insert into rel_activities (id, title, type, starts_at, ends_at, study_id, payload)
    select id, title, type, starts_at, ends_at, study_id, payload from src
    on conflict (id) do update set
      title = excluded.title,
      type = excluded.type,
      starts_at = excluded.starts_at,
      ends_at = excluded.ends_at,
      study_id = excluded.study_id,
      payload = excluded.payload
    where rel_activities.payload is distinct from excluded.payload;

  elsif p_name = 'events' then
    with src as (
      select distinct on (r ->> 'id')
        r ->> 'id' as id,
        r ->> 'title' as title,
        r ->> 'type' as type,
        r ->> 'status' as status,
        r ->> 'pathId' as path_id,
        r ->> 'attendCode' as attend_code,
        r ->> 'activityId' as activity_id,
        nullif(r ->> 'studyId', '') as study_id,
        case
          when jsonb_typeof(r -> 'sessionNo') = 'number'
           and (r ->> 'sessionNo') ~ '^[0-9]{1,9}$' -- always fits int4; larger -> null
          then (r ->> 'sessionNo')::integer
        end as session_no,
        r -> 'date' ->> 'start' as starts_at,
        r -> 'date' ->> 'end' as ends_at,
        r as payload
      from jsonb_array_elements(v_rows) r
      where jsonb_typeof(r) = 'object' and nullif(r ->> 'id', '') is not null
    ),
    del as (
      delete from rel_events t where not exists (select 1 from src s where s.id = t.id)
    )
    insert into rel_events (id, title, type, status, path_id, attend_code, activity_id, study_id, session_no, starts_at, ends_at, payload)
    select id, title, type, status, path_id, attend_code, activity_id, study_id, session_no, starts_at, ends_at, payload from src
    on conflict (id) do update set
      title = excluded.title,
      type = excluded.type,
      status = excluded.status,
      path_id = excluded.path_id,
      attend_code = excluded.attend_code,
      activity_id = excluded.activity_id,
      study_id = excluded.study_id,
      session_no = excluded.session_no,
      starts_at = excluded.starts_at,
      ends_at = excluded.ends_at,
      payload = excluded.payload
    where rel_events.payload is distinct from excluded.payload;

  elsif p_name = 'gallery-dinner' then
    with src as (
      select distinct on (r ->> 'id')
        r ->> 'id' as id,
        r ->> 'year' as year,
        nullif(r ->> 'activityId', '') as activity_id,
        r as payload
      from jsonb_array_elements(v_rows) r
      where jsonb_typeof(r) = 'object' and nullif(r ->> 'id', '') is not null
    ),
    del as (
      delete from rel_gallery_dinner t where not exists (select 1 from src s where s.id = t.id)
    )
    insert into rel_gallery_dinner (id, year, activity_id, payload)
    select id, year, activity_id, payload from src
    on conflict (id) do update set
      year = excluded.year,
      activity_id = excluded.activity_id,
      payload = excluded.payload
    where rel_gallery_dinner.payload is distinct from excluded.payload;

  elsif p_name = 'mail-templates' then
    with src as (
      select distinct on (r ->> 'id')
        r ->> 'id' as id,
        r ->> 'key' as key,
        case when jsonb_typeof(r -> 'enabled') = 'boolean' then (r ->> 'enabled')::boolean end as enabled,
        r ->> 'updatedAt' as updated_at,
        r as payload
      from jsonb_array_elements(v_rows) r
      where jsonb_typeof(r) = 'object' and nullif(r ->> 'id', '') is not null
    ),
    del as (
      delete from rel_mail_templates t where not exists (select 1 from src s where s.id = t.id)
    )
    insert into rel_mail_templates (id, key, enabled, updated_at, payload)
    select id, key, enabled, updated_at, payload from src
    on conflict (id) do update set
      key = excluded.key,
      enabled = excluded.enabled,
      updated_at = excluded.updated_at,
      payload = excluded.payload
    where rel_mail_templates.payload is distinct from excluded.payload;

  elsif p_name = 'mail-rules' then
    with src as (
      select distinct on (r ->> 'id')
        r ->> 'id' as id,
        r ->> 'event' as event,
        r ->> 'templateKey' as template_key,
        r ->> 'recipient' as recipient,
        case when jsonb_typeof(r -> 'enabled') = 'boolean' then (r ->> 'enabled')::boolean end as enabled,
        r ->> 'updatedAt' as updated_at,
        r as payload
      from jsonb_array_elements(v_rows) r
      where jsonb_typeof(r) = 'object' and nullif(r ->> 'id', '') is not null
    ),
    del as (
      delete from rel_mail_rules t where not exists (select 1 from src s where s.id = t.id)
    )
    insert into rel_mail_rules (id, event, template_key, recipient, enabled, updated_at, payload)
    select id, event, template_key, recipient, enabled, updated_at, payload from src
    on conflict (id) do update set
      event = excluded.event,
      template_key = excluded.template_key,
      recipient = excluded.recipient,
      enabled = excluded.enabled,
      updated_at = excluded.updated_at,
      payload = excluded.payload
    where rel_mail_rules.payload is distinct from excluded.payload;

  elsif p_name = 'mail-rule-history' then
    with src as (
      select distinct on (r ->> 'event')
        r ->> 'event' as event,
        r ->> 'updatedAt' as updated_at,
        r as payload
      from jsonb_array_elements(v_rows) r
      where jsonb_typeof(r) = 'object' and nullif(r ->> 'event', '') is not null
    ),
    del as (
      delete from rel_mail_rule_history t where not exists (select 1 from src s where s.event = t.event)
    )
    insert into rel_mail_rule_history (event, updated_at, payload)
    select event, updated_at, payload from src
    on conflict (event) do update set
      updated_at = excluded.updated_at,
      payload = excluded.payload
    where rel_mail_rule_history.payload is distinct from excluded.payload;

  elsif p_name = 'mail-variables' then
    with src as (
      select distinct on (r ->> 'id')
        r ->> 'id' as id,
        r ->> 'key' as key,
        r ->> 'updatedAt' as updated_at,
        r as payload
      from jsonb_array_elements(v_rows) r
      where jsonb_typeof(r) = 'object' and nullif(r ->> 'id', '') is not null
    ),
    del as (
      delete from rel_mail_variables t where not exists (select 1 from src s where s.id = t.id)
    )
    insert into rel_mail_variables (id, key, updated_at, payload)
    select id, key, updated_at, payload from src
    on conflict (id) do update set
      key = excluded.key,
      updated_at = excluded.updated_at,
      payload = excluded.payload
    where rel_mail_variables.payload is distinct from excluded.payload;

  elsif p_name = 'mail-broadcasts' then
    with src as (
      select distinct on (r ->> 'id')
        r ->> 'id' as id,
        r ->> 'messageId' as message_id,
        r ->> 'status' as status,
        r ->> 'sentBy' as sent_by,
        r ->> 'startedAt' as started_at,
        r ->> 'finishedAt' as finished_at,
        r as payload
      from jsonb_array_elements(v_rows) r
      where jsonb_typeof(r) = 'object' and nullif(r ->> 'id', '') is not null
    ),
    del as (
      delete from rel_mail_broadcasts t where not exists (select 1 from src s where s.id = t.id)
    )
    insert into rel_mail_broadcasts (id, message_id, status, sent_by, started_at, finished_at, payload)
    select id, message_id, status, sent_by, started_at, finished_at, payload from src
    on conflict (id) do update set
      message_id = excluded.message_id,
      status = excluded.status,
      sent_by = excluded.sent_by,
      started_at = excluded.started_at,
      finished_at = excluded.finished_at,
      payload = excluded.payload
    where rel_mail_broadcasts.payload is distinct from excluded.payload;

  elsif p_name = 'mail-broadcast-drafts' then
    with src as (
      select distinct on (r ->> 'id')
        r ->> 'id' as id,
        r ->> 's3Key' as s3_key,
        r ->> 'messageId' as message_id,
        r ->> 'savedBy' as saved_by,
        r ->> 'savedAt' as saved_at,
        r as payload
      from jsonb_array_elements(v_rows) r
      where jsonb_typeof(r) = 'object' and nullif(r ->> 'id', '') is not null
    ),
    del as (
      delete from rel_mail_broadcast_drafts t where not exists (select 1 from src s where s.id = t.id)
    )
    insert into rel_mail_broadcast_drafts (id, s3_key, message_id, saved_by, saved_at, payload)
    select id, s3_key, message_id, saved_by, saved_at, payload from src
    on conflict (id) do update set
      s3_key = excluded.s3_key,
      message_id = excluded.message_id,
      saved_by = excluded.saved_by,
      saved_at = excluded.saved_at,
      payload = excluded.payload
    where rel_mail_broadcast_drafts.payload is distinct from excluded.payload;
  end if;
end $$;

create or replace function app_sync_relational_queue(p_event_id text, p_doc jsonb)
returns void language plpgsql set search_path = public as $$
declare
  v_rows jsonb;
begin
  -- Malformed envelope: clear this queue's projection (see app_sync_relational_table).
  if p_doc is null
     or jsonb_typeof(p_doc) <> 'object'
     or coalesce(p_doc ->> 'schemaVersion', '') <> '1'
     or jsonb_typeof(p_doc -> 'rows') <> 'array' then
    v_rows := '[]'::jsonb;
  else
    v_rows := p_doc -> 'rows';
  end if;

  with src as (
    select distinct on (r ->> 'id')
      r ->> 'id' as id,
      coalesce(nullif(r ->> 'eventId', ''), p_event_id) as event_id,
      r ->> 'memberId' as member_id,
      r ->> 'startTime' as start_time,
      r ->> 'endTime' as end_time,
      r ->> 'status' as status,
      r as payload
    from jsonb_array_elements(v_rows) r
    where jsonb_typeof(r) = 'object' and nullif(r ->> 'id', '') is not null
  ),
  del as (
    delete from rel_attendance_records t
    where t.event_id = p_event_id
      and not exists (select 1 from src s where s.id = t.id)
  )
  insert into rel_attendance_records (id, event_id, member_id, start_time, end_time, status, payload)
  select id, event_id, member_id, start_time, end_time, status, payload from src
  on conflict (id) do update set
    event_id = excluded.event_id,
    member_id = excluded.member_id,
    start_time = excluded.start_time,
    end_time = excluded.end_time,
    status = excluded.status,
    payload = excluded.payload
  where rel_attendance_records.payload is distinct from excluded.payload
     or rel_attendance_records.event_id is distinct from excluded.event_id;
end $$;

create or replace function app_trg_sync_relational_table() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    perform app_sync_relational_table(old.name, '{"schemaVersion":1,"rows":[]}'::jsonb);
    return null;
  end if;
  perform app_sync_relational_table(new.name, new.doc);
  return null;
end $$;

create or replace function app_trg_sync_relational_queue() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    delete from rel_attendance_records where event_id = old.event_id;
    return null;
  end if;
  perform app_sync_relational_queue(new.event_id, new.doc);
  return null;
end $$;

-- Create the triggers only when absent. This file is re-run against a live
-- database (release-prod.sh step 9); drop + create would leave a window in
-- which a committed document write is not projected. The trigger functions
-- above are replaced in place, so an existing trigger picks up new bodies.
do $$ begin
  if not exists (
    select 1 from pg_trigger
    where tgname = 'trg_app_tables_sync_rel'
      and tgrelid = 'public.app_tables'::regclass
      and not tgisinternal
  ) then
    create trigger trg_app_tables_sync_rel
      after insert or update or delete on app_tables
      for each row execute function app_trg_sync_relational_table();
  end if;
  if not exists (
    select 1 from pg_trigger
    where tgname = 'trg_app_queues_sync_rel'
      and tgrelid = 'public.app_queues'::regclass
      and not tgisinternal
  ) then
    create trigger trg_app_queues_sync_rel
      after insert or update or delete on app_queues
      for each row execute function app_trg_sync_relational_queue();
  end if;
end $$;

create or replace function app_sync_relational_all() returns void
language plpgsql set search_path = public as $$
declare
  rec record;
begin
  -- Block concurrent document writers for the rest of this transaction.
  -- Without it the loop can read a row, a concurrent write can commit (its
  -- trigger projecting the newer rows), and the loop then overwrites that
  -- projection with the older row it read. SHARE ROW EXCLUSIVE conflicts with
  -- the ROW EXCLUSIVE lock every insert/update/delete takes, and with itself
  -- (two backfills serialize), but not with plain reads, and a transaction
  -- never conflicts with its own locks. The loops below run after the lock is
  -- granted, so under READ COMMITTED they see every write committed before it.
  lock table app_tables, app_queues in share row exclusive mode;
  for rec in select name, doc from app_tables loop
    perform app_sync_relational_table(rec.name, rec.doc);
  end loop;
  for rec in select event_id, doc from app_queues loop
    perform app_sync_relational_queue(rec.event_id, rec.doc);
  end loop;
end $$;

-- Idempotent backfill of existing documents & queues on migration apply/re-run.
select app_sync_relational_all();

-- ---------------------------------------------------------------------------
-- 5. Indexed hot-path read RPCs (Phase 1)
-- ---------------------------------------------------------------------------

-- 5a. Authenticated request member resolution (replaces 3 full-table scans)
create or replace function flow_resolve_member_by_email(p jsonb) returns jsonb
language sql stable set search_path = public as $$
  with target as (
    select
      lower(trim(coalesce(p ->> 'email', ''))) as email,
      coalesce(p ->> 'term', '') as term
  ),
  matched_info as (
    select i.member_id, i.payload
    from rel_private_info i
    join target t on lower(i.email) = t.email
    where t.email <> ''
    -- Deterministic when the same email appears twice. The projection does not
    -- keep document array order (the previous TypeScript lookup took the first
    -- row in array order), so the lowest id wins.
    order by i.id
    limit 1
  ),
  matched_member as (
    select m.id, m.payload
    from rel_members m
    join matched_info i on m.id = i.member_id
    limit 1
  )
  select
    case
      when not exists (select 1 from matched_info) then
        jsonb_build_object('found', false)
      when not exists (select 1 from matched_member) then
        jsonb_build_object('found', true, 'info', (select payload from matched_info), 'member', null, 'registered', false)
      else
        jsonb_build_object(
          'found', true,
          'info', (select payload from matched_info),
          'member', (select payload from matched_member),
          'registered', exists (
            select 1
            from rel_registrations r
            join matched_member m on r.member_id = m.id
            join target t on r.term = t.term
          )
        )
    end;
$$;

-- 5b. Applicant wait-zone lookup (replaces full `applications` table scan)
create or replace function flow_has_application_by_email(p jsonb) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object(
    'exists',
    exists (
      select 1
      from rel_applications
      where lower(email) = lower(trim(coalesce(p ->> 'email', '')))
        and trim(coalesce(p ->> 'email', '')) <> ''
    )
  );
$$;

-- 5c. Admin dashboard pending attendance queue (replaces 1 + N queue reads)
create or replace function flow_list_pending_attendance(p jsonb) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object(
    'queues',
    coalesce((
      select jsonb_agg(
        jsonb_build_object('eventId', event_id, 'rows', rows)
        order by event_id
      )
      from (
        select
          event_id,
          jsonb_agg(payload order by start_time, id) as rows
        from rel_attendance_records
        where status = 'pending'
        group by event_id
      ) grouped
    ), '[]'::jsonb)
  );
$$;

-- 5d. Check-in event lookup by pathId (replaces full `events` table scan)
create or replace function flow_get_event_by_path(p jsonb) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object(
    'event',
    (
      select payload
      from rel_events
      where path_id = nullif(p ->> 'pathId', '')
      limit 1
    )
  );
$$;

-- ---------------------------------------------------------------------------
-- 6. Privilege lockdown (service_role only; zero anon/authenticated access)
-- ---------------------------------------------------------------------------

do $$ declare f text; begin
  foreach f in array array[
    'app_sync_relational_table(text, jsonb)',
    'app_sync_relational_queue(text, jsonb)',
    'app_trg_sync_relational_table()',
    'app_trg_sync_relational_queue()',
    'app_sync_relational_all()',
    'flow_resolve_member_by_email(jsonb)',
    'flow_has_application_by_email(jsonb)',
    'flow_list_pending_attendance(jsonb)',
    'flow_get_event_by_path(jsonb)'
  ] loop
    execute format('revoke all on function %s from public', f);
    if exists(select 1 from pg_roles where rolname = 'service_role') then
      execute format('revoke all on function %s from anon, authenticated', f);
      execute format('grant execute on function %s to service_role', f);
    end if;
  end loop;
end $$;

-- The sync triggers are not security definer: they write rel_* as the role
-- that wrote the document (service_role). Grant that explicitly instead of
-- relying on Supabase default privileges for tables created by migrations.
do $$ declare t text; begin
  if exists(select 1 from pg_roles where rolname = 'service_role') then
    for t in
      select c.relname from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'rel\_%'
      order by c.relname
    loop
      execute format('grant select, insert, update, delete on table %I to service_role', t);
    end loop;
  end if;
end $$;
