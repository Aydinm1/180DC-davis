import 'server-only';
import { requireUser } from '@/lib/supabase/auth';
import { createClient } from '@/lib/supabase/server';
import type { TeamFeedback } from './feedback';
export async function readWeekTeamFeedback(weekId: string, preview = false): Promise<TeamFeedback[]> {
  await requireUser(preview);
  const db = await createClient();
  const result = await db.rpc('read_week_team_feedback', { p_week: weekId, p_preview: preview });
  if (result.error) throw new Error('Could not load team feedback. Reload and retry.');
  return result.data as unknown as TeamFeedback[];
}
