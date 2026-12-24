import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIcon,
  ArchiveIcon,
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowUpIcon,
  Badge,
  BellIcon,
  Button,
  Card,
  CardHeader,
  CardTitleGroup,
  Checkbox,
  CopyIcon,
  EmptyState,
  Field,
  FileTextIcon,
  InlineNotice,
  Input,
  KeyRoundIcon,
  LayersIcon,
  Link2Icon,
  LockIcon,
  LogOutIcon,
  PasswordInput,
  PinIcon,
  PinOffIcon,
  PlusIcon,
  RefreshIcon,
  RotateCcwIcon,
  SaveIcon,
  Segmented,
  Select,
  SettingsIcon,
  showToast,
  Skeleton,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  TrashIcon,
  useConfirm,
  UsersRoundIcon,
} from '@/components/ui';
import MonitorBoard from './components/MonitorBoard';
import { PlatformDot } from './components/AnalyticsPrimitives';
import { PageHeader, ThemeLangControls } from './components/PageChrome';
import { BrandMark } from './components/Sidebar';
import { adminApi, api } from './lib/api';
import { errText } from './lib/errors';
import { LanguageSwitcher, useI18n } from './lib/i18n';
import { getPlatformHint, getPlatformName, getPlatformSecretHint, PLATFORM_ORDER } from './lib/platforms';
import { getPeriodLabel, PERIODS } from './lib/range';
import { ThemeSwitcher, useTheme } from './lib/theme';
import { cn } from './lib/utils';
import type {
  AdminOverview,
  BackupInfo,
  CardPeriod,
  ClistStatus,
  DifficultyScheme,
  NotifySettings,
  Platform,
  ProxyEntry,
  ProxyMode,
  ProxySettings,
  ScheduleSettings,
  ShareInfo,
  ThemeName,
  WeeklyReport,
} from './types';

type Tab = 'users' | 'groups' | 'schedule' | 'monitor' | 'security';
const VALID_TABS: Tab[] = ['users', 'groups', 'schedule', 'monitor', 'security'];

function readAdminTab(): Tab {
  const idx = window.location.hash.indexOf('?');
  if (idx < 0) return 'users';
  const raw = new URLSearchParams(window.location.hash.slice(idx + 1)).get('tab') as Tab | null;
  return raw && VALID_TABS.includes(raw) ? raw : 'users';
}

function writeAdminTab(tab: Tab) {
  const next = `#/admin?tab=${tab}`;
  if (window.location.hash !== next) window.history.replaceState(null, '', next);
}

const emptyProxy = (): ProxySettings => ({ mode: 'direct', host: '', port: 0, username: '', password: '', by_platform: {} });

export default function AdminPage() {
  const [authState, setAuthState] = useState<'checking' | 'in' | 'out'>(() =>
    localStorage.getItem('oj_admin_token') ? 'checking' : 'out',
  );
  const [theme, setTheme] = useTheme();

  // Verify token validity before flashing Admin Panel (fixes flicker on expired tokens)
  useEffect(() => {
    if (authState !== 'checking') return;
    let alive = true;
    api.verifyAdmin()
      .then((r) => { if (alive) setAuthState(r.admin ? 'in' : 'out'); })
      .catch(() => { if (alive) setAuthState('out'); });
    return () => { alive = false; };
  }, [authState]);

  if (authState === 'checking') {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <Skeleton className="h-64 w-full max-w-md rounded-[var(--radius-2xl)]" />
      </div>
    );
  }
  if (authState === 'out') {
    return <Login onOk={() => setAuthState('in')} theme={theme} onChangeTheme={setTheme} />;
  }
  return <Panel onLogout={() => setAuthState('out')} theme={theme} onChangeTheme={setTheme} />;
}

// ─────────────────────────────────────────────────────────────────────────────
// Login
// ─────────────────────────────────────────────────────────────────────────────

function Login({
  onOk,
  theme,
  onChangeTheme,
}: {
  onOk: () => void;
  theme: ThemeName;
  onChangeTheme: (t: ThemeName) => void;
}) {
  const { t } = useI18n();
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return;
    setBusy(true);
    setError('');
    try {
      await adminApi.login(username.trim(), password);
      onOk();
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background p-4">
      <form
        onSubmit={submit}
        className="flex w-full max-w-[400px] flex-col gap-4 rounded-[var(--radius-2xl)] border border-border bg-card p-6 shadow-[var(--shadow-md)]"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BrandMark />
            <span className="font-mono text-xs font-semibold uppercase tracking-wider text-subtle">
              {t('admin.eyebrow')}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <LanguageSwitcher compact />
            <ThemeSwitcher theme={theme} onChange={onChangeTheme} compact />
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-bold text-foreground">{t('admin.login.title')}</h1>
          <p className="text-xs leading-relaxed text-muted-foreground">{t('admin.login.desc')}</p>
        </div>

        <Field label={t('admin.login.user')} htmlFor="admin-user">
          <Input
            id="admin-user"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
          />
        </Field>
        <Field label={t('admin.login.pass')} htmlFor="admin-pass" error={error || undefined} reserveMessage>
          <PasswordInput
            id="admin-pass"
            value={password}
            autoFocus
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
          />
        </Field>

        <Button type="submit" variant="default" size="md" loading={busy} disabled={!password}>
          {t('admin.login.submit')}
        </Button>

        <a
          href="#/"
          className="inline-flex items-center justify-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeftIcon size={13} trigger="none" />
          <span>{t('admin.backApp')}</span>
        </a>
      </form>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Main Admin Panel
// ─────────────────────────────────────────────────────────────────────────────

function Panel({
  onLogout,
  theme,
  onChangeTheme,
}: {
  onLogout: () => void;
  theme: ThemeName;
  onChangeTheme: (t: ThemeName) => void;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>(readAdminTab);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [error, setError] = useState('');

  const switchTab = (next: Tab) => {
    setTab(next);
    writeAdminTab(next);
  };

  const reload = useCallback(async () => {
    try {
      setError('');
      setOverview(await adminApi.overview());
    } catch (e) {
      // adminReq clears local token on HTTP 401 — check token instead of Chinese error string!
      if (!localStorage.getItem('oj_admin_token')) {
        onLogout();
      } else {
        setError(errText(e));
      }
    }
  }, [onLogout]);

  useEffect(() => { void reload(); }, [reload]);

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[1440px] flex-col gap-5 p-4 pl-[max(16px,var(--safe-left))] pr-[max(16px,var(--safe-right))] pt-[max(16px,var(--safe-top))] pb-[max(24px,var(--safe-bottom))] sm:gap-6 sm:p-6">
      <PageHeader
        className="border-b border-border pb-4"
        eyebrow={t('admin.eyebrow')}
        title={t('admin.title')}
        actions={
          <>
            <ThemeLangControls theme={theme} onChangeTheme={onChangeTheme} compact />
            <Button variant="outline" size="sm" nativeButton={false} render={<a href="#/" />}>
              <ArrowLeftIcon size={14} trigger="parent" />
              <span>{t('admin.backApp')}</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={async () => {
                await adminApi.logout().catch(() => {});
                onLogout();
              }}
            >
              <LogOutIcon size={14} trigger="parent" />
              <span>{t('admin.logout')}</span>
            </Button>
          </>
        }
      />

      <Tabs value={tab} onValueChange={(v) => switchTab(v as Tab)}>
        <TabsList>
          <TabsTrigger value="users">
            <UsersRoundIcon size={14} trigger="none" />
            <span>{t('admin.tab.users')}</span>
          </TabsTrigger>
          <TabsTrigger value="groups">
            <LayersIcon size={14} trigger="none" />
            <span>{t('admin.tab.groups')}</span>
          </TabsTrigger>
          <TabsTrigger value="schedule">
            <SettingsIcon size={14} trigger="none" />
            <span>{t('admin.tab.schedule')}</span>
          </TabsTrigger>
          <TabsTrigger value="monitor">
            <ActivityIcon size={14} trigger="none" />
            <span>{t('admin.tab.monitor')}</span>
          </TabsTrigger>
          <TabsTrigger value="security">
            <KeyRoundIcon size={14} trigger="none" />
            <span>{t('admin.tab.security')}</span>
          </TabsTrigger>
        </TabsList>

        {error && (
          <InlineNotice tone="error" action={<Button variant="outline" size="xs" onClick={() => void reload()}>{t('common.retry')}</Button>}>
            {error}
          </InlineNotice>
        )}

        <TabsContent value="users">
          {overview ? <UsersTab overview={overview} reload={reload} /> : error ? null : <Skeleton className="h-96 w-full" />}
        </TabsContent>
        <TabsContent value="groups">
          {overview ? <GroupsTab overview={overview} reload={reload} /> : error ? null : <Skeleton className="h-64 w-full" />}
        </TabsContent>
        <TabsContent value="schedule">
          {overview ? <ScheduleTab settings={overview.settings} clist={overview.clist} reload={reload} onGoMonitor={() => switchTab('monitor')} /> : error ? null : <Skeleton className="h-80 w-full" />}
        </TabsContent>
        <TabsContent value="monitor">
          <MonitorBoard />
        </TabsContent>
        <TabsContent value="security">
          {overview ? <SecurityTab overview={overview} username={overview.username} onLogout={onLogout} reload={reload} onChangeTheme={onChangeTheme} /> : error ? null : <Skeleton className="h-80 w-full" />}
        </TabsContent>
      </Tabs>

      {overview && (
        <footer className="mt-auto border-t border-border-soft pt-3 font-mono text-xs text-subtle">
          {overview.username} · {overview.users.length} {t('common.usersUnit')} · {overview.groups.length} {t('admin.tab.groups')}
        </footer>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Users Tab
// ─────────────────────────────────────────────────────────────────────────────

function UsersTab({ overview, reload }: { overview: AdminOverview; reload: () => Promise<void> }) {
  const { t } = useI18n();
  const confirm = useConfirm();
  const [selectedId, setSelectedId] = useState<string>(overview.users[0]?.id || '');
  const [editorDirty, setEditorDirty] = useState(false);

  const selected = overview.users.find((u) => u.id === selectedId) || overview.users[0] || null;
  const idleMap = new Map((overview.idle || []).map((x) => [x.userId, x]));
  const groupNameOf = (id: string | null) => overview.groups.find((g) => g.id === id)?.name || t('common.ungrouped');

  const pickUser = async (id: string) => {
    if (id === selected?.id) return;
    if (editorDirty) {
      const ok = await confirm({
        title: t('common.unsavedConfirmTitle'),
        description: t('common.unsavedConfirmDesc'),
        confirmLabel: t('common.discard'),
        cancelLabel: t('common.stay'),
        destructive: true,
      });
      if (!ok) return;
    }
    setEditorDirty(false);
    setSelectedId(id);
  };

  const [orderBusy, setOrderBusy] = useState(false);

  const togglePin = async (u: AdminOverview['users'][number]) => {
    setOrderBusy(true);
    try {
      await adminApi.setUserPinned(u.id, !u.pinned);
      showToast(t('common.saved'), { tone: 'success' });
      await reload();
    } catch (e) {
      showToast(errText(e), { tone: 'error' });
    } finally {
      setOrderBusy(false);
    }
  };

  const moveUser = async (index: number, delta: -1 | 1) => {
    const list = overview.users;
    const target = index + delta;
    if (target < 0 || target >= list.length) return;
    if (!!list[index].pinned !== !!list[target].pinned) return;
    const ids = list.map((x) => x.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    setOrderBusy(true);
    try {
      await adminApi.reorderUsers(ids);
      showToast(t('common.saved'), { tone: 'success' });
      await reload();
    } catch (e) {
      showToast(errText(e), { tone: 'error' });
    } finally {
      setOrderBusy(false);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[340px_minmax(0,1fr)] items-start">
      <Card>
        <CardHeader>
          <CardTitleGroup eyebrow="MEMBERS" title={`${t('admin.tab.users')} (${overview.users.length})`} />
        </CardHeader>
        <NewUserForm overview={overview} reload={reload} />
        <div className="flex flex-col gap-1 border-t border-border-soft pt-3">
          {overview.users.map((u, idx) => {
            const idle = idleMap.get(u.id);
            const active = selected?.id === u.id;
            const boundCount = Object.values(u.accounts || {}).filter((a) => a?.account).length;
            const canMoveUp = idx > 0 && !!overview.users[idx - 1].pinned === !!u.pinned;
            const canMoveDown = idx < overview.users.length - 1 && !!overview.users[idx + 1].pinned === !!u.pinned;
            return (
              <div
                key={u.id}
                className={cn(
                  'flex w-full items-center gap-1 rounded-[var(--radius-sm)] border p-1 transition-colors',
                  active
                    ? 'border-border-strong bg-secondary text-foreground'
                    : 'border-transparent hover:bg-secondary/50 text-foreground',
                )}
              >
                <button
                  type="button"
                  onClick={() => void pickUser(u.id)}
                  className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-[var(--radius-xs)] px-1.5 py-1.5 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    {u.pinned && <PinIcon size={12} trigger="none" className="shrink-0 text-[var(--ok)]" />}
                    <strong className="truncate text-sm font-semibold">{u.name}</strong>
                    {u.adminOnly && (
                      <Badge variant="warn" className="gap-1">
                        <LockIcon size={10} trigger="none" />
                      </Badge>
                    )}
                    {idle && (
                      <Badge variant="bad" className="ml-auto font-mono tabular-nums">
                        {idle.idle_days == null ? '—' : `${idle.idle_days}d`}
                      </Badge>
                    )}
                  </div>
                  <span className="truncate font-mono text-[0.6875rem] text-subtle">
                    {groupNameOf(u.groupId)} · {boundCount}/6
                  </span>
                </button>
                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    disabled={orderBusy}
                    onClick={() => void togglePin(u)}
                    title={t(u.pinned ? 'admin.users.unpin' : 'admin.users.pin')}
                    aria-label={`${t(u.pinned ? 'admin.users.unpin' : 'admin.users.pin')} ${u.name}`}
                    className={cn(
                      'inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-xs)] transition-colors cursor-pointer disabled:opacity-40',
                      u.pinned
                        ? 'text-[var(--ok)] hover:bg-background/70'
                        : 'text-subtle hover:bg-background/70 hover:text-foreground',
                    )}
                  >
                    {u.pinned ? <PinOffIcon size={13} trigger="none" /> : <PinIcon size={13} trigger="none" />}
                  </button>
                  <button
                    type="button"
                    disabled={orderBusy || !canMoveUp}
                    onClick={() => void moveUser(idx, -1)}
                    title={t('admin.users.moveUp')}
                    aria-label={`${t('admin.users.moveUp')} ${u.name}`}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-xs)] text-subtle hover:bg-background/70 hover:text-foreground transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                  >
                    <ArrowUpIcon size={13} trigger="none" />
                  </button>
                  <button
                    type="button"
                    disabled={orderBusy || !canMoveDown}
                    onClick={() => void moveUser(idx, 1)}
                    title={t('admin.users.moveDown')}
                    aria-label={`${t('admin.users.moveDown')} ${u.name}`}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-xs)] text-subtle hover:bg-background/70 hover:text-foreground transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                  >
                    <ArrowDownIcon size={13} trigger="none" />
                  </button>
                </div>
              </div>
            );
          })}
          {!overview.users.length && <EmptyState icon="inbox" size="sm" title={t('common.noData')} />}
        </div>
      </Card>

      {selected ? (
        <UserEditor
          key={selected.id}
          user={selected}
          overview={overview}
          reload={reload}
          onDirtyChange={setEditorDirty}
        />
      ) : (
        <EmptyState icon="inbox" size="lg" title={t('admin.users.selectHint')} />
      )}
    </div>
  );
}

function NewUserForm({ overview, reload }: { overview: AdminOverview; reload: () => Promise<void> }) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [groupId, setGroupId] = useState<string>('');
  const [adminOnly, setAdminOnly] = useState(false);
  const [busy, setBusy] = useState(false);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      await adminApi.upsertUser(null, name.trim(), groupId || null, adminOnly);
      setName('');
      setAdminOnly(false);
      showToast(t('common.saved'), { tone: 'success' });
      await reload();
    } catch (err) {
      showToast(errText(err), { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={add} className="flex flex-col gap-2">
      <Input
        placeholder={t('admin.users.namePlaceholder')}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <div className="flex items-center gap-2">
        <div className="flex-1 min-w-0">
          <Select
            size="sm"
            ariaLabel={t('cmp.groupFilter')}
            value={groupId}
            onValueChange={setGroupId}
            options={[{ value: '', label: t('common.ungrouped') }, ...overview.groups.map((g) => ({ value: g.id, label: g.name }))]}
          />
        </div>
        <Button type="submit" variant="default" size="sm" loading={busy} disabled={!name.trim()}>
          <PlusIcon size={14} trigger="parent" />
          <span>{t('common.add')}</span>
        </Button>
      </div>
      <Checkbox checked={adminOnly} onCheckedChange={setAdminOnly} label={t('admin.users.adminOnlyLabel')} />
    </form>
  );
}

function serializeBindings(accounts: AdminOverview['users'][number]['accounts']) {
  return JSON.stringify(
    PLATFORM_ORDER
      .map((p) => ({ p, acc: accounts?.[p] }))
      .filter((x): x is { p: Platform; acc: { account: string; secret: string } } => !!x.acc?.account)
      .map(({ p, acc }) => ({ platform: p, account: acc.account, secret: acc.secret || '' })),
    null,
    2,
  );
}

function UserEditor({
  user,
  overview,
  reload,
  onDirtyChange,
}: {
  user: AdminOverview['users'][number];
  overview: AdminOverview;
  reload: () => Promise<void>;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const { t, locale } = useI18n();
  const confirm = useConfirm();
  const [name, setName] = useState(user.name);
  const [groupId, setGroupId] = useState(user.groupId || '');
  const [adminOnly, setAdminOnly] = useState(!!user.adminOnly);
  const [pinned, setPinned] = useState(!!user.pinned);
  const [bindings, setBindings] = useState<Record<Platform, { account: string; secret: string }>>(() => {
    const next = {} as Record<Platform, { account: string; secret: string }>;
    for (const p of PLATFORM_ORDER) {
      next[p] = { account: user.accounts?.[p]?.account || '', secret: user.accounts?.[p]?.secret || '' };
    }
    return next;
  });
  const [jsonText, setJsonText] = useState(() => serializeBindings(user.accounts));
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const profileDirty = name.trim() !== user.name || (groupId || null) !== (user.groupId ?? null) || adminOnly !== !!user.adminOnly || pinned !== !!user.pinned;
  const isDirty = (p: Platform) =>
    (user.accounts?.[p]?.account || '') !== bindings[p].account ||
    (user.accounts?.[p]?.secret || '') !== bindings[p].secret;
  const dirtyPlatforms = PLATFORM_ORDER.filter(isDirty);
  const hasDirty = profileDirty || dirtyPlatforms.length > 0;

  useEffect(() => { onDirtyChange(hasDirty); }, [hasDirty, onDirtyChange]);

  const syncJsonFromBindings = (next: Record<Platform, { account: string; secret: string }>) => {
    const list = PLATFORM_ORDER
      .filter((p) => next[p].account.trim())
      .map((p) => ({ platform: p, account: next[p].account, secret: next[p].secret }));
    setJsonText(JSON.stringify(list, null, 2));
  };

  const saveBinding = async (platform: Platform) => {
    try {
      await adminApi.saveAccount(user.id, platform, bindings[platform].account, bindings[platform].secret);
      syncJsonFromBindings(bindings);
      showToast(`${getPlatformName(platform, locale)}: ${t('common.saved')}`, { tone: 'success' });
      await reload();
    } catch (e) {
      showToast(errText(e), { tone: 'error' });
    }
  };

  // Only sends changed profile / dirty platform bindings (no blind 6-request loop)
  const saveAll = async () => {
    if (!name.trim()) {
      showToast(t('admin.users.namePlaceholder'), { tone: 'warning' });
      return;
    }
    setSaving(true);
    try {
      if (profileDirty) await adminApi.upsertUser(user.id, name.trim(), groupId || null, adminOnly, pinned);
      if (dirtyPlatforms.length) {
        await Promise.all(
          dirtyPlatforms.map((p) => adminApi.saveAccount(user.id, p, bindings[p].account, bindings[p].secret)),
        );
      }
      syncJsonFromBindings(bindings);
      showToast(t('common.saved'), { tone: 'success' });
      await reload();
    } catch (e) {
      showToast(errText(e), { tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const removeUser = async () => {
    const ok = await confirm({
      title: t('admin.users.deleteConfirmTitle', { name: user.name }),
      description: t('admin.users.deleteConfirmDesc'),
      confirmLabel: t('admin.users.deleteUser'),
      destructive: true,
    });
    if (!ok) return;
    try {
      await adminApi.deleteUser(user.id);
      showToast(t('common.saved'), { tone: 'success' });
      await reload();
    } catch (e) {
      showToast(errText(e), { tone: 'error' });
    }
  };

  const clearData = async () => {
    const ok = await confirm({
      title: t('admin.users.clearConfirmTitle', { name: user.name }),
      description: t('admin.users.clearConfirmDesc'),
      confirmLabel: t('admin.users.clearData'),
      destructive: true,
    });
    if (!ok) return;
    try {
      await adminApi.clearData(user.id, null);
      showToast(t('common.saved'), { tone: 'success' });
      await reload();
    } catch (e) {
      showToast(errText(e), { tone: 'error' });
    }
  };

  const doSync = async (full: boolean) => {
    setSyncing(true);
    try {
      const r = await adminApi.sync(user.id, null, full);
      const fails = r.results.filter((x) => x.status !== 'ok').length;
      showToast(
        `${r.results.length - fails} OK / ${fails} err`,
        { tone: fails ? 'warning' : 'success' },
      );
      await reload();
    } catch (e) {
      showToast(errText(e), { tone: 'error' });
    } finally {
      setSyncing(false);
    }
  };

  const importJson = async () => {
    try {
      const parsed = JSON.parse(jsonText);
      if (!Array.isArray(parsed)) throw new Error('JSON must be an array');
      const next = { ...bindings };
      for (const item of parsed) {
        if (!item || !PLATFORM_ORDER.includes(item.platform)) throw new Error(`Unknown platform: ${item?.platform}`);
        const p = item.platform as Platform;
        const account = String(item.account ?? '');
        const secret = String(item.secret ?? '');
        await adminApi.saveAccount(user.id, p, account, secret);
        next[p] = { account, secret };
      }
      setBindings(next);
      showToast(t('common.saved'), { tone: 'success' });
      await reload();
    } catch (e) {
      showToast(errText(e), { tone: 'error' });
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitleGroup
          eyebrow={user.id}
          title={
            <span className="inline-flex items-center gap-2">
              <span>{user.name}</span>
              {hasDirty && <Badge variant="warn">{t('common.unsavedChanges')}</Badge>}
            </span>
          }
        />
        <div className="flex flex-wrap gap-2">
          <Button variant="default" size="sm" loading={saving} disabled={!hasDirty} onClick={() => void saveAll()}>
            <SaveIcon size={14} trigger="parent" />
            <span>{t('admin.users.saveAll')}</span>
          </Button>
          <Button variant="secondary" size="sm" loading={syncing} onClick={() => void doSync(false)}>
            <RefreshIcon size={14} trigger="parent" />
            <span>{t('admin.users.syncNow')}</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={syncing}
            onClick={async () => {
              const ok = await confirm({
                title: t('data.rebuildConfirmTitle', { platform: user.name }),
                description: t('data.rebuildConfirmDesc'),
                confirmLabel: t('data.fullRebuild'),
                destructive: true,
              });
              if (ok) void doSync(true);
            }}
          >
            {t('data.fullRebuild')}
          </Button>
        </div>
      </CardHeader>

      <div className="grid gap-3 rounded-[var(--radius-md)] border border-border-soft bg-surface/50 p-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto] items-end">
        <Field label={t('admin.users.namePlaceholder')}>
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={t('cmp.groupFilter')}>
          <Select
            ariaLabel={t('cmp.groupFilter')}
            value={groupId}
            onValueChange={setGroupId}
            options={[{ value: '', label: t('common.ungrouped') }, ...overview.groups.map((g) => ({ value: g.id, label: g.name }))]}
          />
        </Field>
        <div className="flex flex-wrap h-auto min-h-9 items-center gap-4 sm:col-span-2 lg:col-span-1">
          <Checkbox checked={pinned} onCheckedChange={setPinned} label={t('admin.users.pinnedLabel')} />
          <Checkbox checked={adminOnly} onCheckedChange={setAdminOnly} label={t('admin.users.adminOnlyLabel')} />
        </div>
      </div>

      <div className="flex flex-col divide-y divide-border-soft">
        {PLATFORM_ORDER.map((p) => {
          const dirty = isDirty(p);
          const needsSecret = p === 'qoj';
          return (
            <div
              key={p}
              className={cn(
                'grid grid-cols-1 gap-2 py-3 md:items-center',
                needsSecret
                  ? 'md:grid-cols-[132px_minmax(0,1fr)_minmax(0,1fr)_auto]'
                  : 'md:grid-cols-[132px_minmax(0,1fr)_auto]',
                dirty && 'bg-[var(--warn-bg)]/40 -mx-2 px-2 rounded-[var(--radius-sm)]',
              )}
            >
              <span className="inline-flex items-center gap-2 text-sm font-medium text-foreground">
                <PlatformDot platform={p} />
                <span>{getPlatformName(p, locale)}</span>
              </span>
              <Input
                value={bindings[p].account}
                placeholder={getPlatformHint(p, locale)}
                aria-label={`${getPlatformName(p, locale)} account`}
                onChange={(e) => setBindings((prev) => ({ ...prev, [p]: { ...prev[p], account: e.target.value } }))}
                onKeyDown={(e) => { if (e.key === 'Enter') void saveBinding(p); }}
              />
              {needsSecret && (
                <PasswordInput
                  value={bindings[p].secret}
                  placeholder={getPlatformSecretHint(p, locale)}
                  aria-label="QOJ Cookie"
                  onChange={(e) => setBindings((prev) => ({ ...prev, [p]: { ...prev[p], secret: e.target.value } }))}
                  onKeyDown={(e) => { if (e.key === 'Enter') void saveBinding(p); }}
                />
              )}
              <Button variant={dirty ? 'default' : 'ghost'} size="xs" onClick={() => void saveBinding(p)}>
                {t('common.save')}
              </Button>
            </div>
          );
        })}
      </div>

      <div className="flex flex-col gap-2 rounded-[var(--radius-md)] border border-border-soft bg-surface/50 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong className="text-xs font-semibold text-foreground">{t('admin.users.jsonBulk')}</strong>
          <div className="flex gap-2">
            <Button
              variant="ghost"
              size="xs"
              onClick={() => {
                navigator.clipboard.writeText(jsonText)
                  .then(() => showToast(t('common.copied'), { tone: 'success' }))
                  .catch(() => showToast(t('common.copyFailed'), { tone: 'error' }));
              }}
            >
              <CopyIcon size={12} trigger="parent" />
              <span>{t('admin.users.jsonCopy')}</span>
            </Button>
            <Button variant="secondary" size="xs" onClick={() => void importJson()}>
              {t('admin.users.jsonApply')}
            </Button>
          </div>
        </div>
        <Textarea value={jsonText} onChange={(e) => setJsonText(e.target.value)} spellCheck={false} className="font-mono text-xs" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--bad-border)] bg-[var(--bad-bg)] p-3">
        <span className="text-xs text-muted-foreground">{t('admin.users.clearConfirmDesc')}</span>
        <div className="flex gap-2">
          <Button variant="destructive-outline" size="xs" onClick={() => void clearData()}>
            {t('admin.users.clearData')}
          </Button>
          <Button variant="destructive" size="xs" onClick={() => void removeUser()}>
            <TrashIcon size={12} trigger="parent" />
            <span>{t('admin.users.deleteUser')}</span>
          </Button>
        </div>
      </div>
    </Card>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Groups Tab
// ─────────────────────────────────────────────────────────────────────────────

function GroupsTab({ overview, reload }: { overview: AdminOverview; reload: () => Promise<void> }) {
  const { t } = useI18n();
  const confirm = useConfirm();
  const [name, setName] = useState('');
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      await adminApi.upsertGroup(null, name.trim());
      setName('');
      showToast(t('common.saved'), { tone: 'success' });
      await reload();
    } catch (err) {
      showToast(errText(err), { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitleGroup eyebrow="GROUPS" title={t('admin.tab.groups')} />
      </CardHeader>
      <form onSubmit={add} className="flex flex-wrap max-w-md items-center gap-2">
        <Input className="min-w-[160px] flex-1" placeholder={t('admin.groups.namePlaceholder')} value={name} onChange={(e) => setName(e.target.value)} />
        <Button type="submit" variant="default" size="sm" loading={busy} disabled={!name.trim()}>
          <PlusIcon size={14} trigger="parent" />
          <span>{t('admin.groups.new')}</span>
        </Button>
      </form>
      <div className="flex flex-col divide-y divide-border-soft">
        {overview.groups.map((g) => {
          const count = overview.users.filter((u) => u.groupId === g.id).length;
          const draft = edits[g.id] ?? g.name;
          const trimmed = draft.trim();
          const dirty = trimmed !== g.name;
          return (
            <div key={g.id} className="flex flex-wrap items-center gap-3 py-3">
              <Input
                value={draft}
                onChange={(e) => setEdits((prev) => ({ ...prev, [g.id]: e.target.value }))}
                className="min-w-[160px] flex-1 sm:max-w-xs"
              />
              <Badge variant="neutral" className="font-mono tabular-nums">
                {count} {t('common.usersUnit')}
              </Badge>
              <div className="ml-auto flex gap-2">
                <Button
                  variant={dirty ? 'default' : 'secondary'}
                  size="xs"
                  disabled={!dirty || !trimmed}
                  onClick={async () => {
                    try {
                      await adminApi.upsertGroup(g.id, trimmed);
                      setEdits((prev) => { const next = { ...prev }; delete next[g.id]; return next; });
                      showToast(t('common.saved'), { tone: 'success' });
                      await reload();
                    } catch (err) {
                      showToast(errText(err), { tone: 'error' });
                    }
                  }}
                >
                  {t('common.save')}
                </Button>
                <Button
                  variant="destructive-outline"
                  size="xs"
                  onClick={async () => {
                    const ok = await confirm({
                      title: t('admin.groups.deleteConfirmTitle', { name: g.name }),
                      description: t('admin.groups.deleteConfirmDesc'),
                      confirmLabel: t('common.delete'),
                      destructive: true,
                    });
                    if (!ok) return;
                    try {
                      await adminApi.deleteGroup(g.id);
                      showToast(t('common.saved'), { tone: 'success' });
                      await reload();
                    } catch (err) {
                      showToast(errText(err), { tone: 'error' });
                    }
                  }}
                >
                  <TrashIcon size={12} trigger="parent" />
                  <span>{t('common.delete')}</span>
                </Button>
              </div>
            </div>
          );
        })}
        {!overview.groups.length && <EmptyState icon="inbox" size="sm" title={t('common.noData')} />}
      </div>
    </Card>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Schedule & Proxy Tab
// ─────────────────────────────────────────────────────────────────────────────

function slotPreview(schedule: ScheduleSettings, count = 4) {
  const startHour = Math.min(23, Math.max(0, Math.floor(Number(schedule.startHour) || 0)));
  const intervalHours = Math.min(24, Math.max(1, Math.floor(Number(schedule.intervalHours) || 1)));
  const cands: number[] = [];
  const now = Date.now();
  const utc8Now = now + 8 * 3600 * 1000;
  const localMidnightUtc = Math.floor(utc8Now / 86400000) * 86400000;
  for (let d = -1; d <= 2; d++) {
    const dayStartUtc = localMidnightUtc + d * 86400000 - 8 * 3600 * 1000;
    for (let hour = startHour; hour < 24; hour += intervalHours) {
      cands.push(dayStartUtc + hour * 3600 * 1000);
    }
  }
  cands.sort((a, b) => a - b);
  return cands.filter((ts) => ts > now).slice(0, count).map((ts) => new Date(ts));
}

function ScheduleTab({
  settings,
  clist,
  reload,
  onGoMonitor,
}: {
  settings: AdminOverview['settings'];
  clist?: ClistStatus;
  reload: () => Promise<void>;
  onGoMonitor: () => void;
}) {
  const { t, locale } = useI18n();
  const confirm = useConfirm();
  const [form, setForm] = useState<ScheduleSettings>(settings.schedule);
  const [defaultPeriod, setDefaultPeriod] = useState<CardPeriod>(settings.summary?.defaultPeriod || 'week');
  const [maxRangeDays, setMaxRangeDays] = useState<number>(settings.query?.maxRangeDays ?? 0);
  const [difficultyScheme, setDifficultyScheme] = useState<DifficultyScheme>(settings.difficulty?.scheme || 'clist');
  const [schemeBusy, setSchemeBusy] = useState(false);
  const [schemeFeedback, setSchemeFeedback] = useState<{ text: string; ok: boolean } | null>(null);
  const [clistKey, setClistKey] = useState('');
  const [clistBusy, setClistBusy] = useState(false);
  const [clistFeedback, setClistFeedback] = useState<{ text: string; ok: boolean } | null>(null);
  const [luoguCookie, setLuoguCookie] = useState('');
  const [luoguBusy, setLuoguBusy] = useState(false);
  const [luoguFeedback, setLuoguFeedback] = useState<{ text: string; ok: boolean } | null>(null);
  const [proxy, setProxy] = useState<ProxySettings>(() => ({ ...emptyProxy(), ...(settings.proxy || {}) }));
  const [ovPlatform, setOvPlatform] = useState<Platform | ''>('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; ok: boolean } | null>(null);
  const [syncAllRemaining, setSyncAllRemaining] = useState(0);
  const [syncAllBusy, setSyncAllBusy] = useState(false);

  const override = ovPlatform ? proxy.by_platform?.[ovPlatform] : undefined;
  const activeMode: ProxyMode = ovPlatform ? (override?.mode || 'direct') : proxy.mode;
  const activeHost = ovPlatform ? (override?.host || '') : proxy.host;
  const activePort = ovPlatform ? (override?.port || 0) : proxy.port;
  const activeUser = ovPlatform ? (override?.username || '') : proxy.username;
  const activePass = ovPlatform ? (override?.password || '') : proxy.password;

  const setProxyField = (key: 'host' | 'port' | 'username' | 'password', value: string | number) => {
    if (!ovPlatform) { setProxy((prev) => ({ ...prev, [key]: value })); return; }
    setProxy((prev) => {
      const byPlatform = { ...(prev.by_platform || {}) };
      const cur: ProxyEntry = byPlatform[ovPlatform] || { mode: prev.mode === 'direct' ? 'http' : prev.mode, host: prev.host, port: prev.port, username: prev.username, password: prev.password };
      byPlatform[ovPlatform] = { ...cur, [key]: value };
      return { ...prev, by_platform: byPlatform };
    });
  };

  const setProxyMode = (mode: ProxyMode) => {
    if (!ovPlatform) { setProxy((prev) => ({ ...prev, mode })); return; }
    setProxy((prev) => {
      const byPlatform = { ...(prev.by_platform || {}) };
      const cur: ProxyEntry = byPlatform[ovPlatform] || { mode, host: prev.host, port: prev.port, username: prev.username, password: prev.password };
      byPlatform[ovPlatform] = { ...cur, mode };
      return { ...prev, by_platform: byPlatform };
    });
  };

  const clearOverride = () => {
    if (!ovPlatform) return;
    setProxy((prev) => {
      const byPlatform = { ...(prev.by_platform || {}) };
      delete byPlatform[ovPlatform];
      return { ...prev, by_platform: byPlatform };
    });
  };

  const preview = useMemo(() => slotPreview(form), [form]);

  const pollHealth = useCallback(async () => {
    if (document.hidden) return;
    try {
      const h = await api.health();
      setSyncAllRemaining(h.scheduler?.sync_all_remaining || 0);
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    void pollHealth();
  }, [pollHealth]);

  // Poll health only when a bulk sync is actually in progress
  useEffect(() => {
    if (syncAllRemaining <= 0) return;
    const timer = setInterval(() => void pollHealth(), 3000);
    return () => clearInterval(timer);
  }, [syncAllRemaining, pollHealth]);

  // 补全队列运行时定期刷新状态（仅在当前标签页可见时轮询）
  useEffect(() => {
    if (!clist?.running) return;
    const timer = setInterval(() => {
      if (!document.hidden) void reload();
    }, 3000);
    return () => clearInterval(timer);
  }, [clist?.running, reload]);

  const clistConfigured = !!(settings.clist?.api_key_set ?? clist?.api_key_set);
  const clistKeyHint = settings.clist?.api_key_hint || clist?.api_key_hint || '';
  const clistSource = settings.clist?.source || clist?.source || 'none';
  const clistError = clist?.error || clist?.last_error || settings.clist?.last_error || null;
  const luoguConfigured = !!settings.luogu?.cookie_set;
  const luoguCookieHint = settings.luogu?.cookie_hint || '';
  const luoguHasAuthPair = settings.luogu?.has_auth_pair !== false;
  const luoguSource = settings.luogu?.source || 'none';

  const testLuoguCookie = async () => {
    setLuoguBusy(true);
    setLuoguFeedback(null);
    try {
      const r = await adminApi.testLuoguCookie();
      setLuoguFeedback({ text: t('admin.luogu.testOk', { ms: r.latency_ms }), ok: true });
    } catch (e) {
      setLuoguFeedback({ text: errText(e), ok: false });
    } finally {
      setLuoguBusy(false);
    }
  };

  const saveLuoguCookie = async () => {
    if (!luoguCookie.trim()) return;
    setLuoguBusy(true);
    setLuoguFeedback(null);
    try {
      await adminApi.saveSettings({ luogu: { cookie: luoguCookie.trim() } });
      setLuoguCookie('');
      setLuoguFeedback({ text: t('common.saved'), ok: true });
      showToast(t('common.saved'), { tone: 'success' });
      await reload();
    } catch (e) {
      setLuoguFeedback({ text: errText(e), ok: false });
    } finally {
      setLuoguBusy(false);
    }
  };

  const clearLuoguCookie = async () => {
    const ok = await confirm({
      title: t('admin.luogu.clearConfirmTitle'),
      description: t('admin.luogu.clearConfirmDesc'),
      confirmLabel: t('admin.luogu.clear'),
      destructive: true,
    });
    if (!ok) return;
    setLuoguBusy(true);
    setLuoguFeedback(null);
    try {
      await adminApi.saveSettings({ luogu: { clear_cookie: true } });
      setLuoguFeedback({ text: t('common.saved'), ok: true });
      showToast(t('common.saved'), { tone: 'success' });
      await reload();
    } catch (e) {
      setLuoguFeedback({ text: errText(e), ok: false });
    } finally {
      setLuoguBusy(false);
    }
  };

  const saveScheme = async (next: DifficultyScheme) => {
    setDifficultyScheme(next);
    setSchemeBusy(true);
    setSchemeFeedback(null);
    try {
      await adminApi.saveSettings({ difficulty: { scheme: next } });
      setSchemeFeedback({ text: t('common.saved'), ok: true });
      showToast(t('common.saved'), { tone: 'success' });
      await reload();
    } catch (e) {
      setSchemeFeedback({ text: errText(e), ok: false });
    } finally {
      setSchemeBusy(false);
    }
  };

  const testClistKey = async () => {
    setClistBusy(true);
    setClistFeedback(null);
    try {
      const r = await adminApi.testClistKey();
      setClistFeedback({ text: t('admin.diff.clistTestOk', { ms: r.latency_ms }), ok: true });
    } catch (e) {
      setClistFeedback({ text: errText(e), ok: false });
    } finally {
      setClistBusy(false);
    }
  };

  const saveClistKey = async () => {
    if (!clistKey.trim()) return;
    setClistBusy(true);
    setClistFeedback(null);
    try {
      await adminApi.saveSettings({ clist: { api_key: clistKey.trim() } });
      setClistKey('');
      setClistFeedback({ text: t('common.saved'), ok: true });
      showToast(t('common.saved'), { tone: 'success' });
      await reload();
    } catch (e) {
      setClistFeedback({ text: errText(e), ok: false });
    } finally {
      setClistBusy(false);
    }
  };

  const clearClistKey = async () => {
    const ok = await confirm({
      title: t('admin.diff.clistClearConfirmTitle'),
      description: t('admin.diff.clistClearConfirmDesc'),
      confirmLabel: t('admin.diff.clistClear'),
      destructive: true,
    });
    if (!ok) return;
    setClistBusy(true);
    setClistFeedback(null);
    try {
      await adminApi.saveSettings({ clist: { clear_api_key: true } });
      setClistFeedback({ text: t('common.saved'), ok: true });
      showToast(t('common.saved'), { tone: 'success' });
      await reload();
    } catch (e) {
      setClistFeedback({ text: errText(e), ok: false });
    } finally {
      setClistBusy(false);
    }
  };

  const refreshClist = async () => {
    setClistBusy(true);
    setClistFeedback(null);
    try {
      const status = await adminApi.clistRefresh(true);
      showToast(t('admin.diff.clistQueue', {
        n: status.queued ?? status.session_total ?? 0,
        done: status.processed ?? 0,
        total: status.session_total ?? 0,
      }), { tone: 'info' });
      await reload();
    } catch (e) {
      setClistFeedback({ text: errText(e), ok: false });
    } finally {
      setClistBusy(false);
    }
  };

  const saveAll = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      await adminApi.saveSettings({ schedule: form, summary: { defaultPeriod }, query: { maxRangeDays }, proxy, difficulty: { scheme: difficultyScheme } });
      setFeedback({ text: t('common.saved'), ok: true });
      showToast(t('common.saved'), { tone: 'success' });
      await reload();
    } catch (e) {
      setFeedback({ text: errText(e), ok: false });
    } finally {
      setBusy(false);
    }
  };

  const runSyncAll = async (full: boolean) => {
    if (full) {
      const ok = await confirm({
        title: t('admin.schedule.syncAllFullConfirmTitle'),
        description: t('admin.schedule.syncAllFullConfirmDesc'),
        confirmLabel: t('admin.schedule.syncAllFull'),
        destructive: true,
      });
      if (!ok) return;
    }
    setSyncAllBusy(true);
    try {
      const r = await adminApi.syncAll(full);
      showToast(`${r.enqueued} queued${r.skipped ? `, ${r.skipped} skipped` : ''}`, { tone: 'success' });
      await pollHealth();
    } catch (e) {
      showToast(errText(e), { tone: 'error' });
    } finally {
      setSyncAllBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitleGroup eyebrow="AUTO SYNC" title={t('admin.schedule.title')} description={t('admin.schedule.desc')} />
          <label className="inline-flex items-center gap-2 text-xs font-medium text-foreground">
            <Switch checked={form.enabled} onCheckedChange={(v) => setForm({ ...form, enabled: v })} />
            <span>{t('admin.schedule.enable')}</span>
          </label>
        </CardHeader>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t('admin.schedule.startHour')}>
            <Input
              type="number"
              min={0}
              max={23}
              value={form.startHour}
              onChange={(e) => setForm({ ...form, startHour: Math.min(23, Math.max(0, Math.floor(Number(e.target.value) || 0))) })}
              className="font-mono"
            />
          </Field>
          <Field label={t('admin.schedule.interval')}>
            <Input
              type="number"
              min={1}
              max={24}
              value={form.intervalHours}
              onChange={(e) => setForm({ ...form, intervalHours: Math.min(24, Math.max(1, Math.floor(Number(e.target.value) || 1))) })}
              className="font-mono"
            />
          </Field>
          <Field label={t('admin.schedule.stagger')}>
            <Input
              type="number"
              min={0}
              max={720}
              value={form.userStaggerMinutes}
              onChange={(e) => setForm({ ...form, userStaggerMinutes: Math.min(720, Math.max(0, Math.floor(Number(e.target.value) || 0))) })}
              className="font-mono"
            />
          </Field>
        </div>
        <div className="rounded-[var(--radius-md)] bg-secondary/60 p-3">
          <span className="mb-1 block font-mono text-[0.6875rem] uppercase tracking-wider text-subtle">
            {t('admin.schedule.preview')}
          </span>
          <div className="flex flex-wrap gap-2 font-mono text-xs tabular-nums text-foreground">
            {preview.map((at, i) => (
              <Badge key={i} variant="outline">{at.toLocaleString(locale, { hour12: false })}</Badge>
            ))}
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader>
          <CardTitleGroup eyebrow="MANUAL SYNC ALL" title={t('admin.schedule.syncAllTitle')} />
          {syncAllRemaining > 0 && (
            <Badge variant="warn" className="font-mono tabular-nums">
              {t('admin.schedule.remaining', { n: syncAllRemaining })}
            </Badge>
          )}
        </CardHeader>
        <div className="flex flex-wrap gap-2">
          <Button variant="default" size="sm" loading={syncAllBusy || syncAllRemaining > 0} onClick={() => void runSyncAll(false)}>
            <RefreshIcon size={14} trigger="parent" />
            <span>{t('admin.schedule.syncAllInc')}</span>
          </Button>
          <Button variant="outline" size="sm" disabled={syncAllBusy || syncAllRemaining > 0} onClick={() => void runSyncAll(true)}>
            {t('admin.schedule.syncAllFull')}
          </Button>
          <Button variant="ghost" size="sm" onClick={onGoMonitor}>
            <ActivityIcon size={14} trigger="parent" />
            <span>{t('admin.tab.monitor')}</span>
          </Button>
        </div>
      </Card>

      <Card>
        <CardHeader>
          <CardTitleGroup eyebrow="OUTBOUND PROXY" title={t('admin.schedule.proxyTitle')} />
        </CardHeader>
        <div className="flex flex-wrap gap-2">
          <Button variant={ovPlatform === '' ? 'default' : 'outline'} size="xs" onClick={() => setOvPlatform('')}>
            {t('admin.schedule.proxyGlobal')}
          </Button>
          {PLATFORM_ORDER.map((p) => {
            const hasOv = !!proxy.by_platform?.[p];
            return (
              <Button
                key={p}
                variant={ovPlatform === p ? 'default' : 'outline'}
                size="xs"
                className={hasOv ? 'border-dashed' : undefined}
                onClick={() => setOvPlatform(p)}
              >
                <PlatformDot platform={p} />
                <span>{getPlatformName(p, locale)}</span>
              </Button>
            );
          })}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
          <Field label={t('admin.schedule.proxyMode')}>
            <Select
              value={activeMode}
              onValueChange={(v) => setProxyMode(v as ProxyMode)}
              options={[
                { value: 'direct', label: t('admin.schedule.proxyDirect') },
                { value: 'http', label: 'HTTP' },
                { value: 'https', label: 'HTTPS' },
                { value: 'socks5', label: 'SOCKS5' },
              ]}
            />
          </Field>
          {activeMode !== 'direct' && (
            <>
              <Field label={t('admin.schedule.proxyHost')}>
                <Input value={activeHost} placeholder="127.0.0.1" onChange={(e) => setProxyField('host', e.target.value)} />
              </Field>
              <Field label={t('admin.schedule.proxyPort')}>
                <Input type="number" min={1} max={65535} value={activePort || ''} placeholder="7890" onChange={(e) => setProxyField('port', Number(e.target.value))} className="font-mono" />
              </Field>
              <Field label={t('admin.schedule.proxyUser')}>
                <Input value={activeUser} autoComplete="off" onChange={(e) => setProxyField('username', e.target.value)} />
              </Field>
              <Field label={t('admin.schedule.proxyPass')}>
                <PasswordInput value={activePass} autoComplete="new-password" onChange={(e) => setProxyField('password', e.target.value)} />
              </Field>
            </>
          )}
        </div>
        {ovPlatform && override && (
          <div>
            <Button variant="ghost" size="xs" onClick={clearOverride}>
              {t('admin.schedule.proxyClearOverride')}
            </Button>
          </div>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitleGroup eyebrow="DEFAULT PERIOD" title={t('admin.schedule.defaultPeriod')} />
        </CardHeader>
        <Segmented
          size="sm"
          value={defaultPeriod}
          onValueChange={(v) => setDefaultPeriod(v as CardPeriod)}
          options={PERIODS.map((p) => ({ value: p.value, label: getPeriodLabel(p.value, locale) }))}
        />
        <Field label={t('admin.schedule.maxRangeDays')} hint={t('admin.schedule.maxRangeDaysHint')}>
          <Input
            type="number"
            min={0}
            max={36500}
            value={maxRangeDays}
            placeholder="0"
            onChange={(e) => setMaxRangeDays(Math.min(36500, Math.max(0, Math.floor(Number(e.target.value) || 0))))}
            className="font-mono"
          />
        </Field>
        <div className="flex flex-wrap items-center gap-3 border-t border-border-soft pt-3">
          <Button variant="default" size="sm" loading={busy} onClick={() => void saveAll()}>
            <SaveIcon size={14} trigger="parent" />
            <span>{t('admin.schedule.saveBtn')}</span>
          </Button>
          {feedback && (
            <InlineNotice tone={feedback.ok ? 'success' : 'error'} className="flex-1">
              {feedback.text}
            </InlineNotice>
          )}
        </div>
      </Card>

      <Card>
        <CardHeader>
          <CardTitleGroup eyebrow="DIFFICULTY SCORE" title={t('admin.diff.title')} description={t('admin.diff.desc')} />
        </CardHeader>
        <div className="flex flex-col gap-3">
          <Field label={t('admin.diff.scheme')}>
            <Segmented
              size="sm"
              value={difficultyScheme}
              onValueChange={(v) => void saveScheme(v as DifficultyScheme)}
              options={[
                { value: 'native', label: t('admin.diff.schemeA') },
                { value: 'clist', label: t('admin.diff.schemeB') },
              ]}
            />
          </Field>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {difficultyScheme === 'clist' ? t('admin.diff.schemeBNote') : t('admin.diff.schemeANote')}
          </p>
          {difficultyScheme === 'clist' && !clistConfigured && (
            <InlineNotice tone="warning">{t('admin.diff.clistNotConfigured')}</InlineNotice>
          )}
          {difficultyScheme === 'native' && (
            <p className="text-xs text-subtle">{t('admin.diff.clistSchemeANoKey')}</p>
          )}
          {schemeBusy && <Skeleton className="h-8 w-28" />}
          {schemeFeedback && <InlineNotice tone={schemeFeedback.ok ? 'success' : 'error'}>{schemeFeedback.text}</InlineNotice>}
        </div>
      </Card>

      <Card>
        <CardHeader>
          <CardTitleGroup eyebrow="LUOGU COOKIE" title={t('admin.luogu.title')} description={t('admin.luogu.desc')} />
          <Badge variant={luoguConfigured && luoguHasAuthPair ? 'ok' : 'warn'}>
            {luoguConfigured
              ? (luoguSource === 'env'
                  ? t('admin.luogu.env', { hint: luoguCookieHint })
                  : (luoguHasAuthPair
                      ? t('admin.luogu.set', { hint: luoguCookieHint })
                      : t('admin.luogu.partial', { hint: luoguCookieHint })))
              : t('admin.luogu.unset')}
          </Badge>
        </CardHeader>
        <div className="flex flex-col gap-3">
          {luoguConfigured && !luoguHasAuthPair && (
            <InlineNotice tone="warning">{t('admin.luogu.partialNotice')}</InlineNotice>
          )}
          <div className="flex flex-col gap-2 rounded-[var(--radius-sm)] border border-border-soft bg-surface/60 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-foreground">{t('admin.luogu.scriptTitle')}</div>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{t('admin.luogu.scriptDesc')}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href="/luogu-cookie-helper.user.js"
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] bg-primary px-3 text-xs font-medium text-primary-foreground shadow-[var(--shadow-xs)] transition-opacity hover:opacity-90"
              >
                <FileTextIcon size={14} />
                <span>{t('admin.luogu.scriptInstall')}</span>
              </a>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const url = `${window.location.origin}/luogu-cookie-helper.user.js`;
                  void (async () => {
                    try {
                      await navigator.clipboard.writeText(url);
                      showToast(t('admin.luogu.scriptUrlCopied'), { tone: 'success' });
                    } catch {
                      window.prompt(t('admin.luogu.scriptCopyUrl'), url);
                    }
                  })();
                }}
              >
                <CopyIcon size={14} trigger="parent" />
                <span>{t('admin.luogu.scriptCopyUrl')}</span>
              </Button>
              <a
                href="https://www.luogu.com.cn/"
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted"
              >
                <Link2Icon size={14} />
                <span>{t('admin.luogu.scriptOpenLuogu')}</span>
              </a>
            </div>
            <p className="text-[0.6875rem] leading-relaxed text-subtle">{t('admin.luogu.scriptSteps')}</p>
          </div>
          <Field label={t('admin.luogu.cookie')} hint={t('admin.luogu.help')}>
            <PasswordInput
              value={luoguCookie}
              placeholder={t('admin.luogu.placeholder')}
              autoComplete="off"
              onChange={(e) => setLuoguCookie(e.target.value)}
            />
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="default" size="sm" loading={luoguBusy} disabled={!luoguCookie.trim()} onClick={() => void saveLuoguCookie()}>
              <SaveIcon size={14} trigger="parent" />
              <span>{t('admin.luogu.save')}</span>
            </Button>
            <Button variant="outline" size="sm" loading={luoguBusy} disabled={!luoguConfigured} onClick={() => void testLuoguCookie()}>
              <ActivityIcon size={14} trigger="parent" />
              <span>{t('admin.luogu.test')}</span>
            </Button>
            {luoguConfigured && luoguSource !== 'env' && (
              <Button variant="ghost" size="sm" disabled={luoguBusy} onClick={() => void clearLuoguCookie()}>
                {t('admin.luogu.clear')}
              </Button>
            )}
          </div>
          {luoguFeedback && <InlineNotice tone={luoguFeedback.ok ? 'success' : 'error'}>{luoguFeedback.text}</InlineNotice>}
        </div>
      </Card>

      <Card>
        <CardHeader>
          <CardTitleGroup eyebrow="CLIST API" title={t('admin.diff.clistTitle')} description={t('admin.diff.clistDesc')} />
          <Badge variant={clistConfigured ? 'ok' : 'warn'}>
            {clistConfigured
              ? t(clistSource === 'env' ? 'admin.diff.clistKeyEnv' : 'admin.diff.clistKeySet', { hint: clistKeyHint })
              : t('admin.diff.clistKeyUnset')}
          </Badge>
        </CardHeader>
        <div className="flex flex-col gap-3">
          <Field label={t('admin.diff.clistKey')} hint={t('admin.diff.clistKeyHelp')}>
            <PasswordInput
              value={clistKey}
              placeholder={t('admin.diff.clistKeyPlaceholder')}
              autoComplete="off"
              onChange={(e) => setClistKey(e.target.value)}
            />
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="default" size="sm" loading={clistBusy} disabled={!clistKey.trim()} onClick={() => void saveClistKey()}>
              <SaveIcon size={14} trigger="parent" />
              <span>{t('admin.diff.clistSave')}</span>
            </Button>
            {clistConfigured && clistSource !== 'env' && (
              <Button variant="ghost" size="sm" disabled={clistBusy} onClick={() => void clearClistKey()}>
                {t('admin.diff.clistClear')}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              loading={clistBusy || !!clist?.running}
              disabled={!clistConfigured || difficultyScheme !== 'clist'}
              onClick={() => void refreshClist()}
            >
              <RefreshIcon size={14} trigger="parent" />
              <span>{clist?.running ? t('admin.diff.clistRunning') : t('admin.diff.clistRefresh')}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              loading={clistBusy}
              disabled={!clistConfigured}
              onClick={() => void testClistKey()}
            >
              <ActivityIcon size={14} trigger="parent" />
              <span>{t('admin.diff.clistTest')}</span>
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="font-mono tabular-nums">
              {t('admin.diff.clistStatus', {
                rated: Number(clist?.rated || 0).toLocaleString(locale),
                covered: Number(clist?.covered_problems || 0).toLocaleString(locale),
                total: Number(clist?.total_problems || 0).toLocaleString(locale),
                cached: Number(clist?.cached || 0).toLocaleString(locale),
              })}
            </span>
            {(clist?.running || (clist?.session_total || 0) > 0) && (
              <Badge variant="outline" className="font-mono tabular-nums">
                {t('admin.diff.clistQueue', {
                  n: Number(clist?.queued || 0),
                  done: Number(clist?.processed || 0),
                  total: Number(clist?.session_total || 0),
                })}
              </Badge>
            )}
          </div>
          {clistError && (
            <InlineNotice tone="error">{t('admin.diff.clistError', { msg: clistError })}</InlineNotice>
          )}
          {clistFeedback && <InlineNotice tone={clistFeedback.ok ? 'success' : 'error'}>{clistFeedback.text}</InlineNotice>}
        </div>
      </Card>

      <Card>
        <CardHeader>
          <CardTitleGroup eyebrow="WEEKLY REPORT & WEBHOOK" title={t('admin.notify.title')} />
        </CardHeader>
        <NotifyForm settings={settings.notify} reload={reload} />
      </Card>
    </div>
  );
}

function NotifyForm({ settings, reload }: { settings: NotifySettings; reload: () => Promise<void> }) {
  const { t, locale } = useI18n();
  const [form, setForm] = useState<NotifySettings>(settings);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reports, setReports] = useState<WeeklyReport[] | null>(null);
  const [reportBusy, setReportBusy] = useState(false);

  // Only resync when user has no unsaved edits (fixes prior reload clobbering bug!)
  useEffect(() => {
    if (!dirty) setForm(settings);
  }, [settings, dirty]);

  const patch = (next: Partial<NotifySettings>) => {
    setDirty(true);
    setForm((prev) => ({ ...prev, ...next }));
  };

  const save = async () => {
    setBusy(true);
    try {
      await adminApi.saveSettings({ notify: form });
      setDirty(false);
      showToast(t('common.saved'), { tone: 'success' });
      await reload();
    } catch (e) {
      showToast(errText(e), { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    try {
      await adminApi.testWebhook();
      showToast(t('admin.notify.test'), { tone: 'success' });
    } catch (e) {
      showToast(errText(e), { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const loadReports = async () => {
    try { setReports(await adminApi.listReports(10)); }
    catch (e) { showToast(errText(e), { tone: 'error' }); }
  };

  const generate = async () => {
    setReportBusy(true);
    try {
      const r = await adminApi.generateReport();
      showToast(`${r.week_start} ~ ${r.week_end}`, { tone: 'success' });
      await loadReports();
    } catch (e) {
      showToast(errText(e), { tone: 'error' });
    } finally {
      setReportBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end">
        <div className="flex h-9 items-center">
          <Checkbox checked={form.weekly_report} onCheckedChange={(v) => patch({ weekly_report: v })} label={t('admin.notify.weekly')} />
        </div>
        <Field label={t('admin.notify.idleDays')}>
          <Input type="number" min={1} max={365} value={form.idle_days} onChange={(e) => patch({ idle_days: Math.max(1, Number(e.target.value) || 1) })} className="font-mono" />
        </Field>
        <Field label={t('admin.notify.type')}>
          <Select
            value={form.webhook_type}
            onValueChange={(v) => patch({ webhook_type: v as NotifySettings['webhook_type'] })}
            options={[
              { value: 'generic', label: 'Generic JSON' },
              { value: 'wecom', label: 'WeCom' },
              { value: 'dingtalk', label: 'DingTalk' },
              { value: 'feishu', label: 'Feishu' },
            ]}
          />
        </Field>
        <Field label={t('admin.notify.url')}>
          <Input value={form.webhook_url} placeholder="https://…" onChange={(e) => patch({ webhook_url: e.target.value })} />
        </Field>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button variant="default" size="sm" loading={busy} onClick={() => void save()}>
          <SaveIcon size={14} trigger="parent" />
          <span>{t('admin.notify.save')}</span>
        </Button>
        <Button variant="outline" size="sm" disabled={busy || !form.webhook_url} onClick={() => void test()}>
          <BellIcon size={14} trigger="parent" />
          <span>{t('admin.notify.test')}</span>
        </Button>
        <Button variant="secondary" size="sm" loading={reportBusy} onClick={() => void generate()}>
          <FileTextIcon size={14} trigger="parent" />
          <span>Generate</span>
        </Button>
        <Button variant="ghost" size="sm" onClick={() => void loadReports()}>
          <RefreshIcon size={14} trigger="parent" />
          <span>History</span>
        </Button>
      </div>

      {reports && (
        <div className="flex flex-col divide-y divide-border-soft rounded-[var(--radius-md)] border border-border-soft p-2">
          {reports.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-3 py-2 text-xs">
              <FileTextIcon size={14} trigger="none" className="text-subtle" />
              <strong className="font-mono">{r.week_start} ~ {r.week_end}</strong>
              <span className="font-mono text-subtle">
                {new Date(r.generated_at * 1000).toLocaleString(locale, { hour12: false })} · {r.totals.cur} {t('common.problemsUnit')}
              </span>
              <Button
                variant="ghost"
                size="xs"
                className="ml-auto"
                disabled={!form.webhook_url}
                onClick={async () => {
                  try { await adminApi.pushReport(r.id); showToast(t('common.saved'), { tone: 'success' }); }
                  catch (e) { showToast(errText(e), { tone: 'error' }); }
                }}
              >
                Push
              </Button>
            </div>
          ))}
          {!reports.length && <EmptyState size="sm" icon="file" title={t('common.noData')} />}
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Security, Theme, Backups & Shares Tab
// ─────────────────────────────────────────────────────────────────────────────

function SecurityTab({
  overview,
  username,
  onLogout,
  reload,
  onChangeTheme,
}: {
  overview: AdminOverview;
  username: string;
  onLogout: () => void;
  reload: () => Promise<void>;
  onChangeTheme: (next: ThemeName) => void;
}) {
  const { t } = useI18n();
  const [oldPassword, setOld] = useState('');
  const [newPassword, setNew] = useState('');
  const [repeat, setRepeat] = useState('');
  const [pwMsg, setPwMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [themeVal, setThemeVal] = useState<ThemeName>(overview.settings.theme || 'light');
  const [themeMsg, setThemeMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const change = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== repeat) {
      setPwMsg({ text: 'Passwords do not match', ok: false });
      return;
    }
    try {
      await adminApi.changePassword(oldPassword, newPassword);
      setPwMsg({ text: t('common.saved'), ok: true });
      setOld(''); setNew(''); setRepeat('');
    } catch (err) {
      setPwMsg({ text: errText(err), ok: false });
    }
  };

  const saveTheme = async (next: ThemeName) => {
    setThemeVal(next);
    setThemeMsg(null);
    onChangeTheme(next);
    try {
      await adminApi.saveSettings({ theme: next });
      setThemeMsg({ text: t('common.saved'), ok: true });
      await reload();
    } catch (err) {
      setThemeMsg({ text: errText(err), ok: false });
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitleGroup eyebrow={username} title={t('admin.security.passwordTitle')} />
          </CardHeader>
          <form onSubmit={change} className="flex flex-col gap-3">
            <Field label={t('admin.security.oldPass')}>
              <PasswordInput value={oldPassword} onChange={(e) => setOld(e.target.value)} />
            </Field>
            <Field label={t('admin.security.newPass')}>
              <PasswordInput value={newPassword} onChange={(e) => setNew(e.target.value)} />
            </Field>
            <Field label={t('common.confirm')}>
              <PasswordInput value={repeat} onChange={(e) => setRepeat(e.target.value)} />
            </Field>
            {pwMsg && <InlineNotice tone={pwMsg.ok ? 'success' : 'error'}>{pwMsg.text}</InlineNotice>}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="default" size="sm" disabled={!oldPassword || newPassword.length < 6}>
                {t('admin.security.updatePass')}
              </Button>
              <Button variant="ghost" size="sm" onClick={async () => { await adminApi.logout().catch(() => {}); onLogout(); }}>
                <LogOutIcon size={14} trigger="parent" />
                <span>{t('admin.logout')}</span>
              </Button>
            </div>
          </form>
        </Card>

        {/* Feedback now renders strictly inside the Theme card (fixes prior misplaced message bug!) */}
        <Card>
          <CardHeader>
            <CardTitleGroup eyebrow="APPEARANCE" title={t('admin.security.themeTitle')} description={t('admin.security.themeDesc')} />
          </CardHeader>
          <Segmented
            value={themeVal}
            onValueChange={(v) => void saveTheme(v as ThemeName)}
            options={[
              { value: 'light', label: t('common.theme.light') },
              { value: 'dark', label: t('common.theme.dark') },
            ]}
          />
          {themeMsg && <InlineNotice tone={themeMsg.ok ? 'success' : 'error'}>{themeMsg.text}</InlineNotice>}
        </Card>
      </div>

      <BackupPanel />
      <SharePanel overview={overview} />
    </div>
  );
}

function BackupPanel() {
  const { t, locale } = useI18n();
  const confirm = useConfirm();
  const [backups, setBackups] = useState<BackupInfo[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [max, setMax] = useState(20);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setLoadError('');
      const r = await adminApi.listBackups();
      setBackups(r.backups);
      setMax(r.max);
    } catch (e) {
      const msg = errText(e);
      setLoadError(msg);
      showToast(msg, { tone: 'error' });
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const fmtSize = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${(n / 1024).toFixed(1)} KB`);

  return (
    <Card>
      <CardHeader>
        <CardTitleGroup eyebrow={`BACKUPS · MAX ${max}`} title={t('admin.security.backupTitle')} />
        <div className="flex gap-2">
          <Button
            variant="default"
            size="sm"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const r = await adminApi.createBackup();
                showToast(r.name, { tone: 'success' });
                await load();
              } catch (e) {
                showToast(errText(e), { tone: 'error' });
              } finally {
                setBusy(false);
              }
            }}
          >
            <ArchiveIcon size={14} trigger="parent" />
            <span>{t('admin.security.createBackup')}</span>
          </Button>
          <Button variant="outline" size="sm" onClick={() => void load()}>
            <RefreshIcon size={14} trigger="parent" />
            <span>{t('common.refresh')}</span>
          </Button>
        </div>
      </CardHeader>

      {loadError && (
        <InlineNotice tone="error" action={<Button variant="outline" size="xs" onClick={() => void load()}>{t('common.retry')}</Button>}>
          {loadError}
        </InlineNotice>
      )}
      {!backups ? (
        loadError ? null : <Skeleton className="h-24 w-full" />
      ) : !backups.length ? (
        <EmptyState icon="database" size="sm" title={t('common.noData')} />
      ) : (
        <div className="flex flex-col divide-y divide-border-soft">
          {backups.map((b) => (
            <div key={b.name} className="flex flex-wrap items-center gap-2 sm:gap-3 py-2.5 text-xs">
              <ArchiveIcon size={13} trigger="none" className="shrink-0 text-subtle" />
              <code className="min-w-0 flex-1 basis-[180px] truncate font-mono text-foreground">{b.name}</code>
              <span className="font-mono text-subtle tabular-nums">
                {fmtSize(b.size)} · {b.createdAt ? new Date(b.createdAt * 1000).toLocaleString(locale, { hour12: false }) : ''}
              </span>
              <Button
                variant="secondary"
                size="xs"
                disabled={busy}
                onClick={async () => {
                  const ok = await confirm({
                    title: t('admin.security.restoreConfirmTitle', { name: b.name }),
                    description: t('admin.security.restoreConfirmDesc'),
                    confirmLabel: t('admin.security.restore'),
                    destructive: true,
                  });
                  if (!ok) return;
                  setBusy(true);
                  try {
                    await adminApi.restoreBackup(b.name);
                    showToast(t('common.saved'), { tone: 'success' });
                    window.setTimeout(() => window.location.reload(), 900);
                  } catch (e) {
                    showToast(errText(e), { tone: 'error' });
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <RotateCcwIcon size={12} trigger="parent" />
                <span>{t('admin.security.restore')}</span>
              </Button>
              <Button
                variant="destructive-outline"
                size="icon-xs"
                aria-label={t('common.delete')}
                onClick={async () => {
                  const ok = await confirm({
                    title: t('admin.security.deleteBackupConfirmTitle', { name: b.name }),
                    description: t('admin.security.deleteBackupConfirmDesc'),
                    confirmLabel: t('common.delete'),
                    destructive: true,
                  });
                  if (!ok) return;
                  try {
                    await adminApi.deleteBackup(b.name);
                    showToast(t('common.saved'), { tone: 'success' });
                    await load();
                  } catch (e) {
                    showToast(errText(e), { tone: 'error' });
                  }
                }}
              >
                <TrashIcon size={12} trigger="parent" />
              </Button>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function SharePanel({ overview }: { overview: AdminOverview }) {
  const { t, locale } = useI18n();
  const confirm = useConfirm();
  const [shares, setShares] = useState<ShareInfo[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [scope, setScope] = useState<'user' | 'group'>('user');
  const [targetId, setTargetId] = useState('');
  const [expiresDays, setExpiresDays] = useState('30');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setLoadError('');
      setShares(await adminApi.listShares());
    } catch (e) {
      const msg = errText(e);
      setLoadError(msg);
      showToast(msg, { tone: 'error' });
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setTargetId(''); }, [scope]);

  const create = async () => {
    if (!targetId) return;
    setBusy(true);
    try {
      await adminApi.createShare({
        scope,
        target_id: targetId,
        expires_days: expiresDays ? Number(expiresDays) : null,
        note,
      });
      setNote('');
      showToast(t('common.saved'), { tone: 'success' });
      await load();
    } catch (e) {
      showToast(errText(e), { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const linkOf = (s: ShareInfo) => `${window.location.origin}/#/share/${s.token}`;
  const nameOf = (s: ShareInfo) =>
    s.scope === 'user'
      ? overview.users.find((u) => u.id === s.target_id)?.name || s.target_id
      : overview.groups.find((g) => g.id === s.target_id)?.name || s.target_id;

  return (
    <Card>
      <CardHeader>
        <CardTitleGroup eyebrow="PUBLIC SHARES" title={t('admin.security.shareTitle')} />
      </CardHeader>

      <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 items-end">
        <Field label={t('admin.security.shareScope')}>
          <Select
            value={scope}
            onValueChange={(v) => setScope(v as 'user' | 'group')}
            options={[
              { value: 'user', label: t('sub.filterUser') },
              { value: 'group', label: t('cmp.groupFilter') },
            ]}
          />
        </Field>
        <Field label={t('admin.security.shareTarget')}>
          <Select
            value={targetId}
            onValueChange={setTargetId}
            options={[
              { value: '', label: '—' },
              ...(scope === 'user'
                ? overview.users.map((u) => ({
                    value: u.id,
                    label: u.adminOnly ? `${u.name} (${t('common.adminOnly')})` : u.name,
                  }))
                : overview.groups.map((g) => ({ value: g.id, label: g.name }))),
            ]}
          />
        </Field>
        <Field label={t('admin.security.shareDays')}>
          <Input type="number" min={0} value={expiresDays} onChange={(e) => setExpiresDays(e.target.value)} className="font-mono" />
        </Field>
        <Field label={t('admin.security.shareNote')}>
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <Button variant="default" size="md" loading={busy} disabled={!targetId} onClick={() => void create()} className="sm:col-span-2 md:col-span-2 lg:col-span-1">
          <PlusIcon size={14} trigger="parent" />
          <span>{t('admin.security.shareCreate')}</span>
        </Button>
      </div>

      {loadError && (
        <InlineNotice tone="error" action={<Button variant="outline" size="xs" onClick={() => void load()}>{t('common.retry')}</Button>}>
          {loadError}
        </InlineNotice>
      )}
      {!shares ? (
        loadError ? null : <Skeleton className="h-24 w-full" />
      ) : !shares.length ? (
        <EmptyState icon="inbox" size="sm" title={t('common.noData')} />
      ) : (
        <div className="flex flex-col divide-y divide-border-soft">
          {shares.map((s) => (
            <div key={s.token} className="flex flex-wrap items-center gap-2 sm:gap-3 py-2.5 text-xs">
              <Link2Icon size={13} trigger="none" className="shrink-0 text-subtle" />
              <strong className="font-semibold text-foreground">{nameOf(s)}</strong>
              <Badge variant="neutral">{s.scope}</Badge>
              <span className="font-mono text-subtle">
                {s.expires_at ? new Date(s.expires_at * 1000).toLocaleDateString(locale) : '∞'}
                {s.note ? ` · ${s.note}` : ''}
              </span>
              <code className="min-w-0 flex-1 basis-[180px] truncate font-mono text-[0.6875rem] text-subtle">{linkOf(s)}</code>
              <Button
                variant="secondary"
                size="xs"
                onClick={() => {
                  navigator.clipboard.writeText(linkOf(s))
                    .then(() => showToast(t('common.copied'), { tone: 'success' }))
                    .catch(() => showToast(t('common.copyFailed'), { tone: 'error' }));
                }}
              >
                <CopyIcon size={12} trigger="parent" />
                <span>{t('common.copy')}</span>
              </Button>
              <Button
                variant="destructive-outline"
                size="icon-xs"
                aria-label={t('common.delete')}
                onClick={async () => {
                  const ok = await confirm({
                    title: t('admin.security.shareRevokeConfirmTitle'),
                    description: t('admin.security.shareRevokeConfirmDesc'),
                    confirmLabel: t('common.delete'),
                    destructive: true,
                  });
                  if (!ok) return;
                  try {
                    await adminApi.deleteShare(s.token);
                    showToast(t('common.saved'), { tone: 'success' });
                    await load();
                  } catch (e) {
                    showToast(errText(e), { tone: 'error' });
                  }
                }}
              >
                <TrashIcon size={12} trigger="parent" />
              </Button>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
