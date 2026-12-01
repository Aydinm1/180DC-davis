begin;
-- Application version conflicts must not impersonate PostgreSQL serialization failures.
-- PostgREST 14 retries SQLSTATE 40001 indefinitely and can exhaust its connection pool.
-- Preserve signatures, owners, grants, search paths, validation and all participant data.
do $$
declare fn record; definition text; changed integer:=0;
begin
 for fn in
  select p.oid,n.nspname,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname in ('public','private') and p.prokind='f'
   and position(quote_literal('40001') in p.prosrc)>0
 loop
  if fn.proname not in (
   'admin_mutate_before_teams','manage_team_impl','save_week_before_teams','attendance',
   'configure_slide_swap','finalize_slide_swap','mutate_case_exercise','mutate_guided_project',
   'mutate_investigation','mutate_schedule','prepare_slide_swap','save_assignment_team_brief',
   'save_grading_reference','save_schedule_grading_example','save_slide_swap_link',
   'set_assignment_completion','submit_response'
  ) then raise exception 'Unexpected retryable conflict in %.%',fn.nspname,fn.proname;end if;
  definition=pg_get_functiondef(fn.oid);
  execute replace(definition,quote_literal('40001'),quote_literal('PT409'));
  changed=changed+1;
 end loop;
 if changed<>17 then raise exception 'Expected 17 conflict functions, found %',changed;end if;
end $$;
notify pgrst, 'reload schema';
commit;
