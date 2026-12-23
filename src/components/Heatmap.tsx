import { useMemo, useState } from 'react';
import { Tooltip } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import type { DailyPoint } from '@/types';

interface Props {
  startDay: string;
  endDay: string;
  daily: DailyPoint[];
  onDay?: (day: string) => void;
}

const CELL = 12;
const GAP = 4;
const STEP = CELL + GAP;
const LEVEL_VARS = ['var(--heat-0)', 'var(--heat-1)', 'var(--heat-2)', 'var(--heat-3)', 'var(--heat-4)'];

function utc(day: string) {
  return new Date(`${day}T00:00:00Z`);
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
 * Uses Base UI Tooltip so hints work on hover, keyboard focus, AND touch tap (vibedesign No.009).
 */
export default function Heatmap({ startDay, endDay, daily, onDay }: Props) {
  const { t, formatMonthShort, formatWeekdayShort } = useI18n();
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const map = useMemo(() => new Map(daily.map((x) => [x.day, x.count])), [daily]);
  const days = useMemo(() => makeDays(startDay, endDay, map), [startDay, endDay, map]);
  const weeks = Math.max(1, ...days.map((d) => d.week + 1));
  const max = Math.max(1, ...days.map((d) => d.count));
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

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <div className="heatmap-scroll overflow-x-auto pb-2">
        <div className="relative" style={{ width: 36 + weeks * STEP + 8 }}>
          <div className="relative h-5 font-mono text-[0.6875rem] text-subtle">
            {months.map((m, i) => (
              <span
                key={`${m.label}-${i}`}
                className="absolute top-0 whitespace-nowrap"
                style={{ left: 36 + m.week * STEP }}
              >
                {m.label}
              </span>
            ))}
          </div>

          <div className="flex items-start">
            <div className="relative w-9 shrink-0 font-mono text-[0.6875rem] text-subtle" style={{ height: 7 * STEP }}>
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
                return (
                  <Tooltip
                    key={d.day}
                    content={
                      <span className="font-mono tabular-nums">
                        {d.day} · {d.count} {t('common.itemsUnit')}
                      </span>
                    }
                  >
                    <button
                      type="button"
                      aria-label={`${d.day}: ${d.count}`}
                      onClick={() => {
                        setSelectedDay(d.day);
                        onDay?.(d.day);
                      }}
                      className="absolute rounded-[3px] border border-transparent transition-transform duration-100 hover:scale-125 focus-visible:z-10 cursor-pointer"
                      style={{
                        left: d.week * STEP,
                        top: d.dow * STEP,
                        width: CELL,
                        height: CELL,
                        backgroundColor: LEVEL_VARS[level],
                        borderColor: selectedDay === d.day ? 'var(--ink)' : 'transparent',
                      }}
                    />
                  </Tooltip>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end gap-1.5 font-mono text-[0.6875rem] text-subtle">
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
  );
}
