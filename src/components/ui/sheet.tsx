import { type ReactNode } from 'react';
import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';
import { XIcon } from './icons';

/**
 * Responsive Sheet / Drawer (vibedesign No.009 & No.026):
 * - Desktop: side slide-over panel (right by default, or left)
 * - Mobile (< 768px): full-width bottom sheet with grab indicator
 * Concentric radii: outer 24px (p-4 = 16px) -> inner 8px.
 */
export function Sheet({
  open,
  onOpenChange,
  side = 'right',
  eyebrow,
  title,
  subtitle,
  aboveModal = false,
  className,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  side?: 'right' | 'left';
  eyebrow?: string;
  title: string;
  subtitle?: string;
  aboveModal?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <BaseDialog.Root open={open} onOpenChange={onOpenChange}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop
          className={cn(
            'fixed inset-0 bg-[var(--overlay)] backdrop-blur-[2px]',
            aboveModal ? 'z-[74]' : 'z-[var(--z-overlay)]',
            'transition-opacity duration-[var(--dur-base)] ease-[var(--ease-out)]',
            'data-[starting-style]:opacity-0 data-[ending-style]:opacity-0',
          )}
        />
        <BaseDialog.Viewport
          className={cn(
            'fixed inset-0 pointer-events-none',
            aboveModal ? 'z-[75]' : 'z-[var(--z-drawer)]',
          )}
        >
          <BaseDialog.Popup
            className={cn(
              'pointer-events-auto fixed flex flex-col bg-card text-card-foreground border-border shadow-[var(--shadow)] outline-none',
              'transition-transform duration-[var(--dur-slow)] ease-[var(--ease-out)]',
              'data-[ending-style]:duration-[var(--dur-base)] data-[ending-style]:ease-[var(--ease-in)]',
              // Desktop side panel
              side === 'right'
                ? 'md:inset-y-3 md:right-3 md:w-[min(520px,calc(100vw-24px))] md:rounded-[var(--radius-2xl)] md:border md:data-[starting-style]:translate-x-[calc(100%+16px)] md:data-[ending-style]:translate-x-[calc(100%+16px)]'
                : 'md:inset-y-3 md:left-3 md:w-[min(320px,calc(100vw-24px))] md:rounded-[var(--radius-2xl)] md:border md:data-[starting-style]:translate-x-[calc(-100%-16px)] md:data-[ending-style]:translate-x-[calc(-100%-16px)]',
              // Mobile bottom sheet
              'max-md:inset-x-0 max-md:bottom-0 max-md:max-h-[88dvh] max-md:rounded-t-[var(--radius-2xl)] max-md:border-t max-md:pb-[var(--safe-bottom)]',
              'max-md:data-[starting-style]:translate-y-full max-md:data-[ending-style]:translate-y-full',
              className,
            )}
          >
            <div className="hidden max-md:flex justify-center pt-2 pb-1">
              <span className="h-1 w-10 rounded-full bg-[var(--line-strong)]" aria-hidden="true" />
            </div>
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border-soft p-4">
              <div className="flex min-w-0 flex-col gap-1">
                {eyebrow && (
                  <span className="font-mono text-[0.6875rem] font-medium uppercase tracking-wider text-subtle">
                    {eyebrow}
                  </span>
                )}
                <BaseDialog.Title className="text-lg font-semibold leading-snug text-foreground truncate">
                  {title}
                </BaseDialog.Title>
                {subtitle && (
                  <BaseDialog.Description className="text-xs text-muted-foreground leading-relaxed">
                    {subtitle}
                  </BaseDialog.Description>
                )}
              </div>
              <BaseDialog.Close
                aria-label={t('common.close')}
                data-kubai-trigger=""
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors cursor-pointer touch-target"
              >
                <XIcon size={16} trigger="parent" />
              </BaseDialog.Close>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-4">{children}</div>
          </BaseDialog.Popup>
        </BaseDialog.Viewport>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
