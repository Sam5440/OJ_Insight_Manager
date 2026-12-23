import { type HTMLAttributes, type ReactNode } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';
import { AlertTriangleIcon, CheckIcon, DuotoneIcons, InfoIcon, type DuotoneIconName } from './icons';

/**
 * Card container (Single Source of Truth)
 * Default concentric rule: rounded-lg (16px) with p-4 (16px) or p-3 (12px).
 * Nested inner buttons/badges use radius-sm (8px) or radius-xs (4px).
 */
export function Card({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return (
    <section
      className={cn(
        'flex flex-col gap-4 rounded-[var(--radius-lg)] border border-border bg-card p-4 text-card-foreground min-w-0',
        className,
      )}
      {...props}
    />
  );
}

export function CardHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('flex flex-wrap items-start justify-between gap-3 min-w-0', className)}
      {...props}
    />
  );
}

export function CardTitleGroup({
  eyebrow,
  title,
  description,
  className,
}: {
  eyebrow?: string;
  title: ReactNode;
  description?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex min-w-0 flex-1 basis-[200px] flex-col gap-1', className)}>
      {eyebrow && (
        <span className="font-mono text-[0.6875rem] font-medium uppercase tracking-wider text-subtle">
          {eyebrow}
        </span>
      )}
      <h2 className="text-base font-semibold leading-snug text-foreground">{title}</h2>
      {description && <p className="text-xs leading-relaxed text-muted-foreground">{description}</p>}
    </div>
  );
}

export const badgeVariants = cva(
  'inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-medium leading-none transition-colors',
  {
    variants: {
      variant: {
        neutral: 'rounded-[var(--radius-xs)] bg-secondary text-muted-foreground border border-border-soft px-2 py-1 text-[0.6875rem]',
        outline: 'rounded-[var(--radius-xs)] bg-transparent text-foreground border border-border px-2 py-1 text-[0.6875rem]',
        ok: 'rounded-[var(--radius-xs)] bg-[var(--ok-bg)] text-[var(--ok)] border border-[var(--ok-border)] px-2 py-1 text-[0.6875rem]',
        warn: 'rounded-[var(--radius-xs)] bg-[var(--warn-bg)] text-[var(--warn)] border border-[var(--warn-border)] px-2 py-1 text-[0.6875rem]',
        bad: 'rounded-[var(--radius-xs)] bg-[var(--bad-bg)] text-[var(--bad)] border border-[var(--bad-border)] px-2 py-1 text-[0.6875rem]',
        info: 'rounded-[var(--radius-xs)] bg-[var(--info-bg)] text-[var(--info)] border border-[var(--info-border)] px-2 py-1 text-[0.6875rem]',
        pill: 'rounded-full bg-secondary text-foreground border border-border px-2 py-1 text-[0.6875rem]',
      },
    },
    defaultVariants: {
      variant: 'neutral',
    },
  },
);

export function Badge({
  className,
  variant,
  ...props
}: HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export function Separator({
  orientation = 'horizontal',
  className,
}: {
  orientation?: 'horizontal' | 'vertical';
  className?: string;
}) {
  return (
    <div
      role="separator"
      aria-orientation={orientation}
      className={cn(
        'shrink-0 bg-border-soft',
        orientation === 'horizontal' ? 'h-px w-full' : 'h-full w-px',
        className,
      )}
    />
  );
}

export function Progress({
  value,
  max = 100,
  ariaLabel,
  className,
}: {
  value: number;
  max?: number;
  ariaLabel?: string;
  className?: string;
}) {
  const pct = Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100));
  return (
    <div
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      className={cn('h-1.5 w-full overflow-hidden rounded-full bg-secondary', className)}
    >
      <div
        className="h-full rounded-full bg-[var(--ok)] transition-[width] duration-[var(--dur-base)] ease-[var(--ease-linear)]"
        style={{ width: `${pct <= 0 ? 0 : Math.max(2, pct)}%` }}
      />
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn('ui-skeleton rounded-[var(--radius-sm)]', className)} />;
}

/** Persistent inline feedback banner (vibedesign No.016: errors stay where they happen) */
export function InlineNotice({
  tone = 'info',
  children,
  className,
  action,
}: {
  tone?: 'info' | 'success' | 'warning' | 'error';
  children: ReactNode;
  className?: string;
  action?: ReactNode;
}) {
  const Icon =
    tone === 'success' ? CheckIcon
      : tone === 'error' || tone === 'warning' ? AlertTriangleIcon
        : InfoIcon;
  const styles =
    tone === 'success' ? 'bg-[var(--ok-bg)] border-[var(--ok-border)] text-[var(--ok)]'
      : tone === 'error' ? 'bg-[var(--bad-bg)] border-[var(--bad-border)] text-[var(--bad)]'
        : tone === 'warning' ? 'bg-[var(--warn-bg)] border-[var(--warn-border)] text-[var(--warn)]'
          : 'bg-[var(--info-bg)] border-[var(--info-border)] text-[var(--info)]';

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'flex w-full shrink-0 items-center gap-2 rounded-[var(--radius-sm)] border px-3 py-2 text-xs leading-normal',
        styles,
        className,
      )}
    >
      <Icon size={14} className="shrink-0" trigger="none" />
      <div className="min-w-0 flex-1 text-foreground/90">{children}</div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/**
 * Three-tier EmptyState with Kubai Duotone icons (vibedesign No.022):
 * - 'lg': full page empty state (icon + title + description + primary/secondary actions)
 * - 'md': card empty state (icon + title + description + optional ghost action)
 * - 'sm': compact inline empty state (single line)
 */
export function EmptyState({
  icon = 'inbox',
  size = 'md',
  title,
  description,
  actions,
  className,
}: {
  icon?: DuotoneIconName;
  size?: 'sm' | 'md' | 'lg';
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  const Icon = DuotoneIcons[icon];
  if (size === 'sm') {
    return (
      <div className={cn('flex items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-secondary/40 px-3 py-4 text-xs text-muted-foreground', className)}>
        <Icon size={18} color="var(--muted)" trigger="none" />
        <span>{title}</span>
        {actions}
      </div>
    );
  }
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center',
        size === 'lg' ? 'gap-4 rounded-[var(--radius-xl)] border border-dashed border-border bg-surface/50 px-6 py-12' : 'gap-2 rounded-[var(--radius-md)] bg-surface/60 px-4 py-8',
        className,
      )}
    >
      <div className={cn('flex items-center justify-center rounded-[var(--radius-lg)] bg-secondary border border-border-soft', size === 'lg' ? 'h-14 w-14' : 'h-11 w-11')}>
        <Icon size={size === 'lg' ? 28 : 22} color="var(--muted)" trigger="hover" />
      </div>
      <div className="flex max-w-md flex-col gap-1">
        <p className={cn('font-semibold text-foreground', size === 'lg' ? 'text-base' : 'text-sm')}>{title}</p>
        {description && <p className="text-xs leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="mt-1 flex flex-wrap items-center justify-center gap-2">{actions}</div>}
    </div>
  );
}
