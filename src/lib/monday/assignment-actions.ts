'use server';
import { createClient } from '@supabase/supabase-js';
import { requireUser } from '@/lib/supabase/auth';
import { isUuid } from '@/lib/grading/types';
import { mondayConfig } from './reader';
import { syncMondayAssignments } from './assignment-sync';
import type { AssignmentExportSnapshot, AssignmentSyncResult } from './assignment-types';

export async function syncAssignmentsToMonday(cohortId:string, weekId:string|null):Promise<AssignmentSyncResult> {
  const actor=await requireUser(true);
  const empty={updated:0,unchanged:0,issues:[]};
  if (!isUuid(cohortId) || weekId!==null&&!isUuid(weekId)) return {...empty,error:'Choose a valid cohort and week.'};
  try {
    const config=mondayConfig(process.env),url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SECRET_KEY;
    if (!url||!key) return {...empty,error:'Monday sync is not configured on the server.'};
    const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
    return await syncMondayAssignments(config,async enrollmentId=>{
      const {data,error}=await db.rpc('monday_assignment_snapshot',{p_actor:actor.id,p_cohort:cohortId,p_account:config.account,p_board:config.board,p_week:weekId,p_enrollment:enrollmentId??null});
      if (error) throw new Error('Assignment access changed or sync is unavailable. Refresh and retry.');
      return data as unknown as AssignmentExportSnapshot;
    });
  } catch(error) { return {...empty,error:error instanceof Error&&/^(Monday|Assignment)/.test(error.message)?error.message:'Assignment statuses could not sync. Retry; previous updates are safe.'}; }
}
