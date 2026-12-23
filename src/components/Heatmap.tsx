import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n';
import type { DailyPoint } from '@/types';

interface Props {
  startDay: string;
  endDay: string;
  daily: DailyPoint[];
  onDay?: (day: string) => void;
  selectedDay?: string | null;
}

const CELL = 12;
const GAP = 4;
const STEP = CELL + GAP;
const WEEKDAY_W = 32;
const LEVEL_VARS = ['var(--heat-0)', 'var(--heat-1)', 'var(--heat-2)', 'var(--heat-3)', 'var(--heat-4)'];
const MAX_DAYS_WINDOW = 732; // Cap DOM rendering on `total` (2000..today) to keep scroll/paint instant

function utc(day: string) {
  return new Date(`${day}T00:00:00Z`);
}

function addUtcDays(day: string, delta: number) {
  const d = utc(day);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function makeDays(startDay: string, endDay: string, data: Map<string, number>) {
  const start = utc(startDay);
  const end = utc(endDay);
  const gridStart = new Date(start);
  gridStart.setUTCDate(gridStart.getUTCDate() - gridStart.getUTCDay());
  const out: Array<{ day: string; dow: number; week: number; count: number }> = [];
  for (const d = new Date(gridStart); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const day = d.toISOString().slice(0, 10);
    if (day < startDay || day > endDay) continue;
    const diff = Math.floor((d.getTime() - gridStart.getTime()) / 86400000);
    out.push({ day, dow: d.getUTCDay(), week: Math.floor(diff / 7), count: data.get(day) || 0 });
  }
  return out;
}

/**
 * Activity Heatmap on 4px grid (cell 12px + gap 4px = 16px step).
 * Uses a single delegated hover/focus tooltip instead of mounting thousands of Tooltip trees.
 * Sticky weekday labels stay visible while scrolling, and view auto-scrolls to latest dates.
 */
export default function Heatmap({ startDay, endDay, daily, onDay, selectedDay: selectedDayProp }: Props) {
  const { t, formatMonthShort, formatWeekdayShort } = useI18n();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{ day: string; count: number; x: number; y: number } | null>(null);
  const [showFullHistory, setShowFullHistory] = useState(false);

  const effectiveStart = useMemo(() => {
    const span = Math.floor((utc(endDay).getTime() - utc(startDay).getTime()) / 86400000);
    if (!showFullHistory && span > MAX_DAYS_WINDOW) {
      return addUtcDays(endDay, -MAX_DAYS_WINDOW);
    }
    return startDay;
  }, [startDay, endDay, showFullHistory]);

  const isTruncated = effectiveStart !== startDay;
  const canExpand = useMemo(() => {
    const span = Math.floor((utc(endDay).getTime() - utc(startDay).getTime()) / 86400000);
    return span > MAX_DAYS_WINDOW;
  }, [startDay, endDay]);

  const map = useMemo(() => new Map(daily.map((x) => [x.day, x.count])), [daily]);
  const days = useMemo(() => makeDays(effectiveStart, endDay, map), [effectiveStart, endDay, map]);

  const { weeks, max } = useMemo(() => {
    let w = 1;
    let m = 1;
    for (const d of days) {
      if (d.week + 1 > w) w = d.week + 1;
      if (d.count > m) m = d.count;
    }
    return { weeks: w, max: m };
  }, [days]);

  const lvl = (n: number) => (!n ? 0 : n / max <= 0.2 ? 1 : n / max <= 0.45 ? 2 : n / max <= 0.72 ? 3 : 4);

  const months = useMemo(() => {
    const seen = new Set<string>();
    const raw: Array<{ label: string; week: number }> = [];
    for (const d of days) {
      const key = d.day.slice(0, 7);
      if (!seen.has(key)) {
        seen.add(key);
        raw.push({ label: formatMonthShort(Number(d.day.slice(5, 7))), week: d.week });
      }
    }
    const out: Array<{ label: string; week: number }> = [];
    for (let i = 0; i < raw.length; i++) {
      const cur = raw[i];
      const next = raw[i + 1];
      if (next && (next.week - cur.week) * STEP < 32) continue;
      out.push(cur);
    }
    return out;
  }, [days, formatMonthShort]);

  // Auto-scroll to latest dates on overflowed viewports (phones / foldables)
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (el.scrollWidth > el.clientWidth) {
      el.scrollLeft = el.scrollWidth - el.clientWidth;
    }
  }, [effectiveStart, endDay, weeks]);

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <div
        ref={scrollRef}
        className="heatmap-scroll relative overflow-x-auto pb-2"
        onMouseLeave={() => setHoverInfo(null)}
        onScroll={() => { if (hoverInfo) setHoverInfo(null); }}
      >
        <div className="relative" style={{ width: WEEKDAY_W + weeks * STEP + 8 }}>
          <div className="relative h-5 font-mono text-[0.6875rem] text-subtle" style={{ marginLeft: WEEKDAY_W }}>
            {months.map((m) => (
              <span
                key={`${m.label}-${m.week}`}
                className="absolute top-0 whitespace-nowrap"
                style={{ left: m.week * STEP }}
              >
                {m.label}
              </span>
            ))}
          </div>

          <div className="flex items-start">
            <div
              className="sticky left-0 z-10 shrink-0 bg-card pr-1 font-mono text-[0.6875rem] text-subtle"
              style={{ width: WEEKDAY_W, height: 7 * STEP }}
            >
              {[1, 3, 5].map((dow) => (
                <span
                  key={dow}
                  className="absolute left-0 leading-none"
                  style={{ top: dow * STEP + 1 }}
                >
                  {formatWeekdayShort(dow)}
                </span>
              ))}
            </div>

            <div className="relative" style={{ width: weeks * STEP, height: 7 * STEP }}>
              {days.map((d) => {
                const level = lvl(d.count);
                const selected = selectedDayProp === d.day;
                const x = d.week * STEP;
                const y = d.dow * STEP;
                return (
                  <button
                    key={d.day}
                    type="button"
                    aria-label={`${d.day}: ${d.count}`}
                    onMouseEnter={() => setHoverInfo({ day: d.day, count: d.count, x, y })}
                    onFocus={() => setHoverInfo({ day: d.day, count: d.count, x, y })}
                    onBlur={() => setHoverInfo((cur) => (cur?.day === d.day ? null : cur))}
                    onClick={() => onDay?.(d.day)}
                    className="absolute rounded-[3px] border border-transparent transition-transform duration-100 hover:z-10 hover:scale-125 focus-visible:z-10 cursor-pointer"
                    style={{
                      left: x,
                      top: y,
                      width: CELL,
                      height: CELL,
                      backgroundColor: LEVEL_VARS[level],
                      borderColor: selected ? 'var(--ink)' : 'transparent',
                    }}
                  />
                );
              })}

              {hoverInfo && (
                <div
                  role="tooltip"
                  className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-[var(--radius-sm)] bg-primary px-2 py-1 font-mono text-[0.6875rem] tabular-nums text-primary-foreground shadow-[var(--shadow-md)]"
                  style={{
                    left: Math.max(56, Math.min(weeks * STEP - 56, hoverInfo.x + CELL / 2)),
                    top: Math.max(24, hoverInfo.y - 6),
                  }}
                >
                  {hoverInfo.day} · {hoverInfo.count} {t('common.itemsUnit')}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[0.6875rem] text-subtle">
        {canExpand ? (
          <button
            type="button"
            onClick={() => setShowFullHistory((v) => !v)}
            className="rounded-[var(--radius-xs)] px-1.5 py-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors cursor-pointer"
          >
            {isTruncated ? `${effectiveStart} ~ ${endDay} · 展开全部` : '仅看近 2 年'}
          </button>
        ) : <span />}
        <div className="flex items-center gap-1.5">
          <span>{t('common.less')}</span>
          {LEVEL_VARS.map((bg, i) => (
            <i
              key={i}
              className="inline-block h-3 w-3 rounded-[3px]"
              style={{ backgroundColor: bg }}
              aria-hidden="true"
            />
          ))}
          <span>{t('common.moreLegend')}</span>
        </div>
      </div>
    </div>
  );
}
