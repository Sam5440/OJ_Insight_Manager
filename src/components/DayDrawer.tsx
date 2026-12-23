import { useEffect } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { PLATFORM_META } from '../lib/platforms';
import type { DayDetail } from '../types';

export default function DayDrawer({ detail, loading, onClose }: { detail: DayDetail | null; loading: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!detail && !loading) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [detail, loading, onClose]);

  if (!detail && !loading) return null;
  return (
    <div className="drawer-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={detail?.day ? `${detail.day} 当日明细` : '当日明细'}>
        <div className="drawer-head">
          <div><small>DAY DETAIL</small><h3>{detail?.day || '读取中…'}</h3></div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭"><X size={18} /></button>
        </div>
        {loading && <div className="loading-block">正在读取本地记录…</div>}
        {detail && <>
          {detail.aggregates.map((a, i) => (
            <div className="aggregate-note" key={`${a.platform}-${i}`}>
              <strong>{PLATFORM_META[a.platform].name}</strong>
              <span>{a.count} · {a.note}</span>
            </div>
          ))}
          <div className="submission-list">
            {detail.items.length === 0 && detail.aggregates.length === 0 && <div className="empty">这一天没有可显示的记录。</div>}
            {detail.items.map((item) => {
              const title = item.problem_id || item.problem_name;
              const showSub = !!item.problem_id && !!item.problem_name && item.problem_id !== item.problem_name;
              return (
                <article key={`${item.platform}-${item.submission_id}`}>
                  <span className="oj-badge" style={{ borderColor: PLATFORM_META[item.platform].accent, color: PLATFORM_META[item.platform].accent }}>{PLATFORM_META[item.platform].short}</span>
                  <div className="submission-main">
                    <strong>{title}</strong>
                    {showSub && <span>{item.problem_name}</span>}
                    <small>{new Date(item.epoch_second * 1000).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })}{item.difficulty ? ` · ${item.difficulty}` : ''}{item.language ? ` · ${item.language}` : ''}</small>
                  </div>
                  {item.problem_url && <a href={item.problem_url} target="_blank" rel="noreferrer" aria-label={`打开题目 ${title}`}><ExternalLink size={16} /></a>}
                </article>
              );
            })}
          </div>
        </>}
      </aside>
    </div>
  );
}
