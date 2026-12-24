export type Platform = 'codeforces' | 'atcoder' | 'luogu' | 'nowcoder' | 'qoj' | 'leetcode';
export type Metric = 'first_ac' | 'daily_unique' | 'accepted_submissions' | 'activity';

export interface AccountConfig {
  platform: Platform;
  account: string;
  secret: string;
}

export interface SyncStatus {
  platform: Platform;
  account: string;
  status: 'idle' | 'syncing' | 'ok' | 'error' | 'auth_required';
  message: string;
  last_attempt: number | null;
  last_success: number | null;
  cached_records: number;
}

export interface PlatformSummary {
  platform: Platform;
  account: string;
  solved: number | null;
  accepted_submissions: number;
  active_days: number;
  last_success: number | null;
  status: string;
  message: string;
  activity_only: boolean;
  cached_records: number;
  last_attempt: number | null;
}

export interface DailyPoint {
  day: string;
  count: number;
}

export interface DifficultyBucket {
  platform: Platform;
  label: string;
  count: number;
  order: number;
}

export interface SubmissionItem {
  platform: Platform;
  submission_id: string;
  problem_key: string;
  problem_id: string;
  problem_name: string;
  problem_url: string;
  /** 该用户这次提交在平台上的详情页；无法定位时回退到平台提交列表页 */
  submission_url?: string;
  epoch_second: number;
  language: string;
  difficulty: string | null;
  score?: number | null;
  code_available?: boolean;
  verdict?: string;
  /** 记录来源：submissions（AC） / attempts（非 AC 尝试） / activity（聚合活动） */
  record_kind?: 'accepted' | 'attempt' | 'activity';
  /** 该次 AC 之前同一题目的非 AC 尝试次数（仅 CF / AtCoder 可获取，其余平台为 0） */
  attempts_before?: number;
}

export interface SnapshotStats {
  solved: number;
  accepted_submissions: number;
  active_days: number;
  longest_streak: number;
  current_streak: number;
  peak_day: string | null;
  peak_count: number;
}

export interface Snapshot {
  stats: SnapshotStats;
  career: SnapshotStats;
  daily: DailyPoint[];
  platforms: PlatformSummary[];
  difficulty: DifficultyBucket[];
  recent: SubmissionItem[];
  metric_available: boolean;
  warnings: string[];
}

export interface UpdateInfo { currentVersion: string; latestVersion: string; releaseUrl: string; updateAvailable: boolean; }

export interface DayDetail {
  day: string;
  items: SubmissionItem[];
  aggregates: Array<{ platform: Platform; metric: string; count: number; note: string }>;
}

/** 成员在某个难度档内的全部活动（含 AC 与非 AC 尝试） */
export interface BucketActivity {
  userId: string;
  userName: string;
  platform: Platform;
  start_day: string | null;
  end_day: string | null;
  /** 具体难度档；null 表示平台只有官方标签档（无逐题数值） */
  bucket: { order: number | null; label: string } | null;
  /** 本次统计口径说明（例如「洛谷只有官方标签，无法按分数细分」） */
  metric_note: string;
  items: SubmissionItem[];
  total: number;
}

export interface SyncResult {
  platform: Platform;
  inserted: number;
  updated: number;
  message: string;
  status: string;
}

export interface GroupInfo { id: string; name: string }
export interface UserLite { id: string; name: string; groupId: string | null; adminOnly?: boolean; pinned?: boolean; first_day?: string | null }

export interface SummaryItem extends SubmissionItem {
  userId: string;
  userName: string;
}

export interface ScheduleSettings {
  enabled: boolean;
  startHour: number;
  intervalHours: number;
  userStaggerMinutes: number;
}

export interface AdminUser {
  id: string;
  name: string;
  groupId: string | null;
  createdAt: number;
  adminOnly: boolean;
  pinned?: boolean;
  sortOrder?: number | null;
  accounts: Partial<Record<Platform, { account: string; secret: string }>>;
}

/** 出站代理：默认直连，可配置 HTTP / HTTPS / SOCKS5，并按平台单独覆盖 */
export type ProxyMode = 'direct' | 'http' | 'https' | 'socks5';

export interface ProxyEntry {
  mode: ProxyMode;
  host: string;
  port: number;
  username: string;
  password: string;
}

export interface ProxySettings extends ProxyEntry {
  by_platform: Partial<Record<Platform, ProxyEntry>>;
}

/** 全局难度分数方案：native = 方案 A（平台原生），clist = 方案 B（Clist Rating，默认） */
export type DifficultyScheme = 'native' | 'clist';

export interface ClistSettingsConfig {
  api_key_set: boolean;
  api_key_hint: string;
  source?: 'settings' | 'env' | 'none';
  last_error?: string | null;
  last_error_at?: number | null;
  last_success_at?: number | null;
}

export interface LuoguSettingsConfig {
  cookie_set: boolean;
  cookie_hint: string;
  has_auth_pair?: boolean;
  source?: 'settings' | 'env' | 'none';
  last_error?: string | null;
  last_error_at?: number | null;
  last_success_at?: number | null;
}

export interface ClistStatus extends ClistSettingsConfig {
  supported_platforms?: Platform[];
  scheme?: DifficultyScheme;
  cached?: number;
  rated?: number;
  unresolved?: number;
  total_problems?: number;
  covered_problems?: number;
  pending_problems?: number;
  running?: boolean;
  queued?: number;
  processed?: number;
  session_total?: number;
  current?: { platform: Platform; problem_key: string; problem_name: string } | null;
  error?: string | null;
}

export interface QuerySettings {
  maxRangeDays: number;
}

export interface PublicSettings {
  summaryDefaultPeriod: CardPeriod;
  theme?: ThemeName;
  difficulty_scheme?: DifficultyScheme;
  clist_configured?: boolean;
}

export interface AdminOverview {
  username: string;
  groups: GroupInfo[];
  users: AdminUser[];
  settings: {
    schedule: ScheduleSettings;
    summary: { defaultPeriod: CardPeriod };
    notify: NotifySettings;
    theme: ThemeName;
    proxy?: ProxySettings;
    difficulty?: { scheme: DifficultyScheme };
    query?: QuerySettings;
    clist?: ClistSettingsConfig;
    luogu?: LuoguSettingsConfig;
  };
  clist?: ClistStatus;
  idle: IdleUser[];
  backups_count: number;
}

export interface RecordItem extends SubmissionItem { userName: string; userId?: string }

/** 题目维度的一条提交（时间线里展开显示） */
export interface ProblemSubmissionEntry {
  submission_id: string;
  epoch_second: number;
  verdict: string;
  record_kind?: 'accepted' | 'attempt' | 'activity';
  language: string;
  score: number | null;
  problem_url: string;
  submission_url?: string;
}

export interface ProblemSubmissionGroup {
  platform?: Platform;
  problem_key: string;
  problem_id: string;
  problem_name: string;
  problem_url: string;
  difficulty: string | null;
  submission_count: number;
  accepted_count?: number;
  latest_epoch_second?: number;
  /** 首次 AC 的时间戳；从未 AC 时为 null */
  first_ac_at?: number | null;
  first_ac_submission_id?: string | null;
  /** 首次 AC 之前的提交次数（AC 前总提交次数） */
  attempts_before_first_ac?: number;
  attempts_total?: number;
  /** Whether non-AC attempts are included in this platform's fetched records. */
  attempts_known?: boolean;
  /** True when the visible group was created from a content-filtered subset of records. */
  search_scoped?: boolean;
  submissions?: ProblemSubmissionEntry[];
}

export interface UserPlatformSummary {
  platform: Platform;
  /** 平台账号（用于展示/生成平台原始提交页链接） */
  account?: string;
  /** 该用户在该平台的原始提交记录页链接（无法抓取逐条提交时回退） */
  submission_url?: string;
  first_ac: number | null;
  unique_ac: number | null;
  accepted_submissions: number | null;
  activity: number;
  active_days: number;
  rating: { rating: number | null; contest_name: string; epoch_second: number; tone?: RatingTone | null } | null;
  difficulty: DifficultyBucket[];
  submissions: RecordItem[];
  problem_groups: ProblemSubmissionGroup[];
  coverage?: 'attempts' | 'accepted' | 'activity';
  submission_total?: number;
  daily_points?: Array<{ day: string; count: number }>;
}

export interface UserPlatformData {
  userId: string;
  user_id?: string;
  userName: string;
  start_day: string | null;
  end_day: string | null;
  platforms: UserPlatformSummary[];
  records?: RecordItem[];
  problem_groups?: ProblemSubmissionGroup[];
  total?: number;
  limit?: number;
  offset?: number;
  record_summary?: {
    total: number;
    accepted: number;
    attempts: number;
    active_days: number;
    coverage: 'complete' | 'partial';
  };
}

/** 单平台切片：多平台对比时每个平台一份，字段与扁平字段一一对应 */
export interface ComparePlatformSlice {
  platform: Platform;
  first_ac: number | null;
  unique_ac: number | null;
  accepted_submissions: number | null;
  submission_total: number;
  activity: number;
  active_days: number;
  avg_difficulty: number | null;
  avg_difficulty_estimated?: boolean;
  avg_difficulty_scope?: 'range' | 'lifetime';
  max_difficulty: string | null;
  difficulty: DifficultyBucket[];
  rating: { rating: number | null; contest_name: string; epoch_second: number; tone?: RatingTone | null } | null;
  coverage?: 'attempts' | 'accepted' | 'activity';
  daily_points: Array<{ day: string; count: number }>;
}

export interface PlatformCompareUser extends UserPlatformSummary {
  user_id: string;
  user_name: string;
  group_id: string | null;
  /** 提交总数（AC + 尝试，CF / AtCoder 才有尝试记录） */
  submission_total?: number;
  avg_difficulty?: number | null;
  max_difficulty?: string | null;
  by_platform?: Record<string, ComparePlatformSlice>;
  difficulty_by_platform?: Record<string, DifficultyBucket[]>;
}

export interface PlatformCompareData {
  platform: Platform;
  /** 本次参与对比的全部平台（多平台模式） */
  platforms?: Platform[];
  start_day: string | null;
  end_day: string | null;
  users: PlatformCompareUser[];
  /** 平台 → 难度档 → 各用户计数，供分组柱状图 / 堆叠图直接消费 */
  difficulty_matrix?: Record<string, Array<{ order: number; label: string; byUser: Record<string, number>; total: number }>>;
  daily_points?: Array<{ day: string; users: Record<string, { first_ac: number | null; unique_ac: number | null; accepted_submissions: number | null; activity: number; active_days: number }> }>;
}

export interface CustomRange {
  id: string;
  name: string;
  start_day: string;
  end_day: string;
  is_default: boolean;
  created_at?: number | null;
  updated_at?: number | null;
}

export type TeamFeedItem = RecordItem & { userId: string };

export type CardPeriod = 'week' | 'month' | 'year' | 'total';

/** AC 数量统计口径：period=本期去重 / global=全期去重（期内首次 AC）/ both=一并显示（主值全期、括号本期） */
export type CountMode = 'period' | 'global' | 'both';

export interface CardCell { cur: number; prev: number; cur_first?: number; prev_first?: number; approx?: boolean }

export interface SummaryCards {
  period: CardPeriod | 'custom';
  label: string;
  curLabel: string;
  prevLabel: string | null;
  generatedAt: number;
  /** 周期卡片的基准日：week/month/year 回溯历史周期时使用；custom/total 为 null */
  anchor?: string | null;
  ranges: { cur: [string, string] | null; prev: [string, string] | null };
  cards: Array<{
    userId: string;
    userName: string;
    groupName: string;
    cells: Record<Platform, CardCell>;
    totalCur: number;
    totalPrev: number;
    totalCurFirst?: number;
    totalPrevFirst?: number;
  }>;
}

export interface TrendPoint {
  day: string;
  count: number;
  count_first?: number;
  by: Partial<Record<Platform, { n: number; n_first?: number; approx: boolean }>>;
}

export interface TrendData {
  userId: string;
  userName: string;
  days: number;
  start: string;
  end: string;
  points: TrendPoint[];
}

export interface DifficultyTrendItem {
  day: string;
  score: number;
  label: string;
  problem_id: string;
  problem_name: string;
}

export interface DifficultyTrendPlatform {
  platform: Platform;
  total_problems: number;
  min_score: number;
  max_score: number;
  avg_score: number;
  is_estimated: boolean;
  items: DifficultyTrendItem[];
}

export interface DifficultyTrendData {
  user_id: string;
  scheme: DifficultyScheme;
  start: string | null;
  end: string | null;
  platforms: DifficultyTrendPlatform[];
}

export interface GateHostStat {
  platform: string;
  total: number;
  running: number;
  queued: number;
  lastAt: number | null;
  nextAt: number | null;
}

/** 抓取阶段轨迹：每个阶段一行，note 记录该阶段的条数/游标等明细 */
export interface MonitorStep {
  ts: number;
  label: string;
  note: string;
}

/** 上游原文样本：抓取到的原始响应片段，用于核对「平台到底返回了什么」 */
export interface MonitorTraceSample {
  url: string;
  status: number | null;
  bytes: number | null;
  sample: string;
}

/** 与上一次抓取相比的变化 */
export interface MonitorChanges {
  first: boolean;
  prev_at: number | null;
  submissions: number | null;
  previous_submissions: number | null;
  delta_submissions: number | null;
  activities?: number | null;
  previous_activities?: number | null;
  problems?: number | null;
  previous_problems?: number | null;
}

export interface MonitorEntry {
  key?: string;
  kind?: 'active' | 'idle';
  userId: string;
  userName: string;
  platform: Platform;
  state?: 'waiting' | 'running' | 'done';
  source?: string;
  enqueuedAt?: number;
  startedAt?: number | null;
  nextAt?: number | null;
  lastSuccessAt: number | null;
  /** 当前阶段文案与百分比进度 */
  stage?: string;
  progress?: number;
  steps?: MonitorStep[];
}

/** 已结束的抓取任务：含阶段、原文样本与变化对比 */
export interface MonitorRecent extends MonitorEntry {
  ok?: boolean;
  finishedAt?: number;
  durationMs?: number | null;
  summary?: string;
  counts?: { inserted: number; updated: number; received: number; aggregates: number } | null;
  changes?: MonitorChanges | null;
  samples?: MonitorTraceSample[];
}

export interface RequestLogLine {
  ts: number;
  platform: string;
  method: string;
  path: string;
  status: number | null;
  ms: number | null;
  error: string | null;
}

export interface MonitorData {
  generatedAt: number;
  schedule: ScheduleSettings;
  /** 当前生效的出站代理（默认直连） */
  proxy?: ProxySettings | null;
  hosts: GateHostStat[];
  platforms: Array<{ platform: Platform; entries: MonitorEntry[] }>;
  /** 最近结束的抓取任务（仅管理员可见，含上游原文） */
  recent?: MonitorRecent[];
  logs: RequestLogLine[];
}

// ---- 新增：排行榜 / 团队动态 / Rating / 分享 / 备份 / 周报 ----

export interface LeaderboardRow {
  userId: string;
  userName: string;
  groupName: string;
  rank: number;
  prev_rank: number | null;
  cur: number;
  prev: number;
  cur_first?: number;
  prev_first?: number;
  active_days: number;
  cells: Record<Platform, CardCell>;
}

export interface LeaderboardData {
  period: CardPeriod;
  label: string;
  curLabel: string;
  prevLabel: string | null;
  ranges: { cur: [string, string] | null; prev: [string, string] | null };
  generated_at: number;
  mode?: CountMode;
  rows: LeaderboardRow[];
}

/** 平台等级色标（AtCoder 段位色）；其它平台为 null */
export interface RatingTone {
  key: string;
  color: string;
  label: string;
}

export interface RatingRow {
  userId: string;
  platform: Platform;
  contest_name: string;
  rank: number | null;
  old_rating: number | null;
  new_rating: number | null;
  performance?: number | null;
  epoch_second: number;
}

export interface SubmissionCode {
  platform: Platform;
  submission_id: string;
  user_id: string;
  user_name: string;
  language: string;
  code: string;
  truncated: boolean;
}

export interface RatingData {
  userId: string;
  latest: Partial<Record<Platform, { rating: number | null; contest_name: string; epoch_second: number; tone?: RatingTone | null }>>;
  rows: RatingRow[];
}

export interface ShareInfo {
  token: string;
  scope: 'user' | 'group';
  target_id: string;
  note: string;
  created_at: number;
  expires_at: number | null;
}

export interface ShareView {
  type: 'user' | 'group';
  name: string;
  groupName?: string;
  generated_at: number;
  range?: { start: string; end: string };
  total_solved?: number;
  snapshot?: Snapshot;
  board?: LeaderboardData;
}

export interface BackupInfo {
  name: string;
  size: number;
  createdAt: number | null;
}

export interface NotifySettings {
  webhook_url: string;
  webhook_type: 'generic' | 'wecom' | 'dingtalk' | 'feishu';
  weekly_report: boolean;
  idle_days: number;
}

export type ThemeName = 'light' | 'dark';

export interface ReportGroupSection {
  groupId: string | null;
  groupName: string;
  rows: Array<{
    userId: string;
    userName: string;
    groupName: string;
    bound: boolean;
    cur: number;
    prev: number;
    activity_cur: number;
    activity_prev: number;
    active_days: number;
  }>;
}

export interface WeeklyReport {
  id: string;
  kind: 'weekly';
  generated_at: number;
  week_start: string;
  week_end: string;
  totals: { cur: number; prev: number; active_users: number; total_users: number };
  groups: ReportGroupSection[];
  idle: Array<{
    userId: string;
    userName: string;
    groupName: string;
    last_active_day: string | null;
    idle_days: number | null;
    threshold_days: number;
  }>;
  highlights: RecordItem[];
}

export interface IdleUser {
  userId: string;
  userName: string;
  groupName: string;
  last_active_day: string | null;
  idle_days: number | null;
  threshold_days: number;
}

export type HallCategory = 'grit' | 'burst' | 'peak' | 'precision' | 'fun';

export type HallAwardId =
  | 'grit_solved'
  | 'grit_unsolved'
  | 'daily_best_ac'
  | 'daily_grinder'
  | 'hourly_blitz'
  | 'weekly_king'
  | 'streak_master'
  | 'hardest_problem'
  | 'rating_peak'
  | 'rating_surge'
  | 'long_comeback'
  | 'daily_wrong_grit'
  | 'oneshot_streak'
  | 'repeat_ac'
  | 'midnight_owl'
  | 'early_bird'
  | 'tle_master'
  | 'ce_slayer'
  | 're_collector'
  | 'avg_difficulty'
  | 'blue_plus_hunter'
  | 'morning_discipline'
  | 'cpp_purity'
  | 'template_master';

export interface HallAwardEntry {
  rank: number;
  user_id: string;
  user_name: string;
  group_name: string;
  value: number;
  platform: Platform | null;
  platforms: Platform[] | null;
  day: string | null;
  end_day: string | null;
  time_label: string | null;
  problem_id: string | null;
  problem_name: string | null;
  problem_url: string | null;
  submission_url: string | null;
  contest_name: string | null;
  meta: {
    total_attempts?: number;
    total_ac_subs?: number;
    ac_count?: number;
    wrong_count?: number;
    old_rating?: number | null;
    new_rating?: number | null;
    delta?: number | null;
    rank?: number | null;
    diff_label?: string;
    is_estimated?: boolean;
    solved?: boolean;
    graded_count?: number;
    luogu_total?: number;
    purple_plus?: number;
    ratio_pct?: number;
    total_ac?: number;
    part_count?: number;
    total_count?: number;
    sleep_zero_count?: number;
    lang_name?: string;
  };
}

export interface HallAward {
  id: HallAwardId;
  category: HallCategory;
  entries: HallAwardEntry[];
}

export interface HallMedalHighlight {
  award_id: HallAwardId;
  rank: number;
  count: number;
}

export interface HallMedalRow {
  rank: number;
  user_id: string;
  user_name: string;
  group_name: string;
  gold: number;
  silver: number;
  bronze: number;
  medals: number;
  top10: number;
  highlights: HallMedalHighlight[];
}

export interface HallOfFameData {
  generated_at: number;
  start_day: string | null;
  end_day: string | null;
  group_id: string | null;
  platform: Platform | null;
  limit: number;
  difficulty_scheme: DifficultyScheme;
  total_awards: number;
  medal_table: HallMedalRow[];
  awards: HallAward[];
}
