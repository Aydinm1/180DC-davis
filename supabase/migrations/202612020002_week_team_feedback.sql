begin;
-- Reference-only notes: deliberately independent of assignments and submissions.
create table private.week_team_feedback (
 week_id uuid not null references public.program_weeks(id) on delete cascade,
 team_id uuid not null references public.cohort_teams(id) on delete cascade,
 body text not null check(length(body)<=50000),
 version bigint not null default 1,
 updated_at timestamptz not null default clock_timestamp(),
 updated_by uuid not null references public.people(id),
 request_id uuid not null,
 primary key(week_id,team_id)
);
alter table private.week_team_feedback enable row level security;
revoke all on private.week_team_feedback from public,anon,authenticated,service_role;

create function public.read_week_team_feedback(p_week uuid,p_preview boolean default false) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare w public.program_weeks; admin_preview boolean;
begin
 select * into w from public.program_weeks where id=p_week;
 admin_preview=coalesce(p_preview,false) and private.is_admin();
 if w.id is null or (coalesce(p_preview,false) and not private.is_admin())
  or (not admin_preview and (private.is_viewer() or not w.published or not private.can_learn(w.cohort_id)))
 then raise exception using errcode='42501',message='Team feedback unavailable'; end if;
 return (select coalesce(jsonb_agg(jsonb_build_object(
  'teamId',t.id,'teamName',t.name,'isTest',t.is_test,'body',coalesce(f.body,''),
  'version',coalesce(f.version,0),'updatedAt',f.updated_at)
  order by t.is_test,t.name,t.id),'[]'::jsonb)
 from public.cohort_teams t left join private.week_team_feedback f on f.week_id=w.id and f.team_id=t.id
 where t.cohort_id=w.cohort_id and (admin_preview or exists(
  select 1 from public.team_memberships m join public.cohort_enrollments e on e.id=m.enrollment_id
  where m.team_id=t.id and e.cohort_id=w.cohort_id and e.person_id=private.my_person_id()
   and e.participation_status='enrolled' and e.is_test=t.is_test)));
end $$;

create function public.save_week_team_feedback(p_week uuid,p_team uuid,p_body text,p_version bigint,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare w public.program_weeks; t public.cohort_teams; f private.week_team_feedback;
begin
 if not private.is_admin() then raise exception using errcode='42501',message='Admin required'; end if;
 perform private.submission_gate();
 select * into w from public.program_weeks where id=p_week for update;
 select * into t from public.cohort_teams where id=p_team for update;
 if w.id is null or t.id is null or t.cohort_id<>w.cohort_id then
  raise exception using errcode='22023',message='Choose a team from this week’s cohort'; end if;
 if p_body is null or length(p_body)>50000 or p_version is null or p_version<0 or p_request is null then
  raise exception using errcode='22023',message='Use up to 50,000 characters and reload before saving'; end if;
 select * into f from private.week_team_feedback where week_id=w.id and team_id=t.id for update;
 if f.request_id=p_request then
  if f.body<>p_body or f.updated_by<>private.my_person_id() or f.version<>p_version+1 then
   raise exception using errcode='22023',message='Retry request changed'; end if;
 elsif p_version<>coalesce(f.version,0) then
  raise exception using errcode='PT409',message='This team feedback changed. Copy your notes before reloading';
 else
  insert into private.week_team_feedback(week_id,team_id,body,updated_by,request_id)
  values(w.id,t.id,p_body,private.my_person_id(),p_request)
  on conflict(week_id,team_id) do update set body=excluded.body,version=week_team_feedback.version+1,
   updated_at=clock_timestamp(),updated_by=excluded.updated_by,request_id=excluded.request_id;
 end if;
 return (select value from jsonb_array_elements(public.read_week_team_feedback(w.id,true))
  where value->>'teamId'=t.id::text);
end $$;
revoke all on function public.read_week_team_feedback(uuid,boolean),public.save_week_team_feedback(uuid,uuid,text,bigint,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_week_team_feedback(uuid,boolean),public.save_week_team_feedback(uuid,uuid,text,bigint,uuid) to authenticated;
commit;
