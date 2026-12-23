import { useEffect, useState } from 'react';
import {
  Card,
  CardHeader,
  CardTitleGroup,
  InlineNotice,
  LinkIcon,
  ShieldCheckIcon,
  Skeleton,
} from '@/components/ui';
import { api } from '@/lib/api';
import { LanguageSwitcher, useI18n } from '@/lib/i18n';
import { ThemeSwitcher, useTheme } from '@/lib/theme';
import { countCellValue, DifficultyDistribution, LeaderboardList, PlatformSummaryList, StatCards } from './AnalyticsPrimitives';
import Heatmap from './Heatmap';
import { BrandMark } from './Sidebar';
import type { ShareView } from '@/types';

/** Public read-only Share Page — reuses shared AnalyticsPrimitives (no duplicate Histogram/LeaderTable) */
export default function SharePage({ token }: { token: string }) {
  const { t, formatNumber, formatDateTime } = useI18n();
  const [view, setView] = useState<ShareView | null>(null);
  const [error, setError] = useState('');
  const [theme, setTheme] = useTheme();

  useEffect(() => {
    let alive = true;
    api.share(token)
      .then((d) => { if (alive) setView(d); })
      .catch((e) => { if (alive) setError(String((e as Error)?.message || e)); });
    return () => { alive = false; };
  }, [token]);

  return (
    <div className="mx-auto flex min-h-dvh max-w-6xl flex-col gap-4 p-4 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="font-mono text-[0.6875rem] font-medium uppercase tracking-wider text-subtle">
            {t('share.eyebrow')}
          </span>
          <h1 className="text-2xl font-bold leading-tight text-foreground">
            {view
              ? (view.type === 'user'
                  ? t('share.userTitle', { name: view.name })
                  : t('share.groupTitle', { name: view.name }))
              : t('share.title')}
          </h1>
          <p className="text-xs text-muted-foreground">{t('share.subtitle')}</p>
        </div>
        <div className="flex items-center gap-2">
          <LanguageSwitcher compact />
          <ThemeSwitcher theme={theme} onChange={setTheme} compact />
          <BrandMark />
        </div>
      </header>

      {error && <InlineNotice tone="error">{error}</InlineNotice>}

      {!view && !error && (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-36 w-full rounded-[var(--radius-lg)]" />
          <Skeleton className="h-48 w-full rounded-[var(--radius-lg)]" />
        </div>
      )}

      {view?.type === 'user' && view.snapshot && (
        <>
          <Card>
            <CardHeader>
              <CardTitleGroup eyebrow="OVERVIEW" title={t('dash.career')} />
              <span className="font-mono text-xs text-subtle">
                {t('share.totalSolved', {
                  n: formatNumber(view.total_solved ?? 0),
                  t: formatDateTime(view.generated_at),
                })}
              </span>
            </CardHeader>
            <StatCards stats={view.snapshot.career} />
            <div className="pt-2">
              <div className="mb-3 font-mono text-[0.6875rem] font-medium uppercase tracking-wider text-subtle">
                {t('dash.last365')}
              </div>
              <StatCards stats={view.snapshot.stats} />
            </div>
          </Card>

          <Card>
            <CardHeader>
              <CardTitleGroup
                eyebrow={`ACTIVITY · ${view.range?.start} — ${view.range?.end}`}
                title={t('share.heatmapTitle')}
              />
            </CardHeader>
            <Heatmap
              startDay={view.range!.start}
              endDay={view.range!.end}
              daily={view.snapshot.daily}
            />
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitleGroup eyebrow="PLATFORMS" title={t('dash.platforms')} />
              </CardHeader>
              <PlatformSummaryList
                rows={view.snapshot.platforms.filter((x) => (x.solved ?? 0) > 0 || x.cached_records > 0)}
              />
            </Card>
            <Card>
              <CardHeader>
                <CardTitleGroup eyebrow="DIFFICULTY" title={t('dash.difficulty')} />
              </CardHeader>
              <DifficultyDistribution data={view.snapshot.difficulty} />
            </Card>
          </div>
        </>
      )}

      {view?.type === 'group' && view.board && (
        <Card>
          <CardHeader>
            <CardTitleGroup eyebrow="WEEKLY LEADERBOARD" title={t('share.weeklyTitle')} />
            <span className="font-mono text-xs text-subtle">
              {t('share.range', { s: view.board.ranges.cur?.[0] ?? '', e: view.board.ranges.cur?.[1] ?? '' })}
            </span>
          </CardHeader>
          <LeaderboardList
            rows={view.board.rows}
            mode="period"
            getCell={countCellValue}
            empty={t('share.emptyBoard')}
            compact
          />
        </Card>
      )}

      <footer className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-xs text-subtle">
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheckIcon size={14} trigger="none" />
          <span>{t('share.footer')}</span>
        </span>
        <a
          href="#/"
          target="_top"
          rel="noreferrer"
          data-kubai-trigger=""
          className="inline-flex items-center gap-1.5 font-medium text-foreground hover:underline underline-offset-4"
        >
          <LinkIcon size={14} trigger="parent" />
          <span>{t('share.visitApp')}</span>
        </a>
      </footer>
    </div>
  );
}
