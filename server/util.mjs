export const PLATFORMS = ['codeforces', 'atcoder', 'luogu', 'nowcoder', 'qoj', 'leetcode'];

export const PLATFORM_ORDER_IDX = Object.fromEntries(PLATFORMS.map((p, i) => [p, i + 1]));

export function nowEpoch() {
  return Math.floor(Date.now() / 1000);
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function dayUtc8(ts) {
  return new Date((ts + 8 * 3600) * 1000).toISOString().slice(0, 10);
}

export function dayStartEpoch(day) {
  const parts = String(day).split('-').map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return null;
  return Date.UTC(parts[0], parts[1] - 1, parts[2]) / 1000 - 8 * 3600;
}

export function dayEndEpoch(day) {
  const s = dayStartEpoch(day);
  return s === null ? null : s + 86399;
}

export function todayUtc8() {
  return dayUtc8(nowEpoch());
}

export function parseDay(str) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str));
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function dayDiff(a, b) {
  return Math.round((parseDay(a) - parseDay(b)) / 86400000);
}

export function host(url) {
  const after = String(url).split('//')[1];
  return after ? after.split('/')[0] : String(url);
}

/**
 * 从本地提交记录推导「该用户这次提交」在平台上的详情页 URL。
 * 无法得出真实提交页（例如洛谷按天合成的 lg-YYYY-MM-DD 汇总记录）时返回空串，由调用方回退到平台提交列表页。
 */
export function submissionPageUrl(platform, record, account = '') {
  const id = String(record?.submission_id ?? record?.submissionId ?? '').trim();
  if (!id) return '';
  const problemUrl = String(record?.problem_url ?? record?.problemUrl ?? '');
  if (platform === 'codeforces') {
    if (!/^\d+$/.test(id)) return '';
    const contest = /^https?:\/\/codeforces\.com\/(contest|gym)\/(\d+)\/problem\/([^/?#]+)/i.exec(problemUrl);
    if (contest) return `https://codeforces.com/${contest[1].toLowerCase()}/${contest[2]}/submission/${encodeURIComponent(id)}`;
    const problemset = /^https?:\/\/codeforces\.com\/problemset\/problem\/(\d+)\/([^/?#]+)/i.exec(problemUrl);
    if (problemset) return `https://codeforces.com/contest/${problemset[1]}/submission/${encodeURIComponent(id)}`;
    return '';
  }
  if (platform === 'atcoder') {
    if (!/^\d+$/.test(id)) return '';
    const m = /^https?:\/\/atcoder\.jp\/contests\/([^/?#]+)\/tasks\/[^/?#]+/i.exec(problemUrl);
    if (!m) return '';
    return `https://atcoder.jp/contests/${encodeURIComponent(m[1])}/submissions/${encodeURIComponent(id)}`;
  }
  if (platform === 'nowcoder') {
    if (!/^\d+$/.test(id)) return '';
    const uid = String(account || '').trim();
    const params = new URLSearchParams({ submissionId: id, returnHomeType: '1' });
    if (/^\d+$/.test(uid)) params.set('uid', uid);
    return `https://ac.nowcoder.com/acm/contest/view-submission?${params.toString()}`;
  }
  if (platform === 'qoj') {
    if (!/^\d+$/.test(id)) return '';
    return `https://qoj.ac/submission/${encodeURIComponent(id)}`;
  }
  if (platform === 'luogu') {
    if (!/^\d+$/.test(id)) return '';
    return `https://www.luogu.com.cn/record/${encodeURIComponent(id)}`;
  }
  if (platform === 'leetcode') {
    if (!/^\d+$/.test(id)) return '';
    const cn = /^cn:/i.test(String(account || '')) || /leetcode\.cn/i.test(problemUrl);
    return `${cn ? 'https://leetcode.cn' : 'https://leetcode.com'}/submissions/detail/${encodeURIComponent(id)}/`;
  }
  return '';
}