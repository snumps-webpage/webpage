-- Study authority is resolved under the same locks as every mutation.
create or replace function app_require_study_organizer(p jsonb, s jsonb) returns jsonb
language plpgsql set search_path=public as $$
declare m jsonb;
begin
  m := app_require_actor(p->'actor','participate',p->>'term');
  if not (coalesce(s->'organizerIds','[]'::jsonb) ? (m->>'id')) and
     not (coalesce(s->'organizerIds','[]'::jsonb) ? coalesce(m->>'legacyMemberId','')) then
    raise exception 'FORBIDDEN';
  end if;
  return m;
end $$;

create or replace function app_require_organizer_candidate(candidate_id text) returns void
language plpgsql set search_path=public as $$
declare m jsonb;
begin
  m := app_find(app_rows('members'),candidate_id);
  if m is null or m->>'status'='withdrawn' then raise exception 'VALIDATION_FAILED'; end if;
end $$;

create or replace function app_study_handover(s jsonb, target_id text, by_admin boolean, at_text text) returns jsonb
language sql set search_path=public as $$
  select s || jsonb_build_object('organizerIds',jsonb_build_array(target_id),'pendingTransfer',null,
    'participantIds',case when s->'participantIds' ? target_id then s->'participantIds'
      else (s->'participantIds') || jsonb_build_array(target_id) end,
    'transferHistory',(s->'transferHistory') || jsonb_build_array(jsonb_build_object(
      'from',coalesce(s->'organizerIds'->>0,''),'to',target_id,'at',at_text,'byAdmin',by_admin)))
$$;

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
    perform app_require_study_organizer(p,s);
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
  perform app_put('studies',app_replace(rows,s->>'id',next));
  return jsonb_build_object('touched',jsonb_build_array('studies'));
end $$;


create or replace function flow_create_study_session(p jsonb) returns jsonb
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
  v_study := app_find(app_rows('studies'), v_study_id);
  if v_study is null then raise exception 'NOT_FOUND'; end if;
  perform app_require_study_organizer(p,v_study);
  -- a closed study is immutable (#4/#20, audit LB31-2)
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
  v_study := app_find(app_rows('studies'), p ->> 'studyId');
  if v_study is null then raise exception 'NOT_FOUND'; end if;
  perform app_require_study_organizer(p,v_study);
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
  v_study := app_find(app_rows('studies'), v_study_id);
  if v_study is null then raise exception 'NOT_FOUND'; end if;
  perform app_require_actor(p->'actor','admin');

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
      -- The same sheet merge as the organizer: retain walk-in attendees.
      select coalesce(jsonb_agg(x), '[]'::jsonb) into v_ids from (
        select distinct x from jsonb_array_elements((v_act -> 'attendeeIds') || (p -> 'selectedIds')) x
        where not (v_study -> 'participantIds' @> jsonb_build_array(x))
          or p -> 'selectedIds' @> jsonb_build_array(x)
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

create or replace function flow_approve_study_request(p jsonb) returns jsonb
language plpgsql set search_path = public as $$
declare
  v_id       text := p ->> 'id';
  v_requests jsonb;
  v_req      jsonb;
  v_requester jsonb;
  v_studies  jsonb;
  v_touched  text[] := array['study-requests'];
begin
  perform app_require(p, array['id', 'studyId']);
  perform app_lock(array['members','private-info','registrations','studies','study-requests']);
  perform app_require_actor(p->'actor','admin');
  v_requests := app_rows('study-requests');
  v_req := app_find(v_requests, v_id);
  if v_req is null then raise exception 'NOT_FOUND'; end if;
  if v_req ->> 'status' <> 'pending' then raise exception 'CONFLICT'; end if;

  -- The same operating-roster rule as assertOrganizerCandidates: a missing
  -- or withdrawing requester cannot become the sole organizer of an open study.
  v_requester := app_find(app_rows('members'), v_req ->> 'requesterId');
  if v_requester is null or v_requester ->> 'status' = 'withdrawn' then
    raise exception 'VALIDATION_FAILED';
  end if;

  v_studies := app_rows('studies');
  if not exists (select 1 from jsonb_array_elements(v_studies) s
                  where s ->> 'sourceRequestId' = v_id) then
    perform app_put('studies', v_studies || jsonb_build_array(jsonb_build_object(
      'id', p ->> 'studyId',
      'title', v_req -> 'title',
      'semester', v_req -> 'semester',
      'textbook', v_req -> 'textbook',
      'description', v_req -> 'description',
      'note', '',
      'organizerIds', jsonb_build_array(v_req -> 'requesterId'),
      'participantIds', jsonb_build_array(v_req -> 'requesterId'),
      'pendingParticipantIds', '[]'::jsonb,
      'pendingTransfer', null,
      'schedule', '[]'::jsonb,
      'transferHistory', '[]'::jsonb,
      'photos', '[]'::jsonb,
      'status', 'recruiting',
      'sourceRequestId', v_id)));
    v_touched := v_touched || array['studies'];
  end if;

  perform app_put('study-requests', app_replace(v_requests, v_id,
    v_req || jsonb_build_object('status', 'approved')));
  return jsonb_build_object('touched', to_jsonb(v_touched), 'request', v_req);
end $$;

create or replace function flow_reject_study_request_authorized(p jsonb) returns jsonb
language plpgsql set search_path=public as $$
declare rows jsonb; r jsonb;
begin
  perform app_lock(array['members','private-info','registrations','study-requests']);
  perform app_require_actor(p->'actor','admin');
  rows:=app_rows('study-requests'); r:=app_find(rows,p->>'id');
  if r is null then raise exception 'NOT_FOUND'; end if;
  if r->>'status'<>'pending' then raise exception 'CONFLICT'; end if;
  r:=r||jsonb_build_object('status','rejected');
  perform app_put('study-requests',app_replace(rows,r->>'id',r));
  return jsonb_build_object('touched',jsonb_build_array('study-requests'),'request',r);
end $$;

create or replace function flow_admin_study_authorized(p jsonb) returns jsonb
language plpgsql set search_path=public as $$
declare rows jsonb; s jsonb; candidate text;
begin
  perform app_lock(array['legacy-members','members','private-info','registrations','studies']);
  perform app_require_actor(p->'actor','admin');
  rows:=app_rows('studies');
  if p->>'op'='create' then
    s:=p->'study';
    if jsonb_typeof(s->'organizerIds') is distinct from 'array' or jsonb_array_length(s->'organizerIds')=0 then
      raise exception 'VALIDATION_FAILED'; end if;
    for candidate in select jsonb_array_elements_text(s->'organizerIds') loop
      perform app_require_organizer_candidate(candidate);
    end loop;
    if app_find(rows,s->>'id') is not null then raise exception 'CONFLICT'; end if;
    perform app_put('studies',rows||jsonb_build_array(s));
  elsif p->>'op'='update' then
    s:=app_find(rows,p->>'studyId');
    if s is null then raise exception 'NOT_FOUND'; end if;
    if jsonb_typeof(p->'patch') is distinct from 'object' then raise exception 'VALIDATION_FAILED'; end if;
    if exists(select 1 from jsonb_each(p->'patch') q(k,v)
      where k not in ('title','semester','textbook','description','note','status') or jsonb_typeof(v)<>'string') then
      raise exception 'VALIDATION_FAILED'; end if;
    if p->'patch' ? 'status' then
      if p->'patch'->>'status' is null or p->'patch'->>'status' not in ('recruiting','ongoing','finished','cancelled') then
        raise exception 'VALIDATION_FAILED'; end if;
      if p->'patch'->>'status' in ('recruiting','ongoing') then
        if jsonb_typeof(s->'organizerIds') is distinct from 'array' or jsonb_array_length(s->'organizerIds')=0 then
          raise exception 'VALIDATION_FAILED'; end if;
        for candidate in select jsonb_array_elements_text(s->'organizerIds') loop
          -- Existing study organizers may carry their linked legacy ID.
          if not exists(select 1 from jsonb_array_elements(app_rows('members')) m
            where m->>'status'<>'withdrawn' and (m->>'id'=candidate or m->>'legacyMemberId'=candidate)) then
            raise exception 'VALIDATION_FAILED';
          end if;
        end loop;
      elsif s->>'status' not in ('finished','cancelled') then
        s:=s||jsonb_build_object('pendingParticipantIds','[]'::jsonb,'pendingTransfer',null);
      end if;
    end if;
    s:=s||(p->'patch');
    perform app_put('studies',app_replace(rows,s->>'id',s));
  elsif p->>'op'='set-organizer' then
    s:=app_find(rows,p->>'studyId');
    if s is null then raise exception 'NOT_FOUND'; end if;
    candidate:=p->>'memberId';
    if s->>'status' in ('finished','cancelled') then
      if app_find(app_rows('members'),candidate) is null and app_find(app_rows('legacy-members'),candidate) is null then
        raise exception 'VALIDATION_FAILED'; end if;
    else perform app_require_organizer_candidate(candidate);
    end if;
    s:=app_study_handover(s,candidate,true,p->>'at');
    perform app_put('studies',app_replace(rows,s->>'id',s));
  else raise exception 'VALIDATION_FAILED';
  end if;
  return jsonb_build_object('touched',jsonb_build_array('studies'),'study',s);
end $$;

-- No ID-only administrative authority helper remains executable as a grant.
create or replace function app_assert_study_admin(actor_id text) returns void
language plpgsql set search_path=public as $$
begin raise exception 'FORBIDDEN'; end $$;

do $$ declare f text; begin
  foreach f in array array[
    'app_require_study_organizer(jsonb,jsonb)','app_require_organizer_candidate(text)',
    'app_study_handover(jsonb,text,boolean,text)','flow_study_mutation(jsonb)',
    'flow_create_study_session(jsonb)','flow_update_study_session(jsonb)',
    'flow_admin_study_create_session(jsonb)','flow_admin_study_session(jsonb)',
    'flow_approve_study_request(jsonb)','flow_reject_study_request_authorized(jsonb)',
    'flow_admin_study_authorized(jsonb)','app_assert_study_admin(text)'
  ] loop
    execute format('revoke all on function %s from public',f);
    if exists(select 1 from pg_roles where rolname='anon') then execute format('revoke all on function %s from anon',f); end if;
    if exists(select 1 from pg_roles where rolname='authenticated') then execute format('revoke all on function %s from authenticated',f); end if;
    if exists(select 1 from pg_roles where rolname='service_role') then execute format('grant execute on function %s to service_role',f); end if;
  end loop;
end $$;
