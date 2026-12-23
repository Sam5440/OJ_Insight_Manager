import { PLATFORM_META } from '../lib/platforms';
import { ActivityRecord } from './SubmissionPrimitives';
import DrawerShell from './DrawerShell';
import type { DayDetail } from '../types';

export default function DayDrawer({ detail, loading, onClose }: { detail: DayDetail | null; loading: boolean; onClose: () => void }) {
  return <DrawerShell open={!!detail || loading} eyebrow="DAY DETAIL" title={detail?.day || '读取中…'} onClose={onClose}>
    {loading && <div className="loading-block">正在读取本地记录…</div>}
    {detail && <>
      {detail.aggregates.map((item, index) => <div className="aggregate-note" key={`${item.platform}-${index}`}><strong>{PLATFORM_META[item.platform].name}</strong><span>{item.count} · {item.note}</span></div>)}
      <div className="submission-list">{detail.items.length === 0 && detail.aggregates.length === 0 && <div className="empty">这一天没有可显示的记录。</div>}
        {detail.items.map((item) => <ActivityRecord key={`${item.platform}-${item.submission_id}`} platform={item.platform} problemId={item.problem_id} problemName={item.problem_name} problemUrl={item.problem_url} epochSecond={item.epoch_second} difficulty={item.difficulty} language={item.language} detail={new Date((item.epoch_second + 8 * 3600) * 1000).toISOString().slice(11, 16)} />)}
      </div>
    </>}
  </DrawerShell>;
}
