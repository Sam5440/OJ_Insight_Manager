import { useMemo } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { PERIODS, insightPresets, isDayStr, periodSpan, shiftAnchor, spanLabel, type InsightRange } from '../lib/range';
import { today } from '../lib/date';
import type { CardPeriod } from '../types';

type RangeBase = 'period' | 'range';

/** Shared cycle/custom-range filter. State (hash, saving, data fetch) stays with the page. */
export default function ProgressRangeControls({ base, period, anchor, rangeSel, draftStart, draftEnd, rangeLabel, atCurrent, onPeriod, onAnchor, onRange, onDraftStart, onDraftEnd, onInvalid }: {
  base: RangeBase;
  period: CardPeriod;
  anchor: string;
  rangeSel: InsightRange;
  draftStart: string;
  draftEnd: string;
  rangeLabel?: string;
  atCurrent?: boolean;
  onPeriod: (period: CardPeriod) => void;
  onAnchor: (anchor: string) => void;
  onRange: (range: InsightRange) => void;
  onDraftStart: (day: string) => void;
  onDraftEnd: (day: string) => void;
  onInvalid?: (message: string) => void;
}) {
  const presets = useMemo(insightPresets, []);
  const span = base === 'period' && period !== 'total' ? periodSpan(period, anchor) : null;
  const canAdvance = atCurrent ?? (!span || span.end >= today());
  const applyCustom = () => {
    if (!isDayStr(draftStart) || !isDayStr(draftEnd) || draftStart > draftEnd) {
      onInvalid?.('请填写合法的起止日期（开始不能晚于结束）');
      return;
    }
    onRange({ key: 'custom', start: draftStart, end: draftEnd });
  };
  return <>
    <div className={`insight-filter-block${base !== 'period' ? ' inactive' : ''}`}>
      <div className="insight-filter-head"><span className="insight-filter-label">1 · 周期进度</span><span className={`filter-status-tag${base === 'period' ? ' active' : ''}`}>{base === 'period' ? '当前生效' : '点击切换'}</span></div>
      <div className="insight-filter-line">
        <div className="segmented seg-inline" role="group" aria-label="统计周期">{PERIODS.map((item) => <button type="button" key={item.value} aria-pressed={base === 'period' && period === item.value} className={base === 'period' && period === item.value ? 'active' : base === 'range' && period === item.value ? 'preset' : ''} onClick={() => onPeriod(item.value)}>{item.label}进度</button>)}</div>
        {base === 'period' && period !== 'total' && <div className="range-nav"><button type="button" className="nav-arrow" aria-label="上一周期" title="查看上一周期" onClick={() => onAnchor(shiftAnchor(period, anchor, -1))}><ChevronLeft size={15} /></button><small title={spanLabel(span)}>{rangeLabel || spanLabel(span)}</small><button type="button" className="nav-arrow" aria-label="下一周期" title="查看下一周期" disabled={canAdvance} onClick={() => onAnchor(shiftAnchor(period, anchor, 1))}><ChevronRight size={15} /></button>{!canAdvance && <button type="button" className="nav-today" title="回到当前周期" onClick={() => onAnchor(today())}>今天</button>}</div>}
      </div>
    </div>
    <div className={`insight-filter-block${base !== 'range' ? ' inactive' : ''}`}>
      <div className="insight-filter-head"><span className="insight-filter-label">2 · 区间进度</span><span className={`filter-status-tag${base === 'range' ? ' active' : ''}`}>{base === 'range' ? '当前生效' : '点击切换'}</span></div>
      <div className="insight-filter-line">
        <div className="segmented seg-inline range-presets" role="group" aria-label="统计区间预设">{presets.map((item) => <button type="button" key={item.key} aria-pressed={base === 'range' && rangeSel.key === item.key} className={base === 'range' && rangeSel.key === item.key ? 'active' : base === 'period' && rangeSel.key === item.key ? 'preset' : ''} title={item.hint} onClick={() => onRange(item)}>{item.label}</button>)}<button type="button" aria-pressed={base === 'range' && rangeSel.key === 'custom'} className={base === 'range' && rangeSel.key === 'custom' ? 'active' : base === 'period' && rangeSel.key === 'custom' ? 'preset' : ''} onClick={applyCustom}>自定义</button></div>
        <div className="range-row"><input type="date" aria-label="开始日期" value={draftStart} max={draftEnd || undefined} onChange={(event) => onDraftStart(event.target.value)} onBlur={applyCustom} /><span>—</span><input type="date" aria-label="结束日期" value={draftEnd} min={draftStart || undefined} onChange={(event) => onDraftEnd(event.target.value)} onBlur={applyCustom} /></div>
      </div>
    </div>
  </>;
}
