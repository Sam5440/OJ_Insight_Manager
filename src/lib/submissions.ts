import type { ProblemSubmissionGroup, RecordItem, SubmissionItem } from '../types';

export type SubmissionLike = SubmissionItem | RecordItem;

const ACCEPTED_VERDICTS = new Set(['AC', 'OK', 'ACCEPTED', 'ACTIVITY']);
const VERDICT_LABELS: Record<string, string> = {
  OK: 'AC', ACCEPTED: 'AC', WRONG_ANSWER: 'WA', TIME_LIMIT_EXCEEDED: 'TLE',
  MEMORY_LIMIT_EXCEEDED: 'MLE', RUNTIME_ERROR: 'RE', COMPILATION_ERROR: 'CE',
  PRESENTATION_ERROR: 'PE', OUTPUT_LIMIT_EXCEEDED: 'OLE', IDLENESS_LIMIT_EXCEEDED: 'ILE',
  SECURITY_VIOLATED: 'SV', CRASHED: 'RE', CHALLENGED: 'HACK',
};

export function isAcceptedSubmission(row: Pick<SubmissionLike, 'verdict' | 'record_kind'>): boolean {
  if (row.record_kind) return row.record_kind === 'accepted';
  return ACCEPTED_VERDICTS.has(String(row.verdict || '').toUpperCase());
}

export function preferredRecordUrl(row?: { submission_url?: string | null; problem_url?: string | null } | null): string {
  return String(row?.submission_url || row?.problem_url || '');
}

export function verdictLabel(verdict?: string | null): string {
  const raw = String(verdict || '未通过');
  return VERDICT_LABELS[raw.toUpperCase()] || raw;
}

export function formatSubmissionMinute(epochSecond: number): string {
  return new Date((epochSecond + 8 * 3600) * 1000).toISOString().slice(0, 16).replace('T', ' ');
}

export function formatSubmissionClock(epochSecond: number): string {
  return new Date((epochSecond + 8 * 3600) * 1000).toISOString().slice(11, 16);
}

/** Build the desktop-mode problem groups from locally available accepted rows. */
export function groupLocalSubmissions(rows: SubmissionLike[], attemptsKnown = false): ProblemSubmissionGroup[] {
  const groups = new Map<string, ProblemSubmissionGroup>();
  for (const row of rows) {
    const key = `${row.platform}\0${row.problem_key || row.problem_id || row.submission_id}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        platform: row.platform,
        problem_key: row.problem_key || row.problem_id || row.submission_id,
        problem_id: row.problem_id || '',
        problem_name: row.problem_name || row.problem_id || row.problem_key || '未知题目',
        problem_url: row.problem_url || '',
        difficulty: row.difficulty ?? null,
        submission_count: 0,
        accepted_count: 0,
        latest_epoch_second: row.epoch_second,
        first_ac_at: null,
        first_ac_submission_id: null,
        attempts_before_first_ac: 0,
        attempts_total: 0,
        attempts_known: attemptsKnown,
        submissions: [],
      };
      groups.set(key, group);
    }
    const verdict = row.verdict || (row.record_kind === 'attempt' ? 'UNKNOWN' : 'AC');
    const accepted = isAcceptedSubmission({ verdict, record_kind: row.record_kind });
    group.submission_count += 1;
    group.latest_epoch_second = Math.max(group.latest_epoch_second ?? row.epoch_second, row.epoch_second);
    if (accepted) group.accepted_count = (group.accepted_count ?? 0) + 1;
    else group.attempts_total = (group.attempts_total ?? 0) + 1;
    if (accepted && (group.first_ac_at == null || row.epoch_second < group.first_ac_at)) {
      group.first_ac_at = row.epoch_second;
      group.first_ac_submission_id = String(row.submission_id);
    }
    group.submissions!.push({
      submission_id: String(row.submission_id),
      epoch_second: row.epoch_second,
      verdict,
      record_kind: accepted ? 'accepted' : 'attempt',
      language: row.language || '',
      score: row.score ?? null,
      problem_url: row.problem_url || '',
      submission_url: row.submission_url || '',
    });
  }
  return [...groups.values()].map((group) => {
    group.submissions!.sort((a, b) => a.epoch_second - b.epoch_second);
    if (!attemptsKnown) {
      group.attempts_before_first_ac = 0;
    } else if (group.first_ac_at != null) {
      group.attempts_before_first_ac = group.submissions!.filter((row) => row.record_kind === 'attempt' && row.epoch_second < group.first_ac_at!).length;
    } else {
      group.attempts_before_first_ac = group.attempts_total ?? 0;
    }
    group.attempts_known = attemptsKnown || group.submissions!.some((row) => row.record_kind === 'attempt');
    return group;
  }).sort((a, b) => (b.latest_epoch_second ?? 0) - (a.latest_epoch_second ?? 0));
}
