import test from 'node:test';
import assert from 'node:assert/strict';
import {weeklyAssignmentStatus,assignmentStatuses} from '../src/lib/monday/assignment-types.ts';
import {syncMondayAssignments} from '../src/lib/monday/assignment-sync.ts';
const due='2026-12-04T23:59:00Z',before='2026-12-03T00:00:00Z',after='2026-12-06T00:00:00Z';
const assignment=(fulfilledAt=null,credited=false,dueAt=due)=>({dueAt,fulfilledAt,credited});
const week=(assignments,weekNumber=1)=>({weekNumber,assignments});
test('weekly submission credit combines per-assignment deadlines into the five requested labels',()=>{
 for(const [input,now,expected] of [[[],after,null],[[assignment()],before,'Not Submitted'],[[assignment(before),assignment()],before,'Partial'],[[assignment()],after,'Overdue'],[[assignment(before),assignment()],after,'Overdue'],[[assignment(before),assignment(before)],after,'On Time'],[[assignment(after)],after,'Late'],[[assignment(due)],due,'On Time'],[[assignment(null,true)],after,'On Time'],[[assignment(null,true),assignment()],before,'Partial']])assert.equal(weeklyAssignmentStatus(week(input),now),expected);
 assert.equal(weeklyAssignmentStatus(week([assignment('2026-12-04T00:00:00Z',false,'2026-12-03T00:00:00Z'),assignment(before)]),after),'Late');
 assert.throws(()=>weeklyAssignmentStatus(week([assignment()]),'invalid'));
 assert.throws(()=>weeklyAssignmentStatus(week([assignment('invalid')]),after));
});
const config={token:'fixture',account:'1',board:'2',email:'email',checkbox:'enroll',cohort:'cohort',status:'status'};
const labels=Object.fromEntries(assignmentStatuses.map((label,i)=>[i,label]));
const meta={account:{id:'1'},boards:[{id:'2',columns:[{id:'email',title:'Email',type:'text'},...[1,2].map(n=>({id:'s'+n,title:`Week ${n} Assignment Status`,type:'status',settings_str:JSON.stringify({labels})})),{id:'attendance',title:'Week 1',type:'checkbox'}]}]};
const participant=(id='1',weeks=[week([assignment(before)])],items=[id])=>({enrollmentId:id,name:'Fixture '+id,email:id+'@ucdavis.edu',items,weeks});
const snapshot=(participants=[participant()])=>async enrollmentId=>({now:after,weekNumbers:participants[0]?.weeks.map(w=>w.weekNumber)??[1],participants:enrollmentId?participants.filter(p=>p.enrollmentId===enrollmentId):participants});
function fake({metadata=meta,wrongBoard=false,wrongEmail=false,failItems=new Set()}={}){
 const calls=[],stored=new Map();
 const fetcher=async(url,options)=>{
  assert.equal(url,'https://api.monday.com/v2');assert.equal(options.cache,'no-store');const body=JSON.parse(options.body);calls.push(body);
  if(body.query.includes('account{'))return Response.json({data:metadata});
  if(body.query.startsWith('query')){const id=body.variables.items[0];return Response.json({data:{items:[{id,board:{id:wrongBoard?'foreign':'2'},column_values:[{id:'email',text:wrongEmail?'changed@ucdavis.edu':id+'@ucdavis.edu'},...['s1','s2'].map(c=>({id:c,value:JSON.stringify(stored.get(id)?.[c]??null)}))]}]}});}
  const {board,item,values}=body.variables;assert.equal(board,'2');const parsed=JSON.parse(values);assert.ok(Object.keys(parsed).every(c=>['s1','s2'].includes(c)));assert.ok(Object.values(parsed).every(v=>Number.isInteger(v.index)&&v.index>=0&&v.index<=4));
  if(failItems.has(item))return Response.json({errors:[{message:'private provider error'}]});
  stored.set(item,{...stored.get(item),...parsed});return Response.json({data:{change_multiple_column_values:{id:item}}});
 };return {fetcher,calls,stored};
}
test('sync writes only changed weekly statuses and skips already-current values on retry',async()=>{
 const f=fake(),source=snapshot([participant('1',[week([assignment(before)]),week([assignment(after)],2)])]);
 assert.deepEqual(await syncMondayAssignments(config,source,f.fetcher),{updated:1,unchanged:0,issues:[]});
 assert.deepEqual(f.stored.get('1'),{s1:{index:2},s2:{index:3}});
 assert.deepEqual(await syncMondayAssignments(config,source,f.fetcher),{updated:0,unchanged:1,issues:[]});
 assert.equal(f.calls.filter(c=>c.query.startsWith('mutation')).length,1);
});
test('missing or duplicate labels/columns, wrong account and wrong types prevent all writes',async()=>{
 const invalid=[{...meta,account:{id:'other'}},{account:meta.account,boards:[{id:'2',columns:[...meta.boards[0].columns,meta.boards[0].columns[1]]}]},{account:meta.account,boards:[{id:'2',columns:meta.boards[0].columns.map(c=>c.id==='s1'?{...c,type:'text'}:c)}]},{account:meta.account,boards:[{id:'2',columns:meta.boards[0].columns.map(c=>c.id==='s1'?{...c,settings_str:JSON.stringify({labels:{0:'Late'}})}:c)}]}];
 for(const metadata of invalid){const f=fake({metadata});await assert.rejects(syncMondayAssignments(config,snapshot(),f.fetcher),/Monday/);assert.equal(f.calls.length,1);}
});
test('unmapped, ambiguous, shared, moved or changed-email items never write',async()=>{
 for(const [participants,options] of [[[participant('1',undefined,[])],{}],[[participant('1',undefined,['1','2'])],{}],[[participant('1'),participant('2',undefined,['1'])],{}],[[participant()],{wrongBoard:true}],[[participant()],{wrongEmail:true}]]){
  const f=fake(options),result=await syncMondayAssignments(config,snapshot(participants),f.fetcher);assert.equal(result.updated,0);assert.equal(result.issues.length,participants.length);assert.ok(!f.calls.some(c=>c.query.startsWith('mutation')));
 }
});
test('revocation, test conversion, deadline/status changes or unpublishing before writes stops export',async()=>{
 for(const change of ['gone','status','scope','access']){
  let reads=0;const source=async()=>{reads++;if(reads===3){if(change==='access')throw new Error('Assignment access changed');return {now:after,weekNumbers:[1],participants:change==='gone'?[]:[participant('1',change==='scope'?[]:[week([assignment(after)])])]};}return {now:after,weekNumbers:[1],participants:[participant()]};};
  const f=fake(),result=await syncMondayAssignments(config,source,f.fetcher);assert.equal(result.updated,0);assert.equal(result.issues.length,1);assert.ok(!f.calls.some(c=>c.query.startsWith('mutation')));
 }
});
test('partial failures keep successes, sanitize provider errors and allow replay after lost receipts',async()=>{
 const f=fake({failItems:new Set(['2'])}),source=snapshot([participant('1'),participant('2')]);const r=await syncMondayAssignments(config,source,f.fetcher);assert.equal(r.updated,1);assert.equal(r.issues.length,1);assert.ok(!JSON.stringify(r).includes('private provider'));
 const lost=fake();let first=true;const transport=async(url,options)=>{if(first&&JSON.parse(options.body).query.startsWith('mutation')){first=false;await lost.fetcher(url,options);throw new Error('lost receipt');}return lost.fetcher(url,options);};assert.equal((await syncMondayAssignments(config,snapshot(),transport)).updated,1);
 let attempts=0;await assert.rejects(syncMondayAssignments(config,snapshot(),async()=>{attempts++;return Response.json({errors:[{message:'private'}]},{status:429,headers:{'retry-after':'30'}});}),/rate-limited/);assert.equal(attempts,1);
});
