import assert from 'node:assert/strict';
import test from 'node:test';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';
import {mkdtemp,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createClient} from '@supabase/supabase-js';
import {createServerClient} from '@supabase/ssr';
const exec=promisify(execFile),config=JSON.parse((await exec('./node_modules/.bin/supabase',['status','-o','json'])).stdout);
assert.equal(new URL(config.API_URL).hostname,'127.0.0.1');
const opts={auth:{persistSession:false,autoRefreshToken:false}},root=createClient(config.API_URL,config.SERVICE_ROLE_KEY,opts),anon=createClient(config.API_URL,config.ANON_KEY,opts);
const ok=r=>{assert.ifError(r.error);return r.data;},q=v=>`'${String(v).replaceAll("'","''")}'`;
const sql=async s=>(await exec('docker',['exec','supabase_db_gap','psql','-X','-U','postgres','-d','postgres','-At','-v','ON_ERROR_STOP=1','-c',s])).stdout.trim();
const cohort=randomUUID(),foreignCohort=randomUUID(),week=randomUUID(),assignment=randomUUID(),users=[];
const app=process.env.GAP_TEST_APP_URL;if(app)assert.ok(['localhost','127.0.0.1'].includes(new URL(app).hostname));
async function fixture(role='member',settings={}){
 const email=`gap-team-feedback-${randomUUID()}@${settings.domain??'ucdavis.edu'}`,person=randomUUID(),enrollment=randomUUID();
 const id=ok(await root.auth.admin.createUser({email,email_confirm:true})).user.id;users.push({id,person});
 await sql(`insert into auth.identities(provider_id,user_id,identity_data,provider,created_at,updated_at) values(${q(id)},${q(id)},jsonb_build_object('sub',${q(id)},'email',${q(email)},'email_verified',true),'google',now(),now());insert into public.people(id,email,full_name) values(${q(person)},${q(email)},${q(settings.name??'Team Fixture')});insert into public.approved_members(person_id,email,full_name,role,active) values(${q(person)},${q(email)},${q(settings.name??'Team Fixture')},${q(role)},${settings.active!==false});`);
 if(role!=='viewer')await sql(`insert into public.cohort_enrollments(id,person_id,cohort_id,is_test) values(${q(enrollment)},${q(person)},${q(cohort)},${!!settings.test})`);
 const client=createClient(config.API_URL,config.ANON_KEY,opts),link=ok(await root.auth.admin.generateLink({type:'magiclink',email}));ok(await client.auth.verifyOtp({token_hash:link.properties.hashed_token,type:'magiclink'}));
 if(settings.active!==false&&(!settings.domain||settings.domain==='ucdavis.edu'))ok(await client.rpc('sync_profile'));
 return{id,person,enrollment,email,client};
}
async function cookies(user){
 const jar=new Map(),ssr=createServerClient(config.API_URL,config.ANON_KEY,{cookies:{getAll:()=>[...jar].map(([name,value])=>({name,value})),setAll:values=>values.forEach(c=>jar.set(c.name,c.value))}});
 ok(await ssr.auth.setSession(ok(await user.client.auth.getSession()).session));return [...jar].map(([name,value])=>({name,value,url:app}));
}
const body='## What worked well\n\n- A clear recommendation with evidence behind it.\n- Confident delivery and readable slides.\n\n## Areas to strengthen\n\n- Explain the assumptions behind the cost estimate.\n\n## Suggestions and next steps\n\n- Make the implementation timeline more specific.';
const read=async(u,preview=false,w=week)=>ok(await u.client.rpc('read_week_team_feedback',{p_week:w,p_preview:preview}));
const save=(u,team,text,version,request=randomUUID(),w=week)=>u.client.rpc('save_week_team_feedback',{p_week:w,p_team:team,p_body:text,p_version:version,p_request:request});
const teamOp=(u,action,data)=>u.client.rpc('manage_team',{p_action:action,p_data:data});
test('private reference-only week team feedback',async t=>{
 try {
  await sql(`insert into public.program_cohorts(id,quarter,year,starts_on,ends_on,state) values(${q(cohort)},'fall',2981,'2981-09-01','2981-12-01','active'),(${q(foreignCohort)},'fall',2982,'2982-09-01','2982-12-01','active');insert into public.program_weeks(id,cohort_id,week_number,title,description,published) values(${q(week)},${q(cohort)},6,'Final Presentations & Reflection','Revisit the judges’ notes and complete your forms.',false);insert into public.assignments(id,week_id,title,instructions,due_at,sort_order,submission_mode) values(${q(assignment)},${q(week)},'Feedback form','Upload a completion screenshot.',now()+interval '1 day',1,'individual')`);
  const lead=await fixture('admin'),a=await fixture(),mate=await fixture(),b=await fixture(),tester=await fixture('member',{test:true}),unassigned=await fixture(),viewer=await fixture('viewer'),inactive=await fixture('member',{active:false}),wrong=await fixture('member',{domain:'example.com'});
  const teams=[];
  for(const [name,isTest,cohortId,enrollmentIds] of [['Team 1',false,cohort,[a.enrollment,mate.enrollment]],['Team 2',false,cohort,[b.enrollment]],['Test team',true,cohort,[tester.enrollment]],['Foreign team',false,foreignCohort,[]]]){
   const id=ok(await teamOp(lead,'create',{cohortId,name,isTest}));const row=ok(await root.from('cohort_teams').select('*').eq('id',id).single());if(enrollmentIds.length)ok(await teamOp(lead,'members',{id,version:row.version,enrollmentIds}));teams.push(id);
  }
  const [one,two,testTeam,foreignTeam]=teams;
  const fingerprint=()=>sql(`select jsonb_build_array((select jsonb_agg(a order by id) from public.assignments a where week_id=${q(week)}),(select count(*) from public.submissions where assignment_id=${q(assignment)}),(select count(*) from public.assignment_completions where assignment_id=${q(assignment)}))::text`);
  const original=await fingerprint();
  await t.test('admin setup is private, validates input, serializes conflicts and retries exactly',async()=>{
   assert.ok((await anon.rpc('read_week_team_feedback',{p_week:week})).error);
   for(const u of [a,viewer,inactive,wrong]){assert.ok((await save(u,one,'Denied',0)).error);assert.ok((await u.client.rpc('read_week_team_feedback',{p_week:week,p_preview:true})).error);}
   assert.ok((await save(lead,foreignTeam,body,0)).error);assert.ok((await save(lead,one,'x'.repeat(50001),0)).error);assert.ok((await save(lead,one,null,0)).error);
   const request=randomUUID(),first=ok(await save(lead,one,body,0,request));assert.equal(first.version,1);assert.deepEqual(ok(await save(lead,one,body,0,request)),first);assert.ok((await save(lead,one,'Changed retry',0,request)).error);
   const raced=await Promise.all([save(lead,one,body+'\nFirst edit',1),save(lead,one,body+'\nSecond edit',1)]);assert.equal(raced.filter(r=>!r.error).length,1);assert.equal(raced.find(r=>r.error).error.code,'PT409');
   let row=(await read(lead,true)).find(t=>t.teamId===one);ok(await save(lead,one,body,row.version));ok(await save(lead,two,'PRIVATE TEAM TWO FEEDBACK',0));ok(await save(lead,testTeam,'PRIVATE TEST FEEDBACK',0));
   assert.equal(await sql(`select c.relrowsecurity and not has_table_privilege('authenticated',c.oid,'SELECT') and not has_table_privilege('service_role',c.oid,'SELECT') from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and c.relname='week_team_feedback'`),'t');
   assert.equal(await fingerprint(),original);
  });
  await t.test('only a currently enrolled team in a published active cohort sees its own notes',async()=>{
   assert.ok((await a.client.rpc('read_week_team_feedback',{p_week:week})).error);
   ok(await root.from('program_weeks').update({published:true}).eq('id',week));
   for(const u of [a,mate]){const rows=await read(u);assert.equal(rows.length,1);assert.equal(rows[0].teamId,one);assert.equal(rows[0].body,body);assert.ok(!JSON.stringify(rows).includes('PRIVATE TEAM TWO'));}
   assert.equal((await read(b))[0].body,'PRIVATE TEAM TWO FEEDBACK');assert.equal((await read(tester))[0].body,'PRIVATE TEST FEEDBACK');assert.deepEqual(await read(unassigned),[]);
   for(const u of [viewer,inactive,wrong])assert.ok((await u.client.rpc('read_week_team_feedback',{p_week:week})).error);
   await sql(`update public.approved_members set active=false where person_id=${q(a.person)}`);assert.ok((await a.client.rpc('read_week_team_feedback',{p_week:week})).error);await sql(`update public.approved_members set active=true where person_id=${q(a.person)};update public.cohort_enrollments set participation_status='withdrew' where id=${q(b.enrollment)}`);assert.ok((await b.client.rpc('read_week_team_feedback',{p_week:week})).error);await sql(`update public.cohort_enrollments set participation_status='enrolled' where id=${q(b.enrollment)}`);
   ok(await root.from('program_cohorts').update({state:'archived'}).eq('id',cohort));assert.ok((await a.client.rpc('read_week_team_feedback',{p_week:week})).error);ok(await root.from('program_cohorts').update({state:'active'}).eq('id',cohort));
   await sql(`update public.approved_members set role='member' where person_id=${q(lead.person)}`);assert.ok((await save(lead,one,'Denied',3)).error);assert.ok((await lead.client.rpc('read_week_team_feedback',{p_week:week,p_preview:true})).error);assert.deepEqual(await read(lead),[]);await sql(`update public.approved_members set role='admin' where person_id=${q(lead.person)}`);
  });
  await t.test('explicit clear and future membership changes never alter submissions or completion',async()=>{
   let row=(await read(lead,true)).find(t=>t.teamId===one);ok(await save(lead,one,'',row.version));assert.equal((await read(a))[0].body,'');row=(await read(lead,true)).find(t=>t.teamId===one);ok(await save(lead,one,body,row.version));
   const team=ok(await root.from('cohort_teams').select('*').eq('id',one).single());assert.equal(team.locked,false);
   ok(await teamOp(lead,'members',{id:one,version:team.version,enrollmentIds:[a.enrollment]}));assert.deepEqual(await read(mate),[]);
   const updated=ok(await root.from('cohort_teams').select('*').eq('id',one).single());ok(await teamOp(lead,'members',{id:one,version:updated.version,enrollmentIds:[a.enrollment,mate.enrollment]}));
   assert.equal(await fingerprint(),original);
  });
  await t.test('desktop/phone editor, retained drafts, failed save, conflict, private member card and zero-write preview',{skip:!app},async()=>{
   const {chromium}=await import('playwright-core');const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});const screens=await mkdtemp(join(tmpdir(),'gap-team-feedback-'));
   try{for(const width of [1280,390]){
    const ctx=await browser.newContext({viewport:{width,height:900}});await ctx.addCookies(await cookies(lead));const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(`${app}/admin/weeks/${week}?cohort=${cohort}`);await page.getByRole('button',{name:'Team feedback',exact:true}).click();const editor=page.getByRole('region',{name:'Team feedback',exact:true});await page.getByRole('combobox',{name:'Feedback team',exact:true}).selectOption(one);
    const notes=body+'\nBrowser draft '+width;await editor.getByLabel('Judges’ notes',{exact:true}).fill(notes);
    await page.getByRole('combobox',{name:'Feedback team',exact:true}).selectOption(two);await page.getByRole('combobox',{name:'Feedback team',exact:true}).selectOption(one);assert.equal(await editor.getByLabel('Judges’ notes',{exact:true}).inputValue(),notes);
    await page.getByRole('button',{name:'Overview',exact:true}).click();await page.getByRole('button',{name:'Team feedback',exact:true}).click();assert.equal(await editor.getByLabel('Judges’ notes',{exact:true}).inputValue(),notes);
    let fail=true;await page.route('**/admin/weeks/'+week+'?**',route=>{if(fail&&route.request().method()==='POST'){fail=false;return route.abort();}return route.continue();});
    await editor.getByRole('button',{name:'Save team feedback',exact:true}).click();await editor.getByRole('status').filter({hasText:/Could not confirm the save|Save could not be confirmed/}).waitFor();assert.equal(await editor.getByLabel('Judges’ notes',{exact:true}).inputValue(),notes);
    await editor.getByRole('button',{name:'Save team feedback',exact:true}).click();await editor.getByRole('status').filter({hasText:'Team feedback saved.'}).waitFor();
    const row=(await read(lead,true)).find(t=>t.teamId===one);ok(await save(lead,one,body+'\nAnother admin edit',row.version));await editor.getByLabel('Judges’ notes',{exact:true}).fill(notes+'\nRetain on conflict');await editor.getByRole('button',{name:'Save team feedback',exact:true}).click();await editor.getByRole('status').filter({hasText:'This team feedback changed. Copy your notes before reloading'}).waitFor();assert.equal(await editor.getByLabel('Judges’ notes',{exact:true}).inputValue(),notes+'\nRetain on conflict');
    page.once('dialog',d=>d.accept());await page.reload();await page.getByRole('button',{name:'Team feedback',exact:true}).click();await page.getByRole('combobox',{name:'Feedback team',exact:true}).selectOption(one);await editor.getByLabel('Judges’ notes',{exact:true}).fill(body);await editor.getByRole('button',{name:'Save team feedback',exact:true}).click();await editor.getByRole('status').filter({hasText:'Team feedback saved.'}).waitFor();await editor.getByRole('button',{name:'Save team feedback',exact:true}).waitFor();await editor.getByLabel('Judges’ notes',{exact:true}).evaluate(el=>{el.scrollTop=0;});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:join(screens,`editor-${width}.png`),fullPage:true});
    // Clear uses an accessible in-app confirmation with Escape and focus restoration.
    await editor.getByLabel('Judges’ notes',{exact:true}).fill('');await editor.getByRole('button',{name:'Save team feedback',exact:true}).click();await page.getByRole('alertdialog').waitFor();await page.keyboard.press('Escape');assert.equal(await page.getByRole('alertdialog').isVisible(),false);await editor.getByRole('button',{name:'Save team feedback',exact:true}).click();await page.getByRole('button',{name:'Clear feedback',exact:true}).click();await editor.getByRole('status').filter({hasText:'Team feedback cleared.'}).waitFor();await editor.getByLabel('Judges’ notes',{exact:true}).fill(body);await editor.getByRole('button',{name:'Save team feedback',exact:true}).click();await editor.getByRole('status').filter({hasText:'Team feedback saved.'}).waitFor();
    const member=await browser.newContext({viewport:{width,height:900}});await member.addCookies(await cookies(mate));const mp=await member.newPage();await mp.goto(`${app}/week/6`);const card=mp.getByRole('region',{name:'Judges’ feedback',exact:true});await card.locator('summary').click();await card.getByRole('heading',{name:'What worked well',exact:true}).waitFor();assert.equal(await card.getByRole('button').count(),0);assert.ok(!(await mp.content()).includes('PRIVATE TEAM TWO FEEDBACK')&&!(await mp.content()).includes('PRIVATE TEST FEEDBACK'));assert.ok(await mp.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await mp.screenshot({path:join(screens,`member-${width}.png`),fullPage:true});await member.close();
    const before=JSON.stringify(await read(lead,true));await page.goto(`${app}/admin/preview/week/6?cohort=${cohort}`);const preview=page.getByRole('region',{name:'Judges’ feedback',exact:true});await preview.locator('summary').click();await page.getByRole('combobox',{name:'Feedback sample team',exact:true}).selectOption(two);await page.getByText('PRIVATE TEAM TWO FEEDBACK',{exact:true}).waitFor();assert.equal(JSON.stringify(await read(lead,true)),before);
    assert.deepEqual(errors,[]);await ctx.close();
   }console.log('Team feedback screenshots: '+screens);
   const viewerCtx=await browser.newContext();await viewerCtx.addCookies(await cookies(viewer));const vp=await viewerCtx.newPage();await vp.goto(`${app}/explore/week/6?cohort=${cohort}`);assert.ok(!(await vp.content()).includes('PRIVATE TEAM TWO FEEDBACK'));await viewerCtx.close();
   }finally{await browser.close();}
  });
  await t.test('forged server actions cannot read admin feedback or change notes',{skip:!app},async()=>{
   const manifest=JSON.parse(await readFile('.next/server/server-reference-manifest.json','utf8'));const action=name=>{const id=Object.entries(manifest.node).find(([,v])=>v.exportedName===name)?.[0];assert.ok(id);return id;};const before=JSON.stringify(await read(lead,true));
   for(const u of [null,a,viewer,inactive,wrong])for(const [name,args] of [['loadAdminTeamFeedback',[week]],['saveWeekTeamFeedback',[week,two,'Forged feedback',0,randomUUID()]]]){
    const jar=u?await cookies(u):[];const response=await fetch(`${app}/admin/weeks/${week}?cohort=${cohort}`,{method:'POST',redirect:'manual',headers:{'next-action':action(name),'content-type':'text/plain;charset=UTF-8',origin:app,cookie:jar.map(c=>c.name+'='+c.value).join('; ')},body:JSON.stringify(args)});const text=await response.text();assert.ok(response.status>=300||/login|access-denied/.test(text));assert.ok(!text.includes('PRIVATE TEAM TWO FEEDBACK'));
   }assert.equal(JSON.stringify(await read(lead,true)),before);assert.equal(await fingerprint(),original);
  });
 }finally{
  await sql(`delete from public.assignments where week_id=${q(week)};delete from public.program_weeks where id=${q(week)};delete from public.team_memberships where team_id in(select id from public.cohort_teams where cohort_id in(${q(cohort)},${q(foreignCohort)}));delete from public.cohort_teams where cohort_id in(${q(cohort)},${q(foreignCohort)});delete from public.cohort_enrollments where cohort_id=${q(cohort)};delete from public.program_cohorts where id in(${q(cohort)},${q(foreignCohort)})`);
  for(const u of users){await sql(`delete from public.profiles where id=${q(u.id)};delete from public.approved_members where person_id=${q(u.person)};delete from public.people where id=${q(u.person)}`);ok(await root.auth.admin.deleteUser(u.id));}
 }
});
