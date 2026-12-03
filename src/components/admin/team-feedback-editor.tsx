'use client';
import { useEffect, useRef, useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import { AssignmentInstructionsEditor } from './assignment-instructions-editor';
import { loadAdminTeamFeedback, saveWeekTeamFeedback } from '@/lib/teams/feedback-actions';
import { teamFeedbackStarter, teamFeedbackTitle, type TeamFeedback } from '@/lib/teams/feedback';

export function TeamFeedbackEditor({ weekId, active, onDirty }: {
  weekId: string; active: boolean; onDirty: (id: string, dirty: boolean) => void;
}) {
  const [feedback, setFeedback] = useState<TeamFeedback[]>();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [teamId, setTeamId] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [pending, start] = useTransition();
  const request = useRef<{ key: string; id: string } | null>(null);
  const selected = feedback?.find(t => t.teamId === teamId);
  const body = drafts[teamId] ?? selected?.body ?? '';
  const dirty = Object.entries(drafts).some(([id, text]) => text !== (feedback?.find(t => t.teamId === id)?.body ?? ''));
  useEffect(() => {
    onDirty('team-feedback-' + weekId, dirty);
    return () => onDirty('team-feedback-' + weekId, false);
  }, [dirty, onDirty, weekId]);
  useEffect(() => {
    if (!active || feedback) return;
    let cancelled = false;
    loadAdminTeamFeedback(weekId).then(result => {
      if (cancelled) return;
      setLoadError(result.error ?? '');
      if (result.feedback) {
        setFeedback(result.feedback);
        setTeamId(result.feedback.find(t => !t.isTest)?.teamId ?? result.feedback[0]?.teamId ?? '');
      }
    }).catch(() => { if (!cancelled) setLoadError('Could not load team feedback. Retry.'); });
    return () => { cancelled = true; };
  }, [active, feedback, loadAttempt, weekId]);
  function save() {
    if (!selected) return;
    const key = JSON.stringify({ weekId, teamId, body, version: selected.version });
    if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID() };
    const id = request.current.id;
    start(async () => {
      try {
        const result = await saveWeekTeamFeedback(weekId, teamId, body, selected.version, id);
        if (result.error) return setMessage(result.error);
        if (result.feedback) {
          setFeedback(list => list?.map(t => t.teamId === teamId ? result.feedback! : t));
          setConfirmClear(false);
          setMessage(body.trim() ? 'Team feedback saved.' : 'Team feedback cleared.');
        }
      } catch { setMessage('Could not confirm the save. Your notes are retained; retry.'); }
    });
  }
  const selectedDirty = body !== (selected?.body ?? '');
  return <section aria-label="Team feedback" className="rounded-card border border-border bg-surface p-5 sm:p-7">
    <h2 className="text-xl font-bold">{teamFeedbackTitle}</h2>
    <p className="mt-2 max-w-2xl text-sm leading-6 text-ink-soft">Share the judges’ notes with each team. Feedback is for reference and does not affect assignment completion.</p>
    <p className="mt-2 text-sm text-ink-soft">Saved notes appear only to that team when the week is published.</p>
    {!feedback ? <div className="mt-5" role="status">{loadError ? <><p className="text-sm">{loadError}</p><Button className="mt-3" variant="secondary" onClick={() => { setLoadError(''); setLoadAttempt(n => n + 1); }}>Retry</Button></> : <p className="text-sm text-ink-soft">Loading teams…</p>}</div> : !feedback.length ? <p className="mt-5 text-sm text-ink-soft">Create teams in Members first.</p> : <div className="mt-6 grid gap-5">
      <label className="text-sm font-bold">Team<select aria-label="Feedback team" className="mt-2 min-h-11 w-full rounded-lg border border-border-strong bg-surface p-3 font-normal" value={teamId} disabled={pending} onChange={e => { setTeamId(e.target.value); setMessage(''); }}>
        {feedback.map(t => <option key={t.teamId} value={t.teamId}>{t.teamName} · {t.isTest ? 'Test' : 'Official'} · {t.body.trim() ? 'Feedback added' : 'No feedback'}{drafts[t.teamId] !== undefined && drafts[t.teamId] !== t.body ? ' · Unsaved' : ''}</option>)}
      </select></label>
      <AssignmentInstructionsEditor label="Judges’ notes" value={body} format="markdown" showFormat={false} onChange={patch => { setDrafts(current => ({ ...current, [teamId]: patch.instructions ?? body })); setMessage(''); }} />
      <div className="flex flex-wrap gap-3"><Button disabled={pending || !selectedDirty} onClick={() => { if (!body.trim() && selected?.body.trim()) setConfirmClear(true); else save(); }}>{pending ? 'Saving…' : 'Save team feedback'}</Button>
        {!body.trim() ? <Button variant="secondary" disabled={pending} onClick={() => setDrafts(current => ({ ...current, [teamId]: teamFeedbackStarter }))}>Add section headings</Button> : null}</div>
      <p className="text-xs text-ink-soft">Switching teams or tabs keeps your unsaved notes. Save each team separately.</p>
      {message ? <p role="status" className="text-sm font-semibold">{message}</p> : null}
    </div>}
    <ConfirmationDialog open={confirmClear} busy={pending} title="Clear this team’s feedback?" description="The feedback item will disappear from this team’s week page. Your other teams’ notes will stay as they are." confirmLabel="Clear feedback" onConfirm={save} onClose={() => setConfirmClear(false)} error={message || undefined} />
  </section>;
}
