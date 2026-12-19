import type { MondayConfig } from './reader';
import { assignmentStatuses, weeklyAssignmentStatus, type AssignmentExportSnapshot, type AssignmentExportParticipant, type AssignmentSyncResult } from './assignment-types.ts';

type SnapshotReader = (enrollmentId?: string) => Promise<AssignmentExportSnapshot>;
type Column = { id: string; title: string; type: string; settings_str: string };
type MondayItem = { id: string; board: { id: string }; column_values: { id: string; text: string | null; value: string | null }[] };
const normalize = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

export async function syncMondayAssignments(config: MondayConfig, snapshot: SnapshotReader, transport: typeof fetch = fetch): Promise<AssignmentSyncResult> {
  const result: AssignmentSyncResult = { updated: 0, unchanged: 0, issues: [] };
  const deadline = Date.now() + 45_000;
  async function request(query: string, variables: Record<string, unknown>) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (Date.now() >= deadline) throw new Error('Monday sync timed out. Retry to finish the remaining records.');
      try {
        const response = await transport('https://api.monday.com/v2', { method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(Math.min(8000, deadline-Date.now())), headers: { Authorization: config.token, 'Content-Type': 'application/json', 'API-Version': '2026-04' }, body: JSON.stringify({query,variables}) });
        const body = await response.json().catch(() => null);
        const retryable = response.status === 429 || response.status >= 500 || body?.errors?.some((e: {extensions?: {code?: string}}) => /RATE_LIMIT|COMPLEXITY|TEMPORARILY_BLOCKED/.test(e.extensions?.code || ''));
        if (retryable && attempt === 0) {
          const seconds = Number(response.headers.get('retry-after'));
          if (seconds > 3) throw new Error('Monday is rate-limited. Wait and retry the sync.');
          await new Promise(resolve => setTimeout(resolve, Math.max(500, Number.isFinite(seconds) ? seconds*1000 : 0)));
          continue;
        }
        if (!response.ok || body?.errors?.length || !body?.data) throw new Error('Monday could not sync assignment statuses. Check board access and retry.');
        return body.data;
      } catch (error) {
        if (error instanceof Error && error.message.startsWith('Monday')) throw error;
        if (attempt === 1) throw new Error('Monday is unavailable. Retry the sync.');
      }
    }
    throw new Error('Monday is unavailable. Retry the sync.');
  }
  const source = await snapshot();
  if (source.participants.length > 200 || !source.weekNumbers.length) {
    if (!source.weekNumbers.length) return {...result,error:'No published assignments to sync in this scope.'};
    throw new Error('Assignment sync scope is too large.');
  }
  if (new Set(source.weekNumbers).size !== source.weekNumbers.length || source.weekNumbers.some(n=>!Number.isInteger(n)||n<1||n>6)) throw new Error('Assignment sync week scope is invalid.');
  const meta = await request('query($boards:[ID!]!){account{id} boards(ids:$boards){id columns{id title type settings_str}}}', {boards:[config.board]});
  const board = meta.boards?.[0];
  if (String(meta.account?.id)!==config.account || String(board?.id)!==config.board) throw new Error('Monday account or board does not match configuration.');
  if (!board.columns.some((c:Column)=>c.id===config.email&&c.type==='text')) throw new Error('Monday needs the configured email column.');
  const columns = new Map<number,{id:string;labels:Record<string,number>}>();
  for (const week of source.weekNumbers) {
    const matches:Column[] = board.columns.filter((c:Column)=>c.title.trim()===`Week ${week} Assignment Status`);
    if (matches.length!==1 || matches[0].type!=='status') throw new Error(`Monday needs one Status column named Week ${week} Assignment Status.`);
    let settings; try { settings=JSON.parse(matches[0].settings_str); } catch { throw new Error('Monday status labels could not be read.'); }
    const labels:Record<string,number> = {};
    for (const label of assignmentStatuses) {
      const entries=Object.entries(settings?.labels??{}).filter(([,value])=>typeof value==='string'&&normalize(value)===normalize(label));
      if (entries.length!==1 || !/^\d+$/.test(entries[0][0])) throw new Error(`Monday Week ${week} Assignment Status needs a unique ${label} label.`);
      labels[label]=Number(entries[0][0]);
    }
    columns.set(week,{id:matches[0].id,labels});
  }
  const desired = (participant:AssignmentExportParticipant, now:string) => {
    const values:Record<string,{index:number}> = {};
    if (participant.weeks.length!==source.weekNumbers.length || new Set(participant.weeks.map(w=>w.weekNumber)).size!==participant.weeks.length) throw new Error('Assignment scope changed. Refresh and retry.');
    for (const week of participant.weeks) {
      const column=columns.get(week.weekNumber); if (!column) throw new Error('Assignment scope changed. Refresh and retry.');
      const status=weeklyAssignmentStatus(week,now); if (status) values[column.id]={index:column.labels[status]};
    }
    return values;
  };
  // A shared item cannot safely represent two enrollments in the same export.
  const counts = new Map<string,number>();
  for (const p of source.participants) if (p.items.length===1) counts.set(p.items[0],(counts.get(p.items[0])??0)+1);
  let offset=0;
  await Promise.all(Array.from({length:Math.min(3,source.participants.length)},async()=>{
    while (offset<source.participants.length) {
      const participant=source.participants[offset++];
      try {
        const freshSnapshot=await snapshot(participant.enrollmentId),fresh=freshSnapshot.participants.find(p=>p.enrollmentId===participant.enrollmentId);
        if (!fresh) throw new Error('Assignment participation changed. Refresh and retry.');
        if (fresh.items.length!==1 || !/^\d+$/.test(fresh.items[0])) throw new Error(fresh.items.length?'Multiple Monday links. Resolve the enrollment mapping first.':'No Monday link. Link this participant through Members → Monday import.');
        const id=fresh.items[0];
        if (counts.get(id)!==1) throw new Error('Monday item mapping changed or is shared. Review the enrollment links.');
        const values=desired(fresh,freshSnapshot.now);
        const data=await request('query($items:[ID!]!,$columns:[String!]){items(ids:$items){id board{id} column_values(ids:$columns){id text value}}}',{items:[id],columns:[config.email,...Object.keys(values)]});
        const item:MondayItem|undefined=data.items?.find((i:MondayItem)=>String(i.id)===id);
        if (!item || String(item.board?.id)!==config.board || item.column_values.find(c=>c.id===config.email)?.text?.trim().toLowerCase()!==fresh.email.toLowerCase()) throw new Error('Monday item is missing, moved, or has a different email. Review the mapping.');
        const liveSnapshot=await snapshot(participant.enrollmentId),live=liveSnapshot.participants.find(p=>p.enrollmentId===participant.enrollmentId);
        if (!live || live.items.length!==1 || live.items[0]!==id || live.email!==fresh.email) throw new Error('Assignment participation or mapping changed. Refresh and retry.');
        const liveValues=desired(live,liveSnapshot.now),changes:Record<string,{index:number}>={};
        if (JSON.stringify(liveValues)!==JSON.stringify(values)) throw new Error('Assignment status changed during sync. Retry to export the current result.');
        for (const [column,value] of Object.entries(liveValues)) {
          const stored=JSON.parse(item.column_values.find(c=>c.id===column)?.value||'null');
          if (stored?.index!==value.index) changes[column]=value;
        }
        if (!Object.keys(changes).length) { result.unchanged++; continue; }
        const saved=await request('mutation($board:ID!,$item:ID!,$values:JSON!){change_multiple_column_values(board_id:$board,item_id:$item,column_values:$values){id}}',{board:config.board,item:id,values:JSON.stringify(changes)});
        if (String(saved.change_multiple_column_values?.id)!==id) throw new Error('Monday did not confirm this record. Retry the sync.');
        result.updated++;
      } catch (error) {
        result.issues.push({name:participant.name,reason:error instanceof Error&&/^(Monday|Assignment|No Monday|Multiple Monday)/.test(error.message)?error.message:'Could not sync this participant. Refresh and retry.'});
      }
    }
  }));
  return result;
}
