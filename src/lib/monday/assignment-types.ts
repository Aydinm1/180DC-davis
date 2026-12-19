export const assignmentStatuses = ['Not Submitted', 'Partial', 'On Time', 'Late', 'Overdue'] as const;
export type MondayAssignmentStatus = typeof assignmentStatuses[number];
export type AssignmentExportWeek = { weekNumber: number; assignments: { dueAt: string; fulfilledAt: string | null; credited: boolean }[] };
export type AssignmentExportParticipant = { enrollmentId: string; name: string; email: string; items: string[]; weeks: AssignmentExportWeek[] };
export type AssignmentExportSnapshot = { now: string; weekNumbers: number[]; participants: AssignmentExportParticipant[] };
export type AssignmentSyncResult = { updated: number; unchanged: number; issues: { name: string; reason: string }[]; error?: string };

/** Submission is credit. Missing overdue work takes precedence over partial progress. */
export function weeklyAssignmentStatus(week: AssignmentExportWeek, now: string): MondayAssignmentStatus | null {
  if (!week.assignments.length) return null;
  const clock = Date.parse(now);
  if (!Number.isFinite(clock)) throw new Error('Assignment snapshot has an invalid time.');
  let fulfilled = 0, late = false, overdue = false;
  for (const assignment of week.assignments) {
    const due = Date.parse(assignment.dueAt);
    const submitted = assignment.fulfilledAt === null ? null : Date.parse(assignment.fulfilledAt);
    if (!Number.isFinite(due) || submitted !== null && !Number.isFinite(submitted) || typeof assignment.credited !== 'boolean') throw new Error('Assignment snapshot has invalid completion data.');
    if (assignment.credited || submitted !== null) {
      fulfilled++;
      // An explicit waiver supplies credit, not an invented submission/review timestamp.
      if (!assignment.credited && submitted !== null && submitted > due) late = true;
    } else if (clock > due) overdue = true;
  }
  if (fulfilled === week.assignments.length) return late ? 'Late' : 'On Time';
  return overdue ? 'Overdue' : fulfilled ? 'Partial' : 'Not Submitted';
}
