'use client';
import {useState,useTransition} from 'react';
import {Button} from '@/components/ui/button';
import {syncAssignmentsToMonday} from '@/lib/monday/assignment-actions';
import type {AssignmentSyncResult} from '@/lib/monday/assignment-types';
export function MondayAssignmentSync({cohortId,weekId}:{cohortId:string;weekId:string|null}){
 const [pending,start]=useTransition(),[result,setResult]=useState<AssignmentSyncResult>();
 function sync(){start(async()=>{try{setResult(await syncAssignmentsToMonday(cohortId,weekId));}catch{setResult({updated:0,unchanged:0,issues:[],error:'Could not confirm the sync. Retry; previous updates are safe.'});}});}
 return <div className="mb-5"><div className="flex flex-wrap items-center justify-end gap-3"><Button variant="secondary" disabled={pending} onClick={sync}>{pending?'Syncing…':'Sync assignment status to Monday'}</Button></div>{result?<div role="status" className="mt-3 text-sm">{result.error?<p className="text-danger-text">{result.error}</p>:<p>{result.updated} updated · {result.unchanged} already current{result.issues.length?` · ${result.issues.length} need attention`:''}</p>}{result.issues.length?<details className="mt-2"><summary className="min-h-11 cursor-pointer font-semibold">Sync issues</summary><ul className="space-y-2">{result.issues.map((issue,i)=><li key={i}><span className="font-semibold">{issue.name}:</span> {issue.reason}</li>)}</ul></details>:null}</div>:null}</div>;
}
