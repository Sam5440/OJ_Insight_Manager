import { type ReactNode } from 'react';
import { Toast as BaseToast } from '@base-ui/react/toast';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { AlertTriangleIcon, CheckIcon, InfoIcon, XIcon } from './icons';

export type ToastTone = 'info' | 'success' | 'warning' | 'error';

export const toastManager = BaseToast.createToastManager<{ tone?: ToastTone }>();

export function showToast(
  message: string,
  options?: {
    tone?: ToastTone;
    description?: string;
    timeout?: number;
    action?: { label: string; onClick: () => void };
  },
) {
  return toastManager.add({
    title: message,
    description: options?.description,
    timeout: options?.timeout ?? 3600,
    data: { tone: options?.tone ?? 'info' },
    actionProps: options?.action
      ? {
          children: options.action.label,
          onClick: options.action.onClick,
        }
      : undefined,
  });
}

function ToastList() {
  const { toasts } = BaseToast.useToastManager<{ tone?: ToastTone }>();
  const { t } = useI18n();
  return (
    <BaseToast.Portal>
      <BaseToast.Viewport
        className={cn(
          'fixed z-[var(--z-toast)] flex flex-col gap-2 outline-none pointer-events-none',
          // Respect MobileBottomNav (< 1024px) via CSS var; stays low on Admin/Share pages
          'bottom-[var(--toast-bottom-offset)] right-[max(16px,var(--safe-right))] w-[min(380px,calc(100vw-32px))]',
          'max-md:left-[max(16px,var(--safe-left))] max-md:w-auto',
        )}
      >
        {toasts.map((toast) => {
          const tone = toast.data?.tone ?? 'info';
          const Icon =
            tone === 'success' ? CheckIcon
              : tone === 'error' || tone === 'warning' ? AlertTriangleIcon
                : InfoIcon;
          const toneCls =
            tone === 'success' ? 'text-[var(--ok)] bg-[var(--ok-bg)] border-[var(--ok-border)]'
              : tone === 'error' ? 'text-[var(--bad)] bg-[var(--bad-bg)] border-[var(--bad-border)]'
                : tone === 'warning' ? 'text-[var(--warn)] bg-[var(--warn-bg)] border-[var(--warn-border)]'
                  : 'text-foreground bg-secondary border-border';

          return (
            <BaseToast.Root
              key={toast.id}
              toast={toast}
              className={cn(
                'pointer-events-auto flex items-start gap-3 rounded-[var(--radius-lg)] border border-border bg-card p-3 text-card-foreground shadow-[var(--shadow-md)]',
                'transition-[opacity,transform] duration-[var(--dur-base)] ease-[var(--ease-out)]',
                'data-[starting-style]:opacity-0 data-[starting-style]:translate-y-2',
                'data-[ending-style]:opacity-0 data-[ending-style]:translate-y-1 data-[ending-style]:ease-[var(--ease-in)]',
              )}
            >
              <span className={cn('mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border', toneCls)}>
                <Icon size={13} trigger="none" />
              </span>
              <BaseToast.Content className="flex min-w-0 flex-1 flex-col gap-0.5">
                {toast.title && (
                  <BaseToast.Title className="text-sm font-medium leading-snug text-foreground">
                    {toast.title}
                  </BaseToast.Title>
                )}
                {toast.description && (
                  <BaseToast.Description className="text-xs leading-relaxed text-muted-foreground">
                    {toast.description}
                  </BaseToast.Description>
                )}
                {toast.actionProps && (
                  <BaseToast.Action
                    {...toast.actionProps}
                    className="mt-1 w-fit rounded-[var(--radius-xs)] bg-secondary px-2 py-1 text-xs font-medium text-foreground hover:bg-[var(--panel-3)] cursor-pointer transition-colors"
                  />
                )}
              </BaseToast.Content>
              <BaseToast.Close
                aria-label={t('common.close')}
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--radius-xs)] text-subtle hover:bg-secondary hover:text-foreground cursor-pointer transition-colors touch-target"
              >
                <XIcon size={13} trigger="none" />
              </BaseToast.Close>
            </BaseToast.Root>
          );
        })}
      </BaseToast.Viewport>
    </BaseToast.Portal>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  return (
    <BaseToast.Provider toastManager={toastManager} timeout={3600} limit={4}>
      {children}
      <ToastList />
    </BaseToast.Provider>
  );
}
