/**
 * Single Source of Truth for Icons — Kubai Icons (per-icon ES modules)
 * --------------------------------------------------------------------------
 * Primary style: `kubai-icons-react/line/icons/*` (24px grid, strokeWidth 1.75)
 * Empty-state / Hero accents: `kubai-icons-react/duotone/icons/*`
 * Importing per-icon modules prevents Vite from scanning all 5,000+ icons.
 */
import type { SVGProps } from 'react';
import type { KubaiIconComponent, KubaiIconProps } from 'kubai-icons-react/line';

import KActivity from 'kubai-icons-react/line/icons/activity';
import KArchive from 'kubai-icons-react/line/icons/archive';
import KArrowDown from 'kubai-icons-react/line/icons/arrow-down';
import KArrowLeft from 'kubai-icons-react/line/icons/arrow-left';
import KArrowUp from 'kubai-icons-react/line/icons/arrow-up';
import KBell from 'kubai-icons-react/line/icons/bell';
import KCalendarDays from 'kubai-icons-react/line/icons/calendar-days';
import KChartBar from 'kubai-icons-react/line/icons/chart-bar';
import KChartCombined from 'kubai-icons-react/line/icons/chart-combined';
import KChartLine from 'kubai-icons-react/line/icons/chart-line';
import KCheck from 'kubai-icons-react/line/icons/check';
import KChevronDown from 'kubai-icons-react/line/icons/chevron-down';
import KChevronLeft from 'kubai-icons-react/line/icons/chevron-left';
import KChevronRight from 'kubai-icons-react/line/icons/chevron-right';
import KChevronUp from 'kubai-icons-react/line/icons/chevron-up';
import KCircleHelp from 'kubai-icons-react/line/icons/circle-help';
import KClipboardCopy from 'kubai-icons-react/line/icons/clipboard-copy';
import KClock from 'kubai-icons-react/line/icons/clock';
import KCode from 'kubai-icons-react/line/icons/code';
import KCopy from 'kubai-icons-react/line/icons/copy';
import KDatabase from 'kubai-icons-react/line/icons/database';
import KDownload from 'kubai-icons-react/line/icons/download';
import KExternalLink from 'kubai-icons-react/line/icons/external-link';
import KEye from 'kubai-icons-react/line/icons/eye';
import KEyeOff from 'kubai-icons-react/line/icons/eye-off';
import KFileSpreadsheet from 'kubai-icons-react/line/icons/file-spreadsheet';
import KFileText from 'kubai-icons-react/line/icons/file-text';
import KFlame from 'kubai-icons-react/line/icons/flame';
import KInbox from 'kubai-icons-react/line/icons/inbox';
import KInfo from 'kubai-icons-react/line/icons/info';
import KKeyRound from 'kubai-icons-react/line/icons/key-round';
import KLanguages from 'kubai-icons-react/line/icons/languages';
import KLayers from 'kubai-icons-react/line/icons/layers';
import KLayoutDashboard from 'kubai-icons-react/line/icons/layout-dashboard';
import KLink from 'kubai-icons-react/line/icons/link';
import KLink2 from 'kubai-icons-react/line/icons/link-2';
import KList from 'kubai-icons-react/line/icons/list';
import KLock from 'kubai-icons-react/line/icons/lock';
import KLogOut from 'kubai-icons-react/line/icons/log-out';
import KMaximize from 'kubai-icons-react/line/icons/maximize';
import KMenu from 'kubai-icons-react/line/icons/menu';
import KMoon from 'kubai-icons-react/line/icons/moon';
import KNetwork from 'kubai-icons-react/line/icons/network';
import KPanelLeftClose from 'kubai-icons-react/line/icons/panel-left-close';
import KPanelLeftOpen from 'kubai-icons-react/line/icons/panel-left-open';
import KPin from 'kubai-icons-react/line/icons/pin';
import KPinOff from 'kubai-icons-react/line/icons/pin-off';
import KPlus from 'kubai-icons-react/line/icons/plus';
import KPrinter from 'kubai-icons-react/line/icons/printer';
import KRotateCcw from 'kubai-icons-react/line/icons/rotate-ccw';
import KSave from 'kubai-icons-react/line/icons/save';
import KSearch from 'kubai-icons-react/line/icons/search';
import KSettings from 'kubai-icons-react/line/icons/settings';
import KShieldCheck from 'kubai-icons-react/line/icons/shield-check';
import KSliders from 'kubai-icons-react/line/icons/sliders';
import KSparkles from 'kubai-icons-react/line/icons/sparkles';
import KSun from 'kubai-icons-react/line/icons/sun';
import KSync from 'kubai-icons-react/line/icons/sync';
import KTrash from 'kubai-icons-react/line/icons/trash';
import KTrendingUp from 'kubai-icons-react/line/icons/trending-up';
import KTriangleAlert from 'kubai-icons-react/line/icons/triangle-alert';
import KTrophy from 'kubai-icons-react/line/icons/trophy';
import KUser from 'kubai-icons-react/line/icons/user';
import KUsers from 'kubai-icons-react/line/icons/users';
import KUsersRound from 'kubai-icons-react/line/icons/users-round';
import KX from 'kubai-icons-react/line/icons/x';

import DChartBar from 'kubai-icons-react/duotone/icons/chart-bar';
import DDatabase from 'kubai-icons-react/duotone/icons/database';
import DFileText from 'kubai-icons-react/duotone/icons/file-text';
import DInbox from 'kubai-icons-react/duotone/icons/inbox';
import DLayers from 'kubai-icons-react/duotone/icons/layers';
import DLock from 'kubai-icons-react/duotone/icons/lock';
import DSearch from 'kubai-icons-react/duotone/icons/search';
import DSparkles from 'kubai-icons-react/duotone/icons/sparkles';
import DTriangleAlert from 'kubai-icons-react/duotone/icons/triangle-alert';
import DTrophy from 'kubai-icons-react/duotone/icons/trophy';

function wrapLine(Icon: KubaiIconComponent, defaultStroke = 1.75) {
  return function KubaiLineWrapper({
    size = 16,
    strokeWidth = defaultStroke,
    trigger = 'auto',
    ...props
  }: KubaiIconProps) {
    return (
      <Icon
        size={size}
        strokeWidth={strokeWidth}
        trigger={trigger}
        {...props}
      />
    );
  };
}

export const ActivityIcon = wrapLine(KActivity);
export const AlertTriangleIcon = wrapLine(KTriangleAlert);
export const ArchiveIcon = wrapLine(KArchive);
export const ArrowDownIcon = wrapLine(KArrowDown);
export const ArrowLeftIcon = wrapLine(KArrowLeft);
export const ArrowUpIcon = wrapLine(KArrowUp);
export const BarChartIcon = wrapLine(KChartBar);
export const BellIcon = wrapLine(KBell);
export const CalendarDaysIcon = wrapLine(KCalendarDays);
export const ChartCombinedIcon = wrapLine(KChartCombined);
export const CheckIcon = wrapLine(KCheck, 2);
export const ChevronDownIcon = wrapLine(KChevronDown, 2);
export const ChevronLeftIcon = wrapLine(KChevronLeft, 2);
export const ChevronRightIcon = wrapLine(KChevronRight, 2);
export const ChevronUpIcon = wrapLine(KChevronUp, 2);
export const ClipboardCopyIcon = wrapLine(KClipboardCopy);
export const ClockIcon = wrapLine(KClock);
export const CodeIcon = wrapLine(KCode);
export const CopyIcon = wrapLine(KCopy);
export const DashboardIcon = wrapLine(KLayoutDashboard);
export const DatabaseIcon = wrapLine(KDatabase);
export const DownloadIcon = wrapLine(KDownload);
export const ExternalLinkIcon = wrapLine(KExternalLink);
export const EyeIcon = wrapLine(KEye);
export const EyeOffIcon = wrapLine(KEyeOff);
export const FileSpreadsheetIcon = wrapLine(KFileSpreadsheet);
export const FileTextIcon = wrapLine(KFileText);
export const FlameIcon = wrapLine(KFlame);
export const HelpIcon = wrapLine(KCircleHelp);
export const InboxIcon = wrapLine(KInbox);
export const InfoIcon = wrapLine(KInfo);
export const KeyRoundIcon = wrapLine(KKeyRound);
export const LanguagesIcon = wrapLine(KLanguages);
export const LayersIcon = wrapLine(KLayers);
export const LineChartIcon = wrapLine(KChartLine);
export const LinkIcon = wrapLine(KLink);
export const Link2Icon = wrapLine(KLink2);
export const ListIcon = wrapLine(KList);
export const LockIcon = wrapLine(KLock);
export const LogOutIcon = wrapLine(KLogOut);
export const MaximizeIcon = wrapLine(KMaximize);
export const MenuIcon = wrapLine(KMenu);
export const MoonIcon = wrapLine(KMoon);
export const NetworkIcon = wrapLine(KNetwork);
export const PanelLeftCloseIcon = wrapLine(KPanelLeftClose);
export const PanelLeftOpenIcon = wrapLine(KPanelLeftOpen);
export const PinIcon = wrapLine(KPin);
export const PinOffIcon = wrapLine(KPinOff);
export const PlusIcon = wrapLine(KPlus, 2);
export const PrinterIcon = wrapLine(KPrinter);
export const RefreshIcon = wrapLine(KSync);
export const RotateCcwIcon = wrapLine(KRotateCcw);
export const SaveIcon = wrapLine(KSave);
export const SearchIcon = wrapLine(KSearch);
export const SettingsIcon = wrapLine(KSettings);
export const ShieldCheckIcon = wrapLine(KShieldCheck);
export const SlidersIcon = wrapLine(KSliders);
export const SparklesIcon = wrapLine(KSparkles);
export const SunIcon = wrapLine(KSun);
export const TrashIcon = wrapLine(KTrash);
export const TrendingUpIcon = wrapLine(KTrendingUp);
export const TrophyIcon = wrapLine(KTrophy);
export const UserIcon = wrapLine(KUser);
export const UsersIcon = wrapLine(KUsers);
export const UsersRoundIcon = wrapLine(KUsersRound);
export const XIcon = wrapLine(KX, 2);

export const DuotoneIcons = {
  chart: DChartBar,
  database: DDatabase,
  file: DFileText,
  inbox: DInbox,
  layers: DLayers,
  lock: DLock,
  search: DSearch,
  sparkles: DSparkles,
  alert: DTriangleAlert,
  trophy: DTrophy,
} as const;

export type DuotoneIconName = keyof typeof DuotoneIcons;

/** Official GitHub mark (Simple Icons path) */
export function GithubBrandIcon({
  size = 16,
  className,
  ...props
}: SVGProps<SVGSVGElement> & { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
      {...props}
    >
      <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
    </svg>
  );
}
