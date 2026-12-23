import { useCallback, useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  CardTitleGroup,
  ChevronRightIcon,
  EmptyState,
  InlineNotice,
  NetworkIcon,
  Progress,
} from '@/components/ui';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { getPlatformName, PLATFORM_META, PLATFORM_ORDER } from '@/lib/platforms';
import { cn } from '@/lib/utils';
import { PlatformBadge } from './SubmissionPrimitives';
import type { MonitorData, MonitorEntry, MonitorRecent } from '@/types';

function useFmt() {
  const { locale } = useI18n();
  return {
    time: (ts: number | null | undefined) =>
      ts ? new Date(ts).toLocaleTimeString(locale, { hour12: false }) : '—',
    full: (ts: number | null | undefined) =>
      ts
        ? new Date(ts).toLocaleString(locale, {
            hour12: false,
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })
        : '—',
  };
}

/**
 * Monitor Board:
 * - Pauses 2s polling when tab is hidden (`document.hidden`)
 * - Isolates 250ms countdown ticker inside `GateStrip` to eliminate full-page 4fps re-renders
 */
export default function MonitorBoard() {
  const { t } = useI18n();
  const fmt = useFmt();
  const [data, setData] = useState<MonitorData | null>(null);
  const [error, setError] = useState('');
  const [hidden, setHidden] = useState(() => (typeof document !== 'undefined' ? document.hidden : false));

  const load = useCallback(async () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    try {
      setData(await api.monitor());
      setError('');
    } catch (e) {
      setError(String((e as Error)?.message || e));
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => { void load(); }, 2000);
    const onVis = () => {
      setHidden(document.hidden);
      if (!document.hidden) void load();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [load]);

  const proxyText = !data?.proxy || data.proxy.mode === 'direct'
    ? t('monitor.direct')
    : `${data.proxy.mode}://${data.proxy.username ? `${data.proxy.username}@` : ''}${data.proxy.host}:${data.proxy.port}`;

  return (
    <div className="flex flex-col gap-4 min-w-0">
      <Card>
        <CardHeader>
          <CardTitleGroup
            eyebrow={t('monitor.eyebrow')}
            title={t('monitor.title')}
            description={t('monitor.desc')}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="gap-1.5 font-mono">
              <NetworkIcon size={12} trigger="none" />
              <span>{t('monitor.proxy')} {proxyText}</span>
            </Badge>
            <span className="font-mono text-[0.6875rem] text-subtle">
              {hidden
                ? t('monitor.paused')
                : data
                  ? t('monitor.polledAt', { t: fmt.time(data.generatedAt) })
                  : t('common.loading')}
            </span>
          </div>
        </CardHeader>

        {error && <InlineNotice tone="error">{error}</InlineNotice>}
        <GateStrip hosts={data?.hosts || []} />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          {PLATFORM_ORDER.map((p) => {
            const col = data?.platforms.find((x) => x.platform === p);
            const entries = (col?.entries || [])
              .slice()
              .sort((a, b) => (b.kind === 'active' ? 1 : 0) - (a.kind === 'active' ? 1 : 0));
            return (
              <div
                key={p}
                className="flex min-w-0 flex-col gap-2 rounded-[var(--radius-md)] border border-border bg-surface/60 p-3"
              >
                <header className="flex items-center gap-2 border-b border-border-soft pb-2">
                  <span className="oj-dot" style={{ background: PLATFORM_META[p].accent }} />
                  <strong className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground">
                    {PLATFORM_META[p].short}
                  </strong>
                  <span className="font-mono text-[0.6875rem] tabular-nums text-subtle">
                    {entries.length} {t('common.usersUnit')}
                  </span>
                </header>
                <div className="flex flex-col gap-2">
                  {entries.map((e, i) => (
                    <EntryCard key={`${e.userId}-${i}`} entry={e} />
                  ))}
                  {!entries.length && (
                    <div className="py-4 text-center text-[0.6875rem] text-subtle">
                      {t('monitor.noUsers')}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <RecentPanel items={data?.recent || []} />

      <Card>
        <CardHeader>
          <CardTitleGroup
            eyebrow={t('monitor.logsEyebrow')}
            title={t('monitor.logsTitle')}
            description={t('monitor.logsDesc')}
          />
        </CardHeader>
        <div className="mq-logs overflow-x-auto rounded-[var(--radius-md)] border border-border-soft">
          <table className="w-full border-collapse text-left font-mono text-xs tabular-nums">
            <thead>
              <tr className="border-b border-border bg-surface text-[0.6875rem] uppercase tracking-wider text-subtle">
                <th className="px-3 py-2 font-medium">{t('monitor.col.time')}</th>
                <th className="px-3 py-2 font-medium">{t('monitor.col.platform')}</th>
                <th className="px-3 py-2 font-medium">{t('monitor.col.method')}</th>
                <th className="px-3 py-2 font-medium">{t('monitor.col.path')}</th>
                <th className="px-3 py-2 font-medium">{t('monitor.col.status')}</th>
                <th className="px-3 py-2 font-medium">{t('monitor.col.duration')}</th>
                <th className="px-3 py-2 font-medium">{t('monitor.col.error')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-soft">
              {(data?.logs || []).map((l, i) => {
                const isBad = Boolean(l.error || (l.status && l.status >= 400));
                return (
                  <tr key={i} className={cn('hover:bg-secondary/40', isBad && 'bg-[var(--bad-bg)] text-[var(--bad)]')}>
                    <td className="whitespace-nowrap px-3 py-2 text-subtle">
                      {fmt.time(l.ts)}.{String(l.ts % 1000).padStart(3, '0')}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">{l.platform}</td>
                    <td className="whitespace-nowrap px-3 py-2">{l.method}</td>
                    <td className="max-w-[320px] truncate px-3 py-2" title={l.path}>{l.path}</td>
                    <td className="whitespace-nowrap px-3 py-2">{l.status ?? '—'}</td>
                    <td className="whitespace-nowrap px-3 py-2">{l.ms != null ? `${l.ms}ms` : '—'}</td>
                    <td className="max-w-[240px] truncate px-3 py-2" title={l.error || undefined}>{l.error || ''}</td>
                  </tr>
                );
              })}
              {!data?.logs.length && (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center font-sans text-xs text-subtle">
                    {t('monitor.logsEmpty')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

/** Isolated 250ms ticker so parent tables never re-render 4 times a second */
function GateStrip({ hosts }: { hosts: MonitorData['hosts'] }) {
  const { t } = useI18n();
  const [nowTick, setNowTick] = useState(Date.now());

  useEffect(() => {
    const tick = setInterval(() => {
      if (!document.hidden) setNowTick(Date.now());
    }, 250);
    return () => clearInterval(tick);
  }, []);

  if (!hosts.length) return null;

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
      {hosts.map((h) => {
        const remain = h.nextAt != null ? h.nextAt - nowTick : null;
        const waiting = remain != null && remain > 0;
        const countdown = h.nextAt == null
          ? t('monitor.idle')
          : waiting
            ? `${(remain / 1000).toFixed(1)}s`
            : t('monitor.soon');

        return (
          <div
            key={h.platform}
            className="flex flex-col gap-1 rounded-[var(--radius-sm)] border border-border-soft bg-secondary/50 p-2"
            title={`${t('monitor.totalCalls', { n: h.total })} · ${t('monitor.inFlight', { n: h.running })} · ${t('monitor.queued', { n: h.queued })}`}
          >
            <div className="flex items-center justify-between gap-2">
              <strong className="truncate font-mono text-[0.6875rem] font-semibold uppercase text-foreground">
                {h.platform}
              </strong>
              <span className={cn('font-mono text-[0.6875rem] font-semibold tabular-nums', waiting ? 'text-[var(--warn)]' : 'text-[var(--ok)]')}>
                {countdown}
              </span>
            </div>
            <span className="truncate font-mono text-[0.6875rem] tabular-nums text-subtle">
              {h.running > 0 ? t('monitor.inFlight', { n: h.running }) : ''}
              {h.queued > 0 ? `${h.running > 0 ? ' · ' : ''}${t('monitor.queued', { n: h.queued })}` : ''}
              {h.running === 0 && h.queued === 0 ? t('monitor.totalCalls', { n: h.total }) : ''}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function EntryCard({ entry }: { entry: MonitorEntry }) {
  const { t, locale } = useI18n();
  const fmt = useFmt();
  return (
    <div
      className={cn(
        'flex flex-col gap-1.5 rounded-[var(--radius-sm)] border p-2 text-xs',
        entry.state ? 'border-[var(--ok-border)] bg-[var(--ok-bg)]' : 'border-border-soft bg-card',
      )}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        {entry.state === 'running' && <Badge variant="ok">{t('monitor.running')}</Badge>}
        {entry.state === 'waiting' && <Badge variant="warn">{t('monitor.waiting')}</Badge>}
        <strong className="min-w-0 flex-1 truncate font-medium text-foreground">{entry.userName}</strong>
      </div>
      {entry.state ? (
        <>
          <span className="font-mono text-[0.6875rem] text-muted-foreground">
            {t('monitor.sourcePrefix')} {entry.source === 'auto' ? t('monitor.sourceAuto') : t('monitor.sourceManual')} · {t('monitor.queuedAt')} {fmt.time(entry.enqueuedAt)}
          </span>
          {entry.stage && (
            <div className="flex items-center justify-between gap-2 font-mono text-[0.6875rem] text-foreground">
              <span className="truncate">{entry.stage}</span>
              <span className="tabular-nums">{Math.round(entry.progress ?? 0)}%</span>
            </div>
          )}
          <Progress value={entry.progress ?? 0} ariaLabel={`${Math.round(entry.progress ?? 0)}%`} />
        </>
      ) : (
        <span className="font-mono text-[0.6875rem] text-subtle">
          {entry.nextAt
            ? `${t('monitor.nextRefresh')} ${new Date(entry.nextAt).toLocaleString(locale, { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}`
            : t('monitor.notScheduled')}
        </span>
      )}
      <span className="font-mono text-[0.6875rem] text-subtle">
        {t('monitor.lastSuccess')} {fmt.time(entry.lastSuccessAt)}
      </span>
    </div>
  );
}

function RecentPanel({ items }: { items: MonitorRecent[] }) {
  const { t, locale } = useI18n();
  const fmt = useFmt();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [rawKey, setRawKey] = useState<string | null>(null);

  return (
    <Card>
      <CardHeader>
        <CardTitleGroup
          eyebrow={`RECENT FETCHES · ${items.length}`}
          title={t('monitor.recentTitle')}
          description={t('monitor.recentDesc')}
        />
      </CardHeader>
      {!items.length ? (
        <EmptyState icon="inbox" size="sm" title={t('monitor.recentEmpty')} />
      ) : (
        <div className="flex flex-col gap-2">
          {items.map((item) => {
            const key = `${item.key}-${item.finishedAt}`;
            const delta = item.changes?.delta_submissions;
            const expanded = openKey === key;
            const showRaw = rawKey === key;
            return (
              <article
                key={key}
                className={cn(
                  'overflow-hidden rounded-[var(--radius-md)] border bg-surface/50',
                  item.ok ? 'border-border' : 'border-[var(--bad-border)]',
                )}
              >
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setOpenKey(expanded ? null : key)}
                  className="flex w-full flex-wrap items-center gap-2 p-3 text-left text-xs hover:bg-secondary/50 transition-colors cursor-pointer"
                >
                  <ChevronRightIcon
                    size={14}
                    trigger="none"
                    className={cn('text-subtle transition-transform duration-150', expanded && 'rotate-90 text-foreground')}
                  />
                  <PlatformBadge platform={item.platform} />
                  <strong className="font-semibold text-foreground">{item.userName}</strong>
                  <span className={cn('min-w-0 flex-1 truncate', item.ok ? 'text-muted-foreground' : 'text-[var(--bad)]')}>
                    {item.summary || (item.ok ? 'OK' : getPlatformName(item.platform, locale))}
                  </span>
                  {delta != null && (
                    <Badge variant={delta > 0 ? 'ok' : delta < 0 ? 'bad' : 'neutral'} className="font-mono tabular-nums">
                      {delta > 0 ? '+' : ''}{delta}
                    </Badge>
                  )}
                  <time className="font-mono text-[0.6875rem] tabular-nums text-subtle">{fmt.full(item.finishedAt)}</time>
                  {item.durationMs != null && (
                    <span className="font-mono text-[0.6875rem] tabular-nums text-subtle">
                      {(item.durationMs / 1000).toFixed(1)}s
                    </span>
                  )}
                </button>

                {expanded && (
                  <div className="flex flex-col gap-3 border-t border-border-soft bg-card p-3 text-xs">
                    <div className="grid gap-3 md:grid-cols-2">
                      <div className="flex flex-col gap-1.5">
                        <span className="font-mono text-[0.6875rem] uppercase tracking-wider text-subtle">{t('monitor.steps')}</span>
                        {(item.steps || []).length === 0 ? (
                          <span className="text-subtle">{t('monitor.noSteps')}</span>
                        ) : (
                          <div className="flex flex-col gap-1 font-mono text-[0.6875rem]">
                            {(item.steps || []).map((step, i) => (
                              <div key={i} className="flex gap-2">
                                <span className="shrink-0 text-subtle">{fmt.time(step.ts)}</span>
                                <span className="text-foreground">
                                  {step.label}{step.note ? ` · ${step.note}` : ''}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <span className="font-mono text-[0.6875rem] uppercase tracking-wider text-subtle">{t('monitor.comparePrev')}</span>
                        {item.changes ? (
                          <div className="flex flex-col gap-1 font-mono text-[0.6875rem] text-muted-foreground">
                            <span>
                              {t('monitor.subTotal')} <strong className="text-foreground">{item.changes.submissions ?? '—'}</strong>{' '}
                              {item.changes.previous_submissions != null ? `(${t('monitor.prevFetch')} ${item.changes.previous_submissions})` : `(${t('monitor.firstFetch')})`}
                            </span>
                            <span>
                              {t('monitor.problemsTotal')} <strong className="text-foreground">{item.changes.problems ?? '—'}</strong>{' '}
                              {item.changes.previous_problems != null ? `(${t('monitor.prevFetch')} ${item.changes.previous_problems})` : ''}
                            </span>
                            <span>
                              {t('monitor.activitiesTotal')} <strong className="text-foreground">{item.changes.activities ?? '—'}</strong>{' '}
                              {item.changes.previous_activities != null ? `(${t('monitor.prevFetch')} ${item.changes.previous_activities})` : ''}
                            </span>
                          </div>
                        ) : (
                          <span className="text-subtle">{t('monitor.noCompare')}</span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-border-soft pt-2">
                      <span className="font-mono text-[0.6875rem] text-subtle">
                        {t('monitor.rawSamples', { n: (item.samples || []).length })}
                      </span>
                      <Button variant="ghost" size="xs" onClick={() => setRawKey(showRaw ? null : key)}>
                        {t(showRaw ? 'monitor.hideRaw' : 'monitor.showRaw')}
                      </Button>
                    </div>
                    {showRaw ? (
                      <div className="flex flex-col gap-2">
                        {(item.samples || []).map((sample, i) => (
                          <div key={i} className="flex flex-col gap-1">
                            <div className="flex items-center justify-between gap-2 font-mono text-[0.6875rem] text-subtle">
                              <span className="min-w-0 truncate" title={sample.url}>{sample.url}</span>
                              <span className="shrink-0">HTTP {sample.status ?? '—'}{sample.bytes != null ? ` · ${sample.bytes} B` : ''}</span>
                            </div>
                            <pre className="max-h-48 overflow-auto rounded-[var(--radius-sm)] border border-border-soft bg-secondary p-2 font-mono text-[0.6875rem] text-foreground">
                              {sample.sample}
                            </pre>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[0.6875rem] text-subtle">{t('monitor.rawHint')}</p>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </Card>
  );
}
