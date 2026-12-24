import {
  PLATFORMS,
  PLATFORM_ORDER_IDX,
  dayUtc8,
  dayStartEpoch,
  dayEndEpoch,
  dayDiff,
  nowEpoch,
} from './util.mjs';
import {
  ATTEMPT_PLATFORMS,
  LUOGU_DIFFICULTY_LABELS,
  LUOGU_DIFFICULTY_SCORE,
  LUOGU_LABEL_TO_ORDER,
} from './store.mjs';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidDayStr(value) {
  if (!DAY_RE.test(String(value || ''))) return false;
  const [y, m, d] = String(value).split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
}

function addDaysUtc8(dayStr, n) {
  const ts = Date.parse(`${dayStr}T00:00:00Z`) + n * 86400 * 1000;
  return new Date(ts).toISOString().slice(0, 10);
}

function mondayOfUtc8(dayStr) {
  const dow = new Date(`${dayStr}T00:00:00Z`).getUTCDay();
  return addDaysUtc8(dayStr, -((dow + 6) % 7));
}

function utc8TimeParts(ts) {
  const d = new Date((Number(ts) + 8 * 3600) * 1000);
  const day = d.toISOString().slice(0, 10);
  const hour = d.getUTCHours();
  const minute = d.getUTCMinutes();
  const hhmm = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  return { day, hour, hhmm };
}

function isSynthetic(row) {
  return String(row?.submission_id || '').startsWith('lg-');
}

function sortPlatforms(platSet) {
  return [...platSet].sort((a, b) => (PLATFORM_ORDER_IDX[a] ?? 99) - (PLATFORM_ORDER_IDX[b] ?? 99));
}

function isTleVerdict(verdict) {
  const v = String(verdict || '').trim().toUpperCase();
  return v === 'TLE' || v === 'TIME_LIMIT_EXCEEDED';
}

function isCeVerdict(verdict) {
  const v = String(verdict || '').trim().toUpperCase();
  return v === 'CE' || v === 'COMPILATION_ERROR';
}

function isReVerdict(verdict) {
  const raw = String(verdict || '').trim();
  const v = raw.toUpperCase();
  return v === 'RE' || v === 'RUNTIME_ERROR' || raw === '浮点错误';
}

function resolveDifficultyScore(row, scheme, store) {
  const effective = store._effectiveDifficulty(row, scheme);
  if (effective == null || effective === '') return null;
  let label = String(effective).trim();
  let score = null;
  if (row.platform === 'luogu') {
    const order =
      LUOGU_LABEL_TO_ORDER[label] ??
      (label !== '' && Number.isInteger(Number(label)) ? Number(label) : null);
    if (order != null && LUOGU_DIFFICULTY_SCORE[order] != null) {
      score = LUOGU_DIFFICULTY_SCORE[order];
      label = LUOGU_DIFFICULTY_LABELS[order] || label;
    }
  } else {
    const num = Number(label);
    if (label !== '' && Number.isFinite(num)) score = Math.round(num);
  }
  if (score == null || !Number.isFinite(score) || score <= 0) return null;
  return { score, label, isEstimated: row.platform === 'luogu' };
}

function rankTop(items, limit, tieFn = null) {
  const sorted = items.slice().sort((a, b) => {
    if (b.value !== a.value) return b.value - a.value;
    if (tieFn) {
      const t = tieFn(a, b);
      if (t !== 0) return t;
    }
    if ((b._ts || 0) !== (a._ts || 0)) return (b._ts || 0) - (a._ts || 0);
    return String(a.user_name || '').localeCompare(String(b.user_name || ''), 'zh-CN');
  });
  return sorted.slice(0, limit).map((item, idx) => {
    const { _ts, _tie, ...rest } = item;
    return { rank: idx + 1, ...rest };
  });
}

function makeEntry(user, groupMap, fields) {
  return {
    user_id: user.id,
    user_name: user.name,
    group_name: user.groupId ? groupMap.get(user.groupId) || '未分组' : '未分组',
    value: fields.value,
    platform: fields.platform ?? null,
    platforms: fields.platforms ?? null,
    day: fields.day ?? null,
    end_day: fields.end_day ?? null,
    time_label: fields.time_label ?? null,
    problem_id: fields.problem_id ?? null,
    problem_name: fields.problem_name ?? null,
    problem_url: fields.problem_url ?? null,
    submission_url: fields.submission_url ?? null,
    contest_name: fields.contest_name ?? null,
    meta: fields.meta || {},
    _ts: fields._ts || 0,
    _tie: fields._tie ?? null,
  };
}

export function computeHallOfFame(
  store,
  {
    startDay = null,
    endDay = null,
    groupId = null,
    platform = null,
    adminView = false,
    limit = 10,
  } = {},
) {
  const rawStart = startDay ? String(startDay).trim() : null;
  const rawEnd = endDay ? String(endDay).trim() : null;
  const rawGroup = groupId ? String(groupId).trim() : null;
  const rawPlat = platform ? String(platform).trim() : null;

  if (rawPlat && !PLATFORMS.includes(rawPlat)) {
    throw new Error('不支持的平台');
  }
  if ((rawStart && !rawEnd) || (!rawStart && rawEnd)) {
    throw new Error('请同时提供开始和结束日期');
  }
  if (rawStart && rawEnd) {
    if (!isValidDayStr(rawStart) || !isValidDayStr(rawEnd)) {
      throw new Error('日期格式应为 YYYY-MM-DD');
    }
    if (rawStart > rawEnd) {
      throw new Error('开始日期不能晚于结束日期');
    }
  }

  const maxLimit = Math.min(50, Math.max(1, Math.trunc(Number(limit) || 10)));
  const groupMap = new Map(store.listGroups().map((g) => [g.id, g.name]));
  const visible = store
    .visibleUsers(adminView)
    .filter((u) => !rawGroup || u.groupId === rawGroup);
  const userMap = new Map(visible.map((u) => [u.id, u]));

  if (rawStart && rawEnd) {
    store._validateScopedQueryRange(rawStart, rawEnd, visible.map((u) => u.id));
  }

  const startTs = rawStart ? dayStartEpoch(rawStart) : null;
  const endTs = rawEnd ? dayEndEpoch(rawEnd) : null;
  const inRangeEpoch = (ts) => {
    const n = Number(ts);
    if (!Number.isFinite(n)) return false;
    if (startTs != null && n < startTs) return false;
    if (endTs != null && n > endTs) return false;
    return true;
  };
  const inRangeDay = (day) => {
    if (rawStart && day < rawStart) return false;
    if (rawEnd && day > rawEnd) return false;
    return true;
  };
  const matchPlat = (p) => !rawPlat || p === rawPlat;

  const problemLinkFields = (row) => ({
    platform: row.platform,
    problem_id: row.problem_id || row.problem_key || '',
    problem_name: row.problem_name || row.problem_id || row.problem_key || '',
    problem_url: row.problem_url || '',
    submission_url: store._recordSubmissionUrl(row) || '',
  });

  // ------------------------------------------------------- All-time baselines
  const allTimeFirstAc = new Map();
  const subs = [];
  for (const s of store.data.submissions || []) {
    if (!userMap.has(s.userId) || !matchPlat(s.platform) || isSynthetic(s)) continue;
    const pk = `${s.userId}\0${s.platform}\0${s.problem_key}`;
    const prev = allTimeFirstAc.get(pk);
    if (!prev || s.epoch_second < prev.epoch_second) {
      allTimeFirstAc.set(pk, s);
    }
    if (inRangeEpoch(s.epoch_second)) subs.push(s);
  }

  const allTimeAttemptsByProb = new Map();
  const atts = [];
  for (const a of store.data.attempts || []) {
    if (!userMap.has(a.userId) || !matchPlat(a.platform) || isSynthetic(a)) continue;
    const pk = `${a.userId}\0${a.platform}\0${a.problem_key}`;
    let list = allTimeAttemptsByProb.get(pk);
    if (!list) {
      list = [];
      allTimeAttemptsByProb.set(pk, list);
    }
    list.push(a);
    if (inRangeEpoch(a.epoch_second)) atts.push(a);
  }
  for (const list of allTimeAttemptsByProb.values()) {
    list.sort((a, b) => a.epoch_second - b.epoch_second);
  }

  const ratedHistoryByUserPlat = new Map();
  for (const r of store.data.ratings || []) {
    if (!userMap.has(r.userId) || !matchPlat(r.platform)) continue;
    const key = `${r.userId}\0${r.platform}`;
    let list = ratedHistoryByUserPlat.get(key);
    if (!list) {
      list = [];
      ratedHistoryByUserPlat.set(key, list);
    }
    list.push(r);
  }
  for (const list of ratedHistoryByUserPlat.values()) {
    list.sort((a, b) => (a.epoch_second || 0) - (b.epoch_second || 0));
  }

  // Helper: per-day AC submission counts inside active range
  const dayAcSubsCount = new Map();
  for (const s of subs) {
    const dk = `${s.userId}\0${dayUtc8(s.epoch_second)}`;
    dayAcSubsCount.set(dk, (dayAcSubsCount.get(dk) || 0) + 1);
  }

  // ------------------------------------------------------- 1. grit_solved
  const gritSolvedItems = [];
  for (const [k, firstAc] of allTimeFirstAc) {
    if (!inRangeEpoch(firstAc.epoch_second)) continue;
    const prior = (allTimeAttemptsByProb.get(k) || []).filter((a) => a.epoch_second < firstAc.epoch_second);
    if (prior.length < 1) continue;
    const user = userMap.get(firstAc.userId);
    gritSolvedItems.push(
      makeEntry(user, groupMap, {
        value: prior.length,
        day: dayUtc8(firstAc.epoch_second),
        ...problemLinkFields(firstAc),
        meta: { total_attempts: prior.length + 1 },
        _ts: firstAc.epoch_second,
      }),
    );
  }

  // ------------------------------------------------------- 2. grit_unsolved
  const gritUnsolvedItems = [];
  for (const [k, list] of allTimeAttemptsByProb) {
    if (allTimeFirstAc.has(k)) continue;
    const filtered = list.filter((a) => inRangeEpoch(a.epoch_second));
    if (filtered.length < 1) continue;
    const latest = filtered[filtered.length - 1];
    const user = userMap.get(latest.userId);
    gritUnsolvedItems.push(
      makeEntry(user, groupMap, {
        value: filtered.length,
        day: dayUtc8(latest.epoch_second),
        ...problemLinkFields(latest),
        _ts: latest.epoch_second,
      }),
    );
  }

  // ------------------------------------------------------- 3. daily_best_ac (first AC only)
  const dailyFirstAcMap = new Map();
  for (const firstAc of allTimeFirstAc.values()) {
    if (!inRangeEpoch(firstAc.epoch_second)) continue;
    const day = dayUtc8(firstAc.epoch_second);
    const dk = `${firstAc.userId}\0${day}`;
    let slot = dailyFirstAcMap.get(dk);
    if (!slot) {
      slot = { userId: firstAc.userId, day, count: 0, platforms: new Set(), latestTs: 0 };
      dailyFirstAcMap.set(dk, slot);
    }
    slot.count += 1;
    slot.platforms.add(firstAc.platform);
    if (firstAc.epoch_second > slot.latestTs) slot.latestTs = firstAc.epoch_second;
  }
  const dailyBestAcItems = [];
  for (const slot of dailyFirstAcMap.values()) {
    if (slot.count < 1) continue;
    const dk = `${slot.userId}\0${slot.day}`;
    const user = userMap.get(slot.userId);
    dailyBestAcItems.push(
      makeEntry(user, groupMap, {
        value: slot.count,
        day: slot.day,
        platforms: sortPlatforms(slot.platforms),
        meta: { total_ac_subs: dayAcSubsCount.get(dk) || slot.count },
        _ts: slot.latestTs,
      }),
    );
  }

  // ------------------------------------------------------- 4. daily_grinder
  const dailyGrinderMap = new Map();
  const bumpGrinder = (row, isAc) => {
    const day = dayUtc8(row.epoch_second);
    const dk = `${row.userId}\0${day}`;
    let slot = dailyGrinderMap.get(dk);
    if (!slot) {
      slot = { userId: row.userId, day, acCount: 0, wrongCount: 0, platforms: new Set(), latestTs: 0 };
      dailyGrinderMap.set(dk, slot);
    }
    if (isAc) slot.acCount += 1;
    else slot.wrongCount += 1;
    slot.platforms.add(row.platform);
    if (row.epoch_second > slot.latestTs) slot.latestTs = row.epoch_second;
  };
  for (const s of subs) bumpGrinder(s, true);
  for (const a of atts) bumpGrinder(a, false);
  const dailyGrinderItems = [];
  for (const slot of dailyGrinderMap.values()) {
    const total = slot.acCount + slot.wrongCount;
    if (total < 1) continue;
    const user = userMap.get(slot.userId);
    dailyGrinderItems.push(
      makeEntry(user, groupMap, {
        value: total,
        day: slot.day,
        platforms: sortPlatforms(slot.platforms),
        meta: { ac_count: slot.acCount, wrong_count: slot.wrongCount },
        _ts: slot.latestTs,
      }),
    );
  }

  // ------------------------------------------------------- 5. hourly_blitz
  const subsByUser = new Map();
  for (const s of subs) {
    let list = subsByUser.get(s.userId);
    if (!list) {
      list = [];
      subsByUser.set(s.userId, list);
    }
    list.push(s);
  }
  const hourlyBlitzItems = [];
  for (const [uid, list] of subsByUser) {
    list.sort((a, b) => a.epoch_second - b.epoch_second);
    const candidates = [];
    for (let i = 0; i < list.length; i++) {
      const winStart = list[i].epoch_second;
      const seen = new Set();
      const plats = new Set();
      let j = i;
      while (j < list.length && list[j].epoch_second - winStart <= 3600) {
        seen.add(`${list[j].platform}:${list[j].problem_key}`);
        plats.add(list[j].platform);
        j += 1;
      }
      const winEnd = list[j - 1].epoch_second;
      candidates.push({
        startTs: winStart,
        endTs: winEnd,
        span: winEnd - winStart,
        count: seen.size,
        platforms: sortPlatforms(plats),
      });
    }
    candidates.sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      if (a.span !== b.span) return a.span - b.span;
      return b.startTs - a.startTs;
    });
    const picked = [];
    for (const w of candidates) {
      if (picked.every((p) => w.endTs < p.startTs || w.startTs > p.endTs)) {
        picked.push(w);
        if (picked.length >= maxLimit) break;
      }
    }
    const user = userMap.get(uid);
    for (const w of picked) {
      if (w.count < 1) continue;
      const st = utc8TimeParts(w.startTs);
      const et = utc8TimeParts(w.endTs);
      hourlyBlitzItems.push(
        makeEntry(user, groupMap, {
          value: w.count,
          day: st.day,
          time_label: `${st.hhmm}–${et.hhmm}`,
          platforms: w.platforms,
          _ts: w.startTs,
          _tie: w.span,
        }),
      );
    }
  }

  // ------------------------------------------------------- 6. weekly_king
  const weeklyMap = new Map();
  for (const s of subs) {
    const mon = mondayOfUtc8(dayUtc8(s.epoch_second));
    const wk = `${s.userId}\0${mon}`;
    let slot = weeklyMap.get(wk);
    if (!slot) {
      slot = { userId: s.userId, monday: mon, seen: new Set(), platforms: new Set(), latestTs: 0 };
      weeklyMap.set(wk, slot);
    }
    slot.seen.add(`${s.platform}:${s.problem_key}`);
    slot.platforms.add(s.platform);
    if (s.epoch_second > slot.latestTs) slot.latestTs = s.epoch_second;
  }
  const weeklyKingItems = [];
  for (const slot of weeklyMap.values()) {
    if (slot.seen.size < 1) continue;
    const user = userMap.get(slot.userId);
    weeklyKingItems.push(
      makeEntry(user, groupMap, {
        value: slot.seen.size,
        day: slot.monday,
        end_day: addDaysUtc8(slot.monday, 6),
        platforms: sortPlatforms(slot.platforms),
        _ts: slot.latestTs,
      }),
    );
  }

  // ------------------------------------------------------- 7. streak_master
  const activeDaysByUser = new Map();
  const addActiveDay = (uid, day) => {
    if (!userMap.has(uid) || !isValidDayStr(day) || !inRangeDay(day)) return;
    let set = activeDaysByUser.get(uid);
    if (!set) {
      set = new Set();
      activeDaysByUser.set(uid, set);
    }
    set.add(day);
  };
  for (const s of subs) addActiveDay(s.userId, dayUtc8(s.epoch_second));
  for (const c of store.data.dailyCounts || []) {
    if (c.metric === 'activity' && Number(c.count) > 0 && matchPlat(c.platform)) {
      addActiveDay(c.userId, String(c.day || ''));
    }
  }
  const streakMasterItems = [];
  for (const [uid, daySet] of activeDaysByUser) {
    const days = [...daySet].sort();
    if (!days.length) continue;
    const user = userMap.get(uid);
    let runStart = days[0];
    let runEnd = days[0];
    let len = 1;
    const flush = () => {
      streakMasterItems.push(
        makeEntry(user, groupMap, {
          value: len,
          day: runStart,
          end_day: runEnd,
          _ts: dayEndEpoch(runEnd) || 0,
        }),
      );
    };
    for (let i = 1; i < days.length; i++) {
      if (dayDiff(days[i], runEnd) === 1) {
        runEnd = days[i];
        len += 1;
      } else {
        flush();
        runStart = days[i];
        runEnd = days[i];
        len = 1;
      }
    }
    flush();
  }

  // ------------------------------------------------------- 8. hardest_problem
  const scheme = store.difficultySettings().scheme;
  const hardestItems = [];
  for (const firstAc of allTimeFirstAc.values()) {
    if (!inRangeEpoch(firstAc.epoch_second)) continue;
    const diff = resolveDifficultyScore(firstAc, scheme, store);
    if (!diff) continue;
    const user = userMap.get(firstAc.userId);
    hardestItems.push(
      makeEntry(user, groupMap, {
        value: diff.score,
        day: dayUtc8(firstAc.epoch_second),
        ...problemLinkFields(firstAc),
        meta: { diff_label: diff.label, is_estimated: diff.isEstimated },
        _ts: firstAc.epoch_second,
        _tie: diff.isEstimated ? 1 : 0,
      }),
    );
  }

  // ------------------------------------------------------- 9. rating_peak
  const ratingPeakItems = [];
  for (const r of store.data.ratings || []) {
    if (!userMap.has(r.userId) || !matchPlat(r.platform) || !inRangeEpoch(r.epoch_second)) continue;
    if (r.new_rating == null || !Number.isFinite(Number(r.new_rating))) continue;
    const newR = Math.round(Number(r.new_rating));
    const hasOld = r.old_rating != null && Number.isFinite(Number(r.old_rating));
    const oldR = hasOld ? Math.round(Number(r.old_rating)) : null;
    const user = userMap.get(r.userId);
    ratingPeakItems.push(
      makeEntry(user, groupMap, {
        value: newR,
        platform: r.platform,
        day: dayUtc8(r.epoch_second),
        contest_name: String(r.contest_name || ''),
        meta: {
          old_rating: oldR,
          delta: oldR != null ? newR - oldR : null,
          rank: r.rank ?? null,
        },
        _ts: r.epoch_second || 0,
      }),
    );
  }

  // ------------------------------------------------------- 10. rating_surge
  const ratingSurgeItems = [];
  for (const list of ratedHistoryByUserPlat.values()) {
    for (let i = 1; i < list.length; i++) {
      const r = list[i];
      if (!inRangeEpoch(r.epoch_second)) continue;
      if (r.old_rating == null || r.new_rating == null) continue;
      const oldNum = Number(r.old_rating);
      const newNum = Number(r.new_rating);
      if (!Number.isFinite(oldNum) || !Number.isFinite(newNum)) continue;
      const oldR = Math.round(oldNum);
      const newR = Math.round(newNum);
      const delta = newR - oldR;
      if (delta <= 0) continue;
      const user = userMap.get(r.userId);
      ratingSurgeItems.push(
        makeEntry(user, groupMap, {
          value: delta,
          platform: r.platform,
          day: dayUtc8(r.epoch_second),
          contest_name: String(r.contest_name || ''),
          meta: { old_rating: oldR, new_rating: newR, rank: r.rank ?? null },
          _ts: r.epoch_second || 0,
        }),
      );
    }
  }

  // ------------------------------------------------------- 11. long_comeback
  const longComebackItems = [];
  for (const [k, firstAc] of allTimeFirstAc) {
    if (!inRangeEpoch(firstAc.epoch_second)) continue;
    const prior = (allTimeAttemptsByProb.get(k) || []).filter((a) => a.epoch_second < firstAc.epoch_second);
    if (!prior.length) continue;
    const earliest = prior[0];
    const startDayStr = dayUtc8(earliest.epoch_second);
    const endDayStr = dayUtc8(firstAc.epoch_second);
    const spanDays = dayDiff(endDayStr, startDayStr);
    if (spanDays < 1) continue;
    const user = userMap.get(firstAc.userId);
    longComebackItems.push(
      makeEntry(user, groupMap, {
        value: spanDays,
        day: startDayStr,
        end_day: endDayStr,
        ...problemLinkFields(firstAc),
        meta: { wrong_count: prior.length },
        _ts: firstAc.epoch_second,
        _tie: { elapsed: firstAc.epoch_second - earliest.epoch_second, wrong: prior.length },
      }),
    );
  }

  // ------------------------------------------------------- 12. daily_wrong_grit
  const dailyWrongMap = new Map();
  for (const a of atts) {
    const day = dayUtc8(a.epoch_second);
    const dk = `${a.userId}\0${day}`;
    let slot = dailyWrongMap.get(dk);
    if (!slot) {
      slot = { userId: a.userId, day, count: 0, platforms: new Set(), latestTs: 0 };
      dailyWrongMap.set(dk, slot);
    }
    slot.count += 1;
    slot.platforms.add(a.platform);
    if (a.epoch_second > slot.latestTs) slot.latestTs = a.epoch_second;
  }
  const dailyWrongItems = [];
  for (const slot of dailyWrongMap.values()) {
    if (slot.count < 1) continue;
    const dk = `${slot.userId}\0${slot.day}`;
    const user = userMap.get(slot.userId);
    dailyWrongItems.push(
      makeEntry(user, groupMap, {
        value: slot.count,
        day: slot.day,
        platforms: sortPlatforms(slot.platforms),
        meta: { ac_count: dayAcSubsCount.get(dk) || 0 },
        _ts: slot.latestTs,
      }),
    );
  }

  // ------------------------------------------------------- 13. oneshot_streak
  const firstAcByUserEligible = new Map();
  for (const [k, firstAc] of allTimeFirstAc) {
    if (!inRangeEpoch(firstAc.epoch_second)) continue;
    if (!ATTEMPT_PLATFORMS.has(firstAc.platform)) continue;
    if (store._getStat(`${firstAc.userId}:${firstAc.platform}`, 'attempts_available') !== '1') continue;
    let list = firstAcByUserEligible.get(firstAc.userId);
    if (!list) {
      list = [];
      firstAcByUserEligible.set(firstAc.userId, list);
    }
    list.push({ k, row: firstAc });
  }
  const oneShotItems = [];
  for (const [uid, list] of firstAcByUserEligible) {
    list.sort((a, b) => a.row.epoch_second - b.row.epoch_second);
    const user = userMap.get(uid);
    let runLen = 0;
    let runStart = null;
    let runEnd = null;
    let runEndTs = 0;
    const flush = () => {
      if (runLen >= 1) {
        oneShotItems.push(
          makeEntry(user, groupMap, {
            value: runLen,
            day: runStart,
            end_day: runEnd,
            _ts: runEndTs,
          }),
        );
      }
      runLen = 0;
      runStart = null;
      runEnd = null;
      runEndTs = 0;
    };
    for (const { k, row } of list) {
      const prior = allTimeAttemptsByProb.get(k) || [];
      const isOneShot = prior.every((a) => a.epoch_second >= row.epoch_second);
      if (isOneShot) {
        if (runLen === 0) runStart = dayUtc8(row.epoch_second);
        runLen += 1;
        runEnd = dayUtc8(row.epoch_second);
        runEndTs = row.epoch_second;
      } else {
        flush();
      }
    }
    flush();
  }

  // ------------------------------------------------------- 14. repeat_ac
  const repeatAcMap = new Map();
  for (const s of subs) {
    const pk = `${s.userId}\0${s.platform}\0${s.problem_key}`;
    let slot = repeatAcMap.get(pk);
    if (!slot) {
      slot = { count: 0, latest: s };
      repeatAcMap.set(pk, slot);
    }
    slot.count += 1;
    if (s.epoch_second > slot.latest.epoch_second) slot.latest = s;
  }
  const repeatAcItems = [];
  for (const slot of repeatAcMap.values()) {
    if (slot.count < 2) continue;
    const user = userMap.get(slot.latest.userId);
    repeatAcItems.push(
      makeEntry(user, groupMap, {
        value: slot.count,
        day: dayUtc8(slot.latest.epoch_second),
        ...problemLinkFields(slot.latest),
        _ts: slot.latest.epoch_second,
      }),
    );
  }

  // ------------------------------------------------------- 15. midnight_owl & 16. early_bird
  const nightMap = new Map();
  const earlyMap = new Map();
  const bumpWindow = (map, row, isAc, pickLatest) => {
    const { day, hhmm } = utc8TimeParts(row.epoch_second);
    const dk = `${row.userId}\0${day}`;
    let slot = map.get(dk);
    if (!slot) {
      slot = {
        userId: row.userId,
        day,
        count: 0,
        acCount: 0,
        platforms: new Set(),
        edgeTs: row.epoch_second,
        edgeHhmm: hhmm,
      };
      map.set(dk, slot);
    }
    slot.count += 1;
    if (isAc) slot.acCount += 1;
    slot.platforms.add(row.platform);
    if (pickLatest ? row.epoch_second >= slot.edgeTs : row.epoch_second <= slot.edgeTs) {
      slot.edgeTs = row.epoch_second;
      slot.edgeHhmm = hhmm;
    }
  };
  const scanTimeWindows = (row, isAc) => {
    const { hour } = utc8TimeParts(row.epoch_second);
    if (hour >= 0 && hour < 5) bumpWindow(nightMap, row, isAc, true);
    else if (hour >= 5 && hour < 8) bumpWindow(earlyMap, row, isAc, false);
  };
  for (const s of subs) scanTimeWindows(s, true);
  for (const a of atts) scanTimeWindows(a, false);

  const midnightOwlItems = [...nightMap.values()].map((slot) =>
    makeEntry(userMap.get(slot.userId), groupMap, {
      value: slot.count,
      day: slot.day,
      time_label: slot.edgeHhmm,
      platforms: sortPlatforms(slot.platforms),
      meta: { ac_count: slot.acCount },
      _ts: slot.edgeTs,
    }),
  );
  const earlyBirdItems = [...earlyMap.values()].map((slot) =>
    makeEntry(userMap.get(slot.userId), groupMap, {
      value: slot.count,
      day: slot.day,
      time_label: slot.edgeHhmm,
      platforms: sortPlatforms(slot.platforms),
      meta: { ac_count: slot.acCount },
      _ts: slot.edgeTs,
    }),
  );

  // ------------------------------------------------------- 17. tle_master, 18. ce_slayer, 19. re_collector
  const tleMap = new Map();
  const ceMap = new Map();
  const reMap = new Map();
  for (const a of atts) {
    if (isTleVerdict(a.verdict)) {
      const pk = `${a.userId}\0${a.platform}\0${a.problem_key}`;
      let slot = tleMap.get(pk);
      if (!slot) {
        slot = { k: pk, count: 0, latest: a };
        tleMap.set(pk, slot);
      }
      slot.count += 1;
      if (a.epoch_second > slot.latest.epoch_second) slot.latest = a;
    }
    if (isCeVerdict(a.verdict)) {
      const day = dayUtc8(a.epoch_second);
      const dk = `${a.userId}\0${day}`;
      let slot = ceMap.get(dk);
      if (!slot) {
        slot = { userId: a.userId, day, count: 0, platforms: new Set(), latestTs: 0 };
        ceMap.set(dk, slot);
      }
      slot.count += 1;
      slot.platforms.add(a.platform);
      if (a.epoch_second > slot.latestTs) slot.latestTs = a.epoch_second;
    }
    if (isReVerdict(a.verdict)) {
      const pk = `${a.userId}\0${a.platform}\0${a.problem_key}`;
      let slot = reMap.get(pk);
      if (!slot) {
        slot = { k: pk, count: 0, latest: a };
        reMap.set(pk, slot);
      }
      slot.count += 1;
      if (a.epoch_second > slot.latest.epoch_second) slot.latest = a;
    }
  }

  const tleMasterItems = [...tleMap.values()].map((slot) =>
    makeEntry(userMap.get(slot.latest.userId), groupMap, {
      value: slot.count,
      day: dayUtc8(slot.latest.epoch_second),
      ...problemLinkFields(slot.latest),
      meta: { solved: allTimeFirstAc.has(slot.k) },
      _ts: slot.latest.epoch_second,
    }),
  );
  const ceSlayerItems = [...ceMap.values()].map((slot) =>
    makeEntry(userMap.get(slot.userId), groupMap, {
      value: slot.count,
      day: slot.day,
      platforms: sortPlatforms(slot.platforms),
      _ts: slot.latestTs,
    }),
  );
  const reCollectorItems = [...reMap.values()].map((slot) =>
    makeEntry(userMap.get(slot.latest.userId), groupMap, {
      value: slot.count,
      day: dayUtc8(slot.latest.epoch_second),
      ...problemLinkFields(slot.latest),
      meta: { solved: allTimeFirstAc.has(slot.k) },
      _ts: slot.latest.epoch_second,
    }),
  );

  // ------------------------------------------------------- 20..24: quality, discipline & mastery awards
  const rangeSpanDays = rawStart && rawEnd ? dayDiff(rawEnd, rawStart) + 1 : null;
  const minGradedSample = rangeSpanDays != null ? (rangeSpanDays <= 31 ? 5 : 15) : (rawPlat ? 10 : 30);
  const minSubsSample = rangeSpanDays != null ? (rangeSpanDays <= 31 ? 10 : 30) : (rawPlat ? 20 : 50);

  const normalizeLangFamily = (lang) => {
    const l = String(lang || '').trim();
    if (!l) return '';
    if (/c\+\+|g\+\+|cpp/i.test(l)) return 'C++';
    if (/^c(\s|$|\()/i.test(l) || (/gcc/i.test(l) && !/c\+\+/i.test(l))) return 'C';
    if (/python|pypy/i.test(l)) return 'Python';
    if (/java/i.test(l) && !/javascript/i.test(l)) return 'Java';
    if (/rust/i.test(l)) return 'Rust';
    if (/^go(\s|$|\d|\()/i.test(l)) return 'Go';
    return l;
  };

  // Per-user stats derived from in-range allTimeFirstAc
  const avgDiffByUser = new Map();
  const bluePlusByUser = new Map();
  const luoguTotalByUser = new Map();
  const totalAcByUser = new Map();
  const templateByUser = new Map();

  for (const firstAc of allTimeFirstAc.values()) {
    if (!inRangeEpoch(firstAc.epoch_second)) continue;
    const uid = firstAc.userId;
    totalAcByUser.set(uid, (totalAcByUser.get(uid) || 0) + 1);

    const diff = resolveDifficultyScore(firstAc, scheme, store);
    if (diff) {
      let slot = avgDiffByUser.get(uid);
      if (!slot) {
        slot = { sum: 0, count: 0, platforms: new Set(), latestTs: 0 };
        avgDiffByUser.set(uid, slot);
      }
      slot.sum += diff.score;
      slot.count += 1;
      slot.platforms.add(firstAc.platform);
      if (firstAc.epoch_second > slot.latestTs) slot.latestTs = firstAc.epoch_second;
    }

    if (firstAc.platform === 'luogu') {
      luoguTotalByUser.set(uid, (luoguTotalByUser.get(uid) || 0) + 1);
      const rawDiff = String(firstAc.difficulty ?? '').trim();
      const order =
        LUOGU_LABEL_TO_ORDER[rawDiff] ??
        (rawDiff !== '' && Number.isInteger(Number(rawDiff)) ? Number(rawDiff) : null);
      if (order != null && order >= 5) {
        let slot = bluePlusByUser.get(uid);
        if (!slot) {
          slot = { count: 0, purplePlus: 0, latest: firstAc };
          bluePlusByUser.set(uid, slot);
        }
        slot.count += 1;
        if (order >= 6) slot.purplePlus += 1;
        if (firstAc.epoch_second > slot.latest.epoch_second) slot.latest = firstAc;
      }
      if (/【模板】/.test(String(firstAc.problem_name || ''))) {
        let slot = templateByUser.get(uid);
        if (!slot) {
          slot = { count: 0, latest: firstAc };
          templateByUser.set(uid, slot);
        }
        slot.count += 1;
        if (firstAc.epoch_second > slot.latest.epoch_second) slot.latest = firstAc;
      }
    }
  }

  // Per-user morning discipline & dominant language purity from in-range subs + atts
  const morningByUser = new Map();
  const langByUser = new Map();
  const scanUserHabits = (row) => {
    const uid = row.userId;
    const { hour } = utc8TimeParts(row.epoch_second);
    let mSlot = morningByUser.get(uid);
    if (!mSlot) {
      mSlot = { total: 0, morning: 0, sleepZero: 0, platforms: new Set(), latestTs: 0 };
      morningByUser.set(uid, mSlot);
    }
    mSlot.total += 1;
    if (hour >= 8 && hour < 12) {
      mSlot.morning += 1;
      mSlot.platforms.add(row.platform);
    }
    if (hour >= 2 && hour < 7) mSlot.sleepZero += 1;
    if (row.epoch_second > mSlot.latestTs) mSlot.latestTs = row.epoch_second;

    const fam = normalizeLangFamily(row.language);
    if (fam) {
      let lSlot = langByUser.get(uid);
      if (!lSlot) {
        lSlot = { total: 0, counts: new Map(), platforms: new Set(), latestTs: 0 };
        langByUser.set(uid, lSlot);
      }
      lSlot.total += 1;
      lSlot.counts.set(fam, (lSlot.counts.get(fam) || 0) + 1);
      lSlot.platforms.add(row.platform);
      if (row.epoch_second > lSlot.latestTs) lSlot.latestTs = row.epoch_second;
    }
  };
  for (const s of subs) scanUserHabits(s);
  for (const a of atts) scanUserHabits(a);

  const avgDifficultyItems = [];
  for (const [uid, slot] of avgDiffByUser) {
    if (slot.count < minGradedSample) continue;
    const user = userMap.get(uid);
    avgDifficultyItems.push(
      makeEntry(user, groupMap, {
        value: Math.round(slot.sum / slot.count),
        platforms: sortPlatforms(slot.platforms),
        day: dayUtc8(slot.latestTs),
        meta: { graded_count: slot.count },
        _ts: slot.latestTs,
        _tie: slot.count,
      }),
    );
  }

  const bluePlusHunterItems = [];
  for (const [uid, slot] of bluePlusByUser) {
    if (slot.count < 1) continue;
    const luoguTotal = luoguTotalByUser.get(uid) || slot.count;
    const ratioPct = +((slot.count / luoguTotal) * 100).toFixed(1);
    const user = userMap.get(uid);
    bluePlusHunterItems.push(
      makeEntry(user, groupMap, {
        value: slot.count,
        day: dayUtc8(slot.latest.epoch_second),
        ...problemLinkFields(slot.latest),
        meta: {
          luogu_total: luoguTotal,
          ratio_pct: ratioPct,
          purple_plus: slot.purplePlus,
        },
        _ts: slot.latest.epoch_second,
        _tie: { ratio: ratioPct, purple: slot.purplePlus },
      }),
    );
  }

  const morningDisciplineItems = [];
  for (const [uid, slot] of morningByUser) {
    if (slot.total < minSubsSample || slot.morning < 1) continue;
    const pct = +((slot.morning / slot.total) * 100).toFixed(1);
    const user = userMap.get(uid);
    morningDisciplineItems.push(
      makeEntry(user, groupMap, {
        value: pct,
        platforms: sortPlatforms(slot.platforms),
        day: dayUtc8(slot.latestTs),
        meta: {
          part_count: slot.morning,
          total_count: slot.total,
          sleep_zero_count: slot.sleepZero,
        },
        _ts: slot.latestTs,
        _tie: slot.morning,
      }),
    );
  }

  const cppPurityItems = [];
  for (const [uid, slot] of langByUser) {
    if (slot.total < minSubsSample) continue;
    let bestLang = '';
    let bestCount = 0;
    for (const [fam, cnt] of slot.counts) {
      if (cnt > bestCount) {
        bestLang = fam;
        bestCount = cnt;
      }
    }
    if (!bestLang || bestCount < 1) continue;
    const pct = +((bestCount / slot.total) * 100).toFixed(2);
    const user = userMap.get(uid);
    cppPurityItems.push(
      makeEntry(user, groupMap, {
        value: pct,
        platforms: sortPlatforms(slot.platforms),
        day: dayUtc8(slot.latestTs),
        meta: {
          part_count: bestCount,
          total_count: slot.total,
          lang_name: bestLang,
        },
        _ts: slot.latestTs,
        _tie: bestCount,
      }),
    );
  }

  const templateMasterItems = [];
  for (const [uid, slot] of templateByUser) {
    if (slot.count < 1) continue;
    const totalAc = totalAcByUser.get(uid) || slot.count;
    const ratioPct = +((slot.count / totalAc) * 100).toFixed(1);
    const user = userMap.get(uid);
    templateMasterItems.push(
      makeEntry(user, groupMap, {
        value: slot.count,
        day: dayUtc8(slot.latest.epoch_second),
        ...problemLinkFields(slot.latest),
        meta: {
          total_ac: totalAc,
          ratio_pct: ratioPct,
        },
        _ts: slot.latest.epoch_second,
        _tie: ratioPct,
      }),
    );
  }

  // ------------------------------------------------------- Assemble 24 awards
  const awards = [
    { id: 'grit_solved', category: 'grit', entries: rankTop(gritSolvedItems, maxLimit) },
    { id: 'grit_unsolved', category: 'grit', entries: rankTop(gritUnsolvedItems, maxLimit) },
    { id: 'daily_best_ac', category: 'burst', entries: rankTop(dailyBestAcItems, maxLimit) },
    { id: 'daily_grinder', category: 'burst', entries: rankTop(dailyGrinderItems, maxLimit) },
    {
      id: 'hourly_blitz',
      category: 'burst',
      entries: rankTop(hourlyBlitzItems, maxLimit, (a, b) => (a._tie || 0) - (b._tie || 0)),
    },
    { id: 'weekly_king', category: 'burst', entries: rankTop(weeklyKingItems, maxLimit) },
    { id: 'streak_master', category: 'burst', entries: rankTop(streakMasterItems, maxLimit) },
    {
      id: 'hardest_problem',
      category: 'peak',
      entries: rankTop(hardestItems, maxLimit, (a, b) => (a._tie || 0) - (b._tie || 0)),
    },
    {
      id: 'avg_difficulty',
      category: 'peak',
      entries: rankTop(avgDifficultyItems, maxLimit, (a, b) => (b._tie || 0) - (a._tie || 0)),
    },
    {
      id: 'blue_plus_hunter',
      category: 'peak',
      entries: rankTop(bluePlusHunterItems, maxLimit, (a, b) => {
        if ((b._tie?.ratio || 0) !== (a._tie?.ratio || 0)) return (b._tie?.ratio || 0) - (a._tie?.ratio || 0);
        return (b._tie?.purple || 0) - (a._tie?.purple || 0);
      }),
    },
    { id: 'rating_peak', category: 'peak', entries: rankTop(ratingPeakItems, maxLimit) },
    { id: 'rating_surge', category: 'peak', entries: rankTop(ratingSurgeItems, maxLimit) },
    {
      id: 'long_comeback',
      category: 'grit',
      entries: rankTop(longComebackItems, maxLimit, (a, b) => {
        const ae = a._tie?.elapsed || 0;
        const be = b._tie?.elapsed || 0;
        if (be !== ae) return be - ae;
        return (b._tie?.wrong || 0) - (a._tie?.wrong || 0);
      }),
    },
    { id: 'daily_wrong_grit', category: 'grit', entries: rankTop(dailyWrongItems, maxLimit) },
    { id: 'oneshot_streak', category: 'precision', entries: rankTop(oneShotItems, maxLimit) },
    { id: 'repeat_ac', category: 'precision', entries: rankTop(repeatAcItems, maxLimit) },
    {
      id: 'template_master',
      category: 'precision',
      entries: rankTop(templateMasterItems, maxLimit, (a, b) => (b._tie || 0) - (a._tie || 0)),
    },
    {
      id: 'cpp_purity',
      category: 'precision',
      entries: rankTop(cppPurityItems, maxLimit, (a, b) => (b._tie || 0) - (a._tie || 0)),
    },
    { id: 'midnight_owl', category: 'fun', entries: rankTop(midnightOwlItems, maxLimit) },
    { id: 'early_bird', category: 'fun', entries: rankTop(earlyBirdItems, maxLimit) },
    {
      id: 'morning_discipline',
      category: 'fun',
      entries: rankTop(morningDisciplineItems, maxLimit, (a, b) => (b._tie || 0) - (a._tie || 0)),
    },
    { id: 'tle_master', category: 'fun', entries: rankTop(tleMasterItems, maxLimit) },
    { id: 'ce_slayer', category: 'fun', entries: rankTop(ceSlayerItems, maxLimit) },
    { id: 're_collector', category: 'fun', entries: rankTop(reCollectorItems, maxLimit) },
  ];

  // ------------------------------------------------------- Medal table
  const medalMap = new Map();
  for (const award of awards) {
    for (const entry of award.entries) {
      let row = medalMap.get(entry.user_id);
      if (!row) {
        row = {
          user_id: entry.user_id,
          user_name: entry.user_name,
          group_name: entry.group_name,
          gold: 0,
          silver: 0,
          bronze: 0,
          medals: 0,
          top10: 0,
          _hl: new Map(),
        };
        medalMap.set(entry.user_id, row);
      }
      row.top10 += 1;
      if (entry.rank === 1) row.gold += 1;
      else if (entry.rank === 2) row.silver += 1;
      else if (entry.rank === 3) row.bronze += 1;
      if (entry.rank <= 3) {
        const hk = `${award.id}\0${entry.rank}`;
        const prev = row._hl.get(hk);
        if (prev) prev.count += 1;
        else row._hl.set(hk, { award_id: award.id, rank: entry.rank, count: 1 });
      }
    }
  }

  const medalTable = [...medalMap.values()]
    .map((row) => {
      const highlights = [...row._hl.values()].sort(
        (a, b) => a.rank - b.rank || b.count - a.count || a.award_id.localeCompare(b.award_id),
      );
      return {
        user_id: row.user_id,
        user_name: row.user_name,
        group_name: row.group_name,
        gold: row.gold,
        silver: row.silver,
        bronze: row.bronze,
        medals: row.gold + row.silver + row.bronze,
        top10: row.top10,
        highlights,
      };
    })
    .sort((a, b) => {
      if (b.gold !== a.gold) return b.gold - a.gold;
      if (b.silver !== a.silver) return b.silver - a.silver;
      if (b.bronze !== a.bronze) return b.bronze - a.bronze;
      if (b.top10 !== a.top10) return b.top10 - a.top10;
      return String(a.user_name || '').localeCompare(String(b.user_name || ''), 'zh-CN');
    })
    .map((row, idx) => ({ rank: idx + 1, ...row }));

  return {
    generated_at: nowEpoch(),
    start_day: rawStart,
    end_day: rawEnd,
    group_id: rawGroup,
    platform: rawPlat,
    limit: maxLimit,
    difficulty_scheme: scheme,
    total_awards: awards.length,
    medal_table: medalTable,
    awards,
  };
}
