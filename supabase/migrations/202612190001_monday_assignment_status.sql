begin;
-- A server-only projection: no student work, feedback, files or browser-supplied status.
create function public.monday_assignment_snapshot(p_actor uuid,p_cohort uuid,p_account text,p_board text,p_week uuid default null,p_enrollment uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare participants jsonb; weeks jsonb;
begin
 if not exists(select 1 from auth.users u join public.approved_members a on a.email=lower(u.email)
 join public.people p on p.id=a.person_id and p.email=a.email
 where u.id=p_actor and u.email_confirmed_at is not null and a.active and a.role='admin'
 and a.email ~ '^[^[:space:]@]+@ucdavis[.]edu$'
 and exists(select 1 from auth.identities i where i.user_id=u.id and i.provider='google')) then
  raise exception using errcode='42501',message='Active admin required'; end if;
 if not exists(select 1 from public.program_cohorts where id=p_cohort) or nullif(btrim(p_account),'') is null or nullif(btrim(p_board),'') is null
 or p_week is not null and not exists(select 1 from public.program_weeks where id=p_week and cohort_id=p_cohort and published) then
  raise exception using errcode='22023',message='Choose a valid cohort and published week'; end if;
 select coalesce(jsonb_agg(w.week_number order by w.week_number),'[]'::jsonb) into weeks
 from public.program_weeks w where w.cohort_id=p_cohort and w.published and (p_week is null or w.id=p_week)
 and exists(select 1 from public.assignments a where a.week_id=w.id);
 select coalesce(jsonb_agg(jsonb_build_object('enrollmentId',e.id,'name',p.full_name,'email',p.email,
  'items',(select coalesce(jsonb_agg(l.item_id order by l.item_id),'[]'::jsonb) from private.monday_application_links l
    where l.enrollment_id=e.id and l.account_id=p_account and l.board_id=p_board),
  'weeks',(select coalesce(jsonb_agg(jsonb_build_object('weekNumber',w.week_number,
   'assignments',(select jsonb_agg(jsonb_build_object('dueAt',a.due_at,
    'credited',exists(select 1 from public.assignment_completions c where c.assignment_id=a.id and c.enrollment_id=e.id and c.revoked_at is null),
    'fulfilledAt',(select min(done_at) from (
      select s.submitted_at as done_at from public.submissions s where s.assignment_id=a.id and (
       (a.submission_mode='individual' and a.workflow<>'slide_swap' and s.enrollment_id=e.id)
       or (a.submission_mode='team' and exists(select 1 from public.team_memberships m join public.cohort_teams t on t.id=m.team_id
         where m.enrollment_id=e.id and t.id=s.team_id and t.cohort_id=p_cohort and not t.is_test))
       or (a.workflow='slide_swap' and exists(select 1 from private.swap_attempts snap join public.slide_swap_groups g on g.id=snap.group_id
         where snap.submission_id=s.id and e.id=any(snap.enrollment_ids) and g.id=s.swap_group_id and g.assignment_id=a.id and not g.is_test)))
      union all select r.completed_at from private.case_runs r where a.workflow='cases' and r.assignment_id=a.id and r.enrollment_id=e.id and r.completed_at is not null
     ) done)) order by a.sort_order,a.id) from public.assignments a where a.week_id=w.id)) order by w.week_number),'[]'::jsonb)
   from public.program_weeks w where w.cohort_id=p_cohort and w.published and (p_week is null or w.id=p_week)
   and exists(select 1 from public.assignments a where a.week_id=w.id))) order by e.id),'[]'::jsonb) into participants
 from public.cohort_enrollments e join public.people p on p.id=e.person_id
 where e.cohort_id=p_cohort and not e.is_test and e.participation_status in ('enrolled','completed')
 and not exists(select 1 from public.approved_members a where a.person_id=p.id and a.role='viewer')
 and (p_enrollment is null or e.id=p_enrollment);
 return jsonb_build_object('now',statement_timestamp(),'weekNumbers',weeks,'participants',participants);
end $$;
revoke all on function public.monday_assignment_snapshot(uuid,uuid,text,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.monday_assignment_snapshot(uuid,uuid,text,text,uuid,uuid) to service_role;
commit;
