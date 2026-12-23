import { useState, type ReactNode } from 'react';
import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';
import { XIcon } from './icons';

export const Dialog = BaseDialog.Root;
export const DialogTrigger = BaseDialog.Trigger;
export const DialogClose = BaseDialog.Close;

/**
 * Modal dialog with pinned header & footer and scrolled middle body (vibedesign No.026).
 * Concentric radii: outer 24px (p-4 = 16px) -> inner controls/cards 8px.
 */
export function DialogContent({
  className,
  children,
  showClose = true,
  size = 'md',
}: {
  className?: string;
  children: ReactNode;
  showClose?: boolean;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}) {
  const { t } = useI18n();
  const maxW =
    size === 'sm' ? 'max-w-[420px]'
      : size === 'lg' ? 'max-w-[820px]'
        : size === 'xl' ? 'max-w-[min(1160px,92vw)]'
          : 'max-w-[560px]';

  return (
    <BaseDialog.Portal>
      <BaseDialog.Backdrop
        className={cn(
          'fixed inset-0 z-[var(--z-overlay)] bg-[var(--overlay)] backdrop-blur-[2px]',
          'transition-opacity duration-[var(--dur-base)] ease-[var(--ease-out)]',
          'data-[starting-style]:opacity-0 data-[ending-style]:opacity-0',
        )}
      />
      <BaseDialog.Viewport className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center p-4 pl-[max(16px,var(--safe-left))] pr-[max(16px,var(--safe-right))] max-sm:items-end max-sm:p-0">
        <BaseDialog.Popup
          className={cn(
            'relative flex max-h-[calc(100dvh-24px)] w-full flex-col overflow-hidden',
            'rounded-[var(--radius-2xl)] border border-border bg-card text-card-foreground shadow-[var(--shadow)]',
            'max-sm:w-full max-sm:max-w-none max-sm:max-h-[92dvh] max-sm:rounded-b-none max-sm:border-b-0 max-sm:pb-[var(--safe-bottom)]',
            'transition-[opacity,transform] duration-[var(--dur-base)] ease-[var(--ease-out)]',
            'data-[starting-style]:opacity-0 data-[starting-style]:scale-[0.97] data-[starting-style]:translate-y-2',
            'data-[ending-style]:opacity-0 data-[ending-style]:scale-[0.98] data-[ending-style]:ease-[var(--ease-in)]',
            maxW,
            className,
          )}
        >
          {showClose && (
            <BaseDialog.Close
              aria-label={t('common.close')}
              data-kubai-trigger=""
              className={cn(
                'absolute top-4 right-4 z-10 inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)]',
                'text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors cursor-pointer touch-target',
              )}
            >
              <XIcon size={16} trigger="parent" />
            </BaseDialog.Close>
          )}
          {children}
        </BaseDialog.Popup>
      </BaseDialog.Viewport>
    </BaseDialog.Portal>
  );
}

export function DialogHeader({
  className,
  scrolled = false,
  children,
}: {
  className?: string;
  scrolled?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        'flex shrink-0 flex-col gap-1 p-4 pr-14 transition-[border-color] duration-[var(--dur-fast)]',
        scrolled ? 'border-b border-border' : 'border-b border-transparent',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function DialogTitle({ className, ...props }: React.ComponentProps<typeof BaseDialog.Title>) {
  return (
    <BaseDialog.Title
      className={cn('text-lg font-semibold leading-snug tracking-tight text-foreground', className)}
      {...props}
    />
  );
}

export function DialogDescription({ className, ...props }: React.ComponentProps<typeof BaseDialog.Description>) {
  return (
    <BaseDialog.Description
      className={cn('text-xs leading-relaxed text-muted-foreground', className)}
      {...props}
    />
  );
}

export function DialogBody({
  className,
  onScrollChange,
  children,
}: {
  className?: string;
  onScrollChange?: (scrolled: boolean) => void;
  children: ReactNode;
}) {
  const [innerScrolled, setInnerScrolled] = useState(false);
  return (
    <div
      data-scrolled={innerScrolled || undefined}
      onScroll={(e) => {
        const next = e.currentTarget.scrollTop > 4;
        setInnerScrolled(next);
        onScrollChange?.(next);
      }}
      className={cn('flex-1 min-h-0 overflow-y-auto px-4 pb-4', className)}
    >
      {children}
    </div>
  );
}

export function DialogFooter({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn('flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border-soft bg-surface/60 p-4', className)}>
      {children}
    </div>
  );
}
