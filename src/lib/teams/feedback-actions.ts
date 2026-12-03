'use server';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/supabase/auth';
import { createClient } from '@/lib/supabase/server';
import { isUuid } from '@/lib/grading/types';
import { readWeekTeamFeedback } from './feedback-data';
import { teamFeedbackError, type TeamFeedback } from './feedback';
export async function loadAdminTeamFeedback(weekId: string): Promise<{ feedback?: TeamFeedback[]; error?: string }> {
  await requireUser(true);
  if (!isUuid(weekId)) return { error: 'Invalid week.' };
  try { return { feedback: await readWeekTeamFeedback(weekId, true) }; }
  catch { return { error: 'Could not load team feedback. Retry.' }; }
}
export async function saveWeekTeamFeedback(weekId: string, teamId: string, body: string, version: number, requestId: string): Promise<{ feedback?: TeamFeedback; error?: string }> {
  await requireUser(true);
  const invalid = teamFeedbackError(body, version);
  if (invalid || ![weekId, teamId, requestId].every(isUuid)) return { error: invalid ?? 'Invalid team feedback request.' };
  try {
    const db = await createClient();
    const result = await db.rpc('save_week_team_feedback', { p_week: weekId, p_team: teamId, p_body: body, p_version: version, p_request: requestId });
    if (result.error) return { error: ['22023', 'PT409'].includes(result.error.code) ? result.error.message : 'Could not save team feedback. Check your access and retry; your notes are retained.' };
    revalidatePath('/week', 'layout');
    revalidatePath('/admin', 'layout');
    return { feedback: result.data as unknown as TeamFeedback };
  } catch { return { error: 'Save could not be confirmed. Retry without changing your notes; your input is retained.' }; }
}
