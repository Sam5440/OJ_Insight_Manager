import { useEffect, useRef } from 'react';
import { EmptyState, InlineNotice, Skeleton } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { getPlatformName } from '@/lib/platforms';
import { formatSubmissionClock, preferredRecordUrl } from '@/lib/submissions';
import { ActivityRecord } from './SubmissionPrimitives';
import DrawerShell from './DrawerShell';
import type { DayDetail } from '@/types';

export default function DayDrawer({
  detail,
  loading,
  error,
  aboveModal = false,
  onClose,
}: {
  detail: DayDetail | null;
  loading: boolean;
  error?: string | null;
  aboveModal?: boolean;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const lastDetailRef = useRef<DayDetail | null>(null);
  if (detail) lastDetailRef.current = detail;
  const open = !!detail || loading || !!error;
  const shown = detail ?? (open ? null : lastDetailRef.current);

  useEffect(() => {
    if (!open) {
      const id = window.setTimeout(() => { lastDetailRef.current = null; }, 320);
      return () => window.clearTimeout(id);
    }
  }, [open]);

  return (
    <DrawerShell
      open={open}
      eyebrow={t('dash.dayDetail.eyebrow')}
      title={shown?.day || (loading ? t('common.loading') : '—')}
      subtitle={shown ? `${shown.items.length} ${t('common.itemsUnit')}` : undefined}
      aboveModal={aboveModal}
      onClose={onClose}
    >
      {loading && (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-5/6" />
        </div>
      )}
      {!loading && error && (
        <InlineNotice tone="error">{error}</InlineNotice>
      )}
      {!loading && !error && shown && (
        <div className="flex flex-col gap-3">
          {shown.aggregates.map((item, index) => (
            <InlineNotice key={`${item.platform}-${item.note}-${index}`} tone="warning">
              <strong className="font-semibold text-foreground mr-1.5">
                {getPlatformName(item.platform, locale)}
              </strong>
              <span className="text-muted-foreground">
                {item.count} {t('common.itemsUnit')} · {item.note}
              </span>
            </InlineNotice>
          ))}

          {shown.items.length === 0 && shown.aggregates.length === 0 ? (
            <EmptyState icon="inbox" size="md" title={t('dash.dayDetail.empty')} />
          ) : (
            <div className="flex flex-col gap-2">
              {shown.items.map((item) => (
                <ActivityRecord
                  key={`${item.platform}-${item.submission_id}`}
                  platform={item.platform}
                  problemId={item.problem_id}
                  problemName={item.problem_name}
                  problemUrl={preferredRecordUrl(item)}
                  difficulty={item.difficulty}
                  language={item.language}
                  detail={formatSubmissionClock(item.epoch_second)}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </DrawerShell>
  );
}
