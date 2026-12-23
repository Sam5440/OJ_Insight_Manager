import { EmptyState, Skeleton } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { getPlatformName } from '@/lib/platforms';
import { preferredRecordUrl } from '@/lib/submissions';
import { ActivityRecord } from './SubmissionPrimitives';
import DrawerShell from './DrawerShell';
import type { DayDetail } from '@/types';

export default function DayDrawer({
  detail,
  loading,
  onClose,
}: {
  detail: DayDetail | null;
  loading: boolean;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  return (
    <DrawerShell
      open={!!detail || loading}
      eyebrow={t('dash.dayDetail.eyebrow')}
      title={detail?.day || t('common.loading')}
      onClose={onClose}
    >
      {loading && (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-5/6" />
        </div>
      )}
      {detail && (
        <div className="flex flex-col gap-3">
          {detail.aggregates.map((item, index) => (
            <div
              key={`${item.platform}-${index}`}
              className="flex flex-col gap-1 rounded-[var(--radius-sm)] border border-[var(--warn-border)] bg-[var(--warn-bg)] p-3 text-xs"
            >
              <strong className="font-semibold text-foreground">
                {getPlatformName(item.platform, locale)}
              </strong>
              <span className="text-muted-foreground">
                {item.count} · {item.note}
              </span>
            </div>
          ))}

          {detail.items.length === 0 && detail.aggregates.length === 0 ? (
            <EmptyState icon="inbox" size="md" title={t('dash.dayDetail.empty')} />
          ) : (
            <div className="flex flex-col gap-2">
              {detail.items.map((item) => (
                <ActivityRecord
                  key={`${item.platform}-${item.submission_id}`}
                  platform={item.platform}
                  problemId={item.problem_id}
                  problemName={item.problem_name}
                  problemUrl={preferredRecordUrl(item)}
                  epochSecond={item.epoch_second}
                  difficulty={item.difficulty}
                  language={item.language}
                  detail={new Date((item.epoch_second + 8 * 3600) * 1000).toISOString().slice(11, 16)}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </DrawerShell>
  );
}
