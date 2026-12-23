import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  Card,
  CodeIcon,
  CopyIcon,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  EmptyState,
  ExternalLinkIcon,
  Field,
  InlineNotice,
  Input,
  RefreshIcon,
  SearchIcon,
  Select,
  showToast,
  Skeleton,
} from '@/components/ui';
import { api } from '@/lib/api';
import { errText } from '@/lib/errors';
import { preferredRecordUrl } from '@/lib/submissions';
import { useI18n } from '@/lib/i18n';
import { getPlatformName, PLATFORM_ORDER } from '@/lib/platforms';
import { PageHeader } from './PageChrome';
import ProgressRangeControls, { type TimeFilterControls } from './ProgressRangeControls';
import { ProblemGroupCard, type TimelineItem } from './RecordsSurface';
import type { Platform, ProblemSubmissionGroup, SubmissionCode, UserLite } from '@/types';

export default function SubmissionExplorer({
  userId,
  users,
  isAdmin = false,
  time,
}: {
  userId: string;
  users: UserLite[];
  isAdmin?: boolean;
  time: TimeFilterControls;
}) {
  const { t, locale, formatNumber } = useI18n();
  const [selectedUser, setSelectedUser] = useState(userId);
  const [platform, setPlatform] = useState('');
  const start = time.filter.start;
  const end = time.filter.end;
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [groups, setGroups] = useState<ProblemSubmissionGroup[]>([]);
  const [attempts, setAttempts] = useState<Record<string, TimelineItem[]>>({});
  const [attemptErrors, setAttemptErrors] = useState<Record<string, string>>({});
  const [loadingGroup, setLoadingGroup] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);

  const [codeOpen, setCodeOpen] = useState(false);
  const [code, setCode] = useState<SubmissionCode | null>(null);
  const [codeError, setCodeError] = useState('');
  const [codePageUrl, setCodePageUrl] = useState('');
  const [codeLoading, setCodeLoading] = useState(false);
  const [headerScrolled, setHeaderScrolled] = useState(false);
  const codeAbortRef = useRef<AbortController | null>(null);
  const attemptSeqRef = useRef<Record<string, number>>({});
  const loadMoreSeqRef = useRef(0);

  useEffect(() => setSelectedUser(userId), [userId]);

  // Debounce search query (300ms)
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(queryInput.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [queryInput]);

  useEffect(() => {
    if (!selectedUser) {
      setGroups([]);
      setTotal(0);
      setOffset(0);
      return;
    }
    let alive = true;
    setLoading(true);
    setExpanded(null);
    api.userPlatforms(selectedUser, platform ? [platform as Platform] : [], start || null, end || null, {
      grouped: true,
      limit: 100,
      offset: 0,
      q: query || undefined,
    })
      .then((data) => {
        if (!alive) return;
        setGroups(data.problem_groups || []);
        setTotal(data.total || 0);
        setOffset((data.offset || 0) + (data.problem_groups?.length || 0));
        setAttempts({});
        setAttemptErrors({});
        setError('');
      })
      .catch((e) => { if (alive) setError(errText(e)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [selectedUser, platform, start, end, query, refreshKey]);

  const userOptions = useMemo(() => users.map((u) => ({
    value: u.id,
    label: u.adminOnly ? `${u.name} (${t('common.adminOnly')})` : u.name,
  })), [users, t]);
  const platformOptions = useMemo(() => [
    { value: '', label: t('feed.allPlatforms') },
    ...PLATFORM_ORDER.map((p) => ({ value: p, label: getPlatformName(p, locale) })),
  ], [t, locale]);

  const openCode = async (platformId: Platform, submissionId: string, pageUrl: string) => {
    codeAbortRef.current?.abort();
    const ctrl = new AbortController();
    codeAbortRef.current = ctrl;
    setCodeOpen(true);
    setCode(null);
    setCodeError('');
    setCodePageUrl(pageUrl);
    setCodeLoading(true);
    setHeaderScrolled(false);
    try {
      const res = await api.submissionCode(selectedUser, platformId, submissionId, ctrl.signal);
      if (ctrl.signal.aborted) return;
      setCode(res);
    } catch (e) {
      if (ctrl.signal.aborted) return;
      setCodeError(errText(e));
    } finally {
      if (!ctrl.signal.aborted) setCodeLoading(false);
    }
  };

  const toggleGroup = async (group: ProblemSubmissionGroup) => {
    const key = `${group.platform || ''}:${group.problem_key}`;
    if (expanded === key) {
      setExpanded(null);
      return;
    }
    setExpanded(key);
    if (attempts[key]) return;
    setAttemptErrors((curr) => {
      if (!curr[key]) return curr;
      const next = { ...curr };
      delete next[key];
      return next;
    });
    if (group.submissions?.length) {
      setAttempts((curr) => ({ ...curr, [key]: group.submissions as TimelineItem[] }));
      return;
    }
    const seq = (attemptSeqRef.current[key] || 0) + 1;
    attemptSeqRef.current[key] = seq;
    setLoadingGroup(key);
    try {
      if (!group.platform) {
        setAttempts((curr) => ({ ...curr, [key]: [] }));
        return;
      }
      const data = await api.userPlatforms(selectedUser, [group.platform], start || null, end || null, {
        problemKey: group.problem_key,
        limit: 5000,
        offset: 0,
      });
      if (attemptSeqRef.current[key] !== seq) return;
      setAttempts((curr) => ({ ...curr, [key]: data.records || [] }));
    } catch (reason) {
      if (attemptSeqRef.current[key] !== seq) return;
      setAttemptErrors((curr) => ({ ...curr, [key]: errText(reason) }));
    } finally {
      if (attemptSeqRef.current[key] === seq) {
        setLoadingGroup((curr) => (curr === key ? null : curr));
      }
    }
  };

  const loadMore = async () => {
    const seq = ++loadMoreSeqRef.current;
    setLoadingMore(true);
    try {
      const page = await api.userPlatforms(selectedUser, platform ? [platform as Platform] : [], start || null, end || null, {
        grouped: true,
        limit: 100,
        offset,
        q: query || undefined,
      });
      if (loadMoreSeqRef.current !== seq) return;
      setGroups((curr) => [...curr, ...(page.problem_groups || [])]);
      setTotal(page.total || 0);
      setOffset((page.offset || offset) + (page.problem_groups?.length || 0));
    } catch (reason) {
      if (loadMoreSeqRef.current !== seq) return;
      setError(errText(reason));
    } finally {
      if (loadMoreSeqRef.current === seq) setLoadingMore(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 min-w-0">
      <PageHeader
        eyebrow={t('sub.eyebrow')}
        title={t('sub.title')}
        description={t('sub.desc')}
        actions={
          <Button variant="outline" size="sm" loading={loading} onClick={() => setRefreshKey((v) => v + 1)}>
            <RefreshIcon size={14} trigger="parent" />
            <span>{t('common.refresh')}</span>
          </Button>
        }
      />

      <Card>
        <ProgressRangeControls {...time} onInvalid={(msg) => showToast(msg, { tone: 'warning' })} />

        <div className="grid gap-3 border-t border-border-soft pt-3 sm:grid-cols-2 lg:grid-cols-3">
          {users.length > 1 && (
            <Field label={t('sub.filterUser')}>
              <Select ariaLabel={t('sub.filterUser')} value={selectedUser} onValueChange={setSelectedUser} options={userOptions} />
            </Field>
          )}
          <Field label={t('sub.filterPlatform')}>
            <Select ariaLabel={t('sub.filterPlatform')} value={platform} onValueChange={setPlatform} options={platformOptions} />
          </Field>
          <Field label={t('sub.searchLabel')} className={users.length > 1 ? 'sm:col-span-2 lg:col-span-1' : 'sm:col-span-1 lg:col-span-2'}>
            <div className="relative flex items-center">
              <SearchIcon size={14} className="pointer-events-none absolute left-3 text-subtle" trigger="none" />
              <Input
                placeholder={t('sub.searchPlaceholder')}
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                className="pl-9"
              />
            </div>
          </Field>
        </div>

        {error && <InlineNotice tone="error">{error}</InlineNotice>}

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-subtle">
          <span className="font-mono tabular-nums">
            {loading ? t('common.loading') : t('sub.foundCount', { n: formatNumber(total) })}
          </span>
          {!loading && groups.length > 0 && <span>{t('sub.expandHint')}</span>}
        </div>

        {loading ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : groups.length === 0 ? (
          <EmptyState icon="search" size="md" title={t('sub.empty')} />
        ) : (
          <div className="flex flex-col gap-2">
            {groups.map((group) => {
              const key = `${group.platform || ''}:${group.problem_key}`;
              const platformId = group.platform;
              const canFetchCode = !!platformId && isAdmin && ['codeforces', 'atcoder', 'qoj'].includes(platformId);
              const actionRow = (row: TimelineItem) => {
                const pageUrl = preferredRecordUrl(row);
                const openSubmission = pageUrl ? (
                  <Button
                    variant="ghost"
                    size="xs"
                    nativeButton={false}
                    render={<a href={pageUrl} target="_blank" rel="noreferrer" />}
                  >
                    <ExternalLinkIcon size={13} trigger="parent" />
                    <span>{t('sub.openSubmission')}</span>
                  </Button>
                ) : null;
                if (!canFetchCode || !platformId) return openSubmission;
                return (
                  <span className="flex flex-wrap items-center gap-1">
                    <Button variant="ghost" size="xs" className="touch-target" onClick={() => void openCode(platformId, String(row.submission_id), pageUrl)}>
                      <CodeIcon size={13} trigger="parent" />
                      <span>{t('sub.viewCode')}</span>
                    </Button>
                    {openSubmission}
                  </span>
                );
              };

              return (
                <ProblemGroupCard
                  key={key}
                  group={group}
                  open={expanded === key}
                  rows={attempts[key] || []}
                  loading={loadingGroup === key && !attemptErrors[key]}
                  error={attemptErrors[key]}
                  onToggle={() => void toggleGroup(group)}
                  renderActions={actionRow}
                />
              );
            })}
          </div>
        )}

        {offset < total && (
          <div className="flex justify-center pt-1">
            <Button variant="outline" size="sm" loading={loadingMore} onClick={() => void loadMore()}>
              {t('sub.loadMore', { shown: formatNumber(groups.length), total: formatNumber(total) })}
            </Button>
          </div>
        )}
      </Card>

      {/* Accessible Base UI Dialog for Source Code Viewer */}
      <Dialog open={codeOpen} onOpenChange={(next) => {
        setCodeOpen(next);
        if (!next) {
          codeAbortRef.current?.abort();
          setCode(null);
          setCodeError('');
          setCodePageUrl('');
          setCodeLoading(false);
        }
      }}>
        <DialogContent size="lg">
          <DialogHeader scrolled={headerScrolled}>
            <span className="font-mono text-[0.6875rem] uppercase tracking-wider text-subtle">
              {t('sub.codeEyebrow')}
            </span>
            <DialogTitle>
              {code ? `${getPlatformName(code.platform, locale)} · #${code.submission_id}` : t('sub.codeTitle')}
            </DialogTitle>
            {code && (
              <DialogDescription className="flex flex-wrap items-center gap-2 font-mono">
                <span>{code.language || t('sub.langUnknown')}</span>
                {code.truncated && <span>· {t('sub.codeTruncated')}</span>}
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    navigator.clipboard.writeText(code.code)
                      .then(() => showToast(t('common.copied'), { tone: 'success' }))
                      .catch(() => showToast(t('common.copyFailed'), { tone: 'error' }));
                  }}
                >
                  <CopyIcon size={12} trigger="parent" />
                  <span>{t('common.copy')}</span>
                </Button>
              </DialogDescription>
            )}
          </DialogHeader>
          <DialogBody onScrollChange={setHeaderScrolled}>
            {codeLoading && <Skeleton className="h-64 w-full" />}
            {codeError && (
              <div className="flex flex-col gap-2">
                <InlineNotice tone="error">{codeError}</InlineNotice>
                {codePageUrl && (
                  <Button
                    variant="secondary"
                    size="sm"
                    nativeButton={false}
                    render={<a href={codePageUrl} target="_blank" rel="noreferrer" />}
                    className="self-start"
                  >
                    <ExternalLinkIcon size={13} trigger="parent" />
                    <span>{t('sub.openSubmission')}</span>
                  </Button>
                )}
              </div>
            )}
            {code && (
              <pre className="overflow-x-auto rounded-[var(--radius-sm)] border border-border-soft bg-secondary p-4 font-mono text-xs leading-relaxed text-foreground">
                {code.code}
              </pre>
            )}
          </DialogBody>
        </DialogContent>
      </Dialog>
    </div>
  );
}
