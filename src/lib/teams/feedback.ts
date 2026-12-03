export type TeamFeedback = {
  teamId: string; teamName: string; isTest: boolean; body: string;
  version: number; updatedAt: string | null;
};
export const teamFeedbackTitle = 'Final Presentation — Judges’ Feedback';
export const teamFeedbackStarter = '## What worked well\n\n- \n\n## Areas to strengthen\n\n- \n\n## Suggestions and next steps\n\n- ';
export function teamFeedbackError(body: unknown, version: unknown): string | undefined {
  if (typeof body !== 'string' || body.includes('\0') || Array.from(body).length > 50000)
    return 'Use up to 50,000 characters for the team feedback.';
  if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0)
    return 'Reload before saving the team feedback.';
}
