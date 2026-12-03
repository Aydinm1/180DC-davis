'use client';
import { useState } from 'react';
import { AssignmentBrief } from './assignment-brief';
import { teamFeedbackTitle, type TeamFeedback } from '@/lib/teams/feedback';

export function TeamFeedbackCard({ feedback, preview = false }: { feedback: TeamFeedback[]; preview?: boolean }) {
  const [teamId, setTeamId] = useState(feedback.find(t => !t.isTest && t.body.trim())?.teamId ?? feedback[0]?.teamId ?? '');
  const selected = preview ? feedback.find(t => t.teamId === teamId) : feedback[0];
  if (!preview && !selected?.body.trim()) return null;
  if (!feedback.some(t => t.body.trim())) return null;
  return <section aria-label="Judges’ feedback">
    <p className="mb-4 text-xs font-bold uppercase tracking-[0.16em] text-brand-deep">Feedback</p>
    <details className="rounded-card border border-border bg-surface p-5 sm:p-7">
      <summary className="min-h-11 cursor-pointer text-xl font-bold tracking-tight">{teamFeedbackTitle}</summary>
      <p className="mt-2 text-sm leading-6 text-ink-soft">The judges’ notes from your final presentation, for your team to revisit. No submission is needed.</p>
      {preview ? <label className="mt-5 block text-sm font-bold">Sample team<select aria-label="Feedback sample team" className="mt-2 min-h-11 w-full rounded-lg border border-border-strong bg-surface p-3 font-normal" value={teamId} onChange={e => setTeamId(e.target.value)}>{feedback.map(t => <option key={t.teamId} value={t.teamId}>{t.teamName}{t.isTest ? ' · Test' : ''}{t.body.trim() ? '' : ' · No feedback yet'}</option>)}</select></label> : null}
      <div className="mt-6 border-t border-border pt-5"><p className="mb-4 text-sm font-semibold text-ink-soft">{selected?.teamName}</p>{selected?.body.trim() ? <AssignmentBrief instructions={selected.body} format="markdown" /> : <p className="text-sm text-ink-soft">No feedback saved for this team yet.</p>}</div>
    </details>
  </section>;
}
