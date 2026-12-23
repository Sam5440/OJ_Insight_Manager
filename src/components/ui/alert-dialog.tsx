import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { AlertDialog as BaseAlert } from '@base-ui/react/alert-dialog';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';
import { Button } from './button';

export interface ConfirmOptions {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

type ConfirmFn = (opts: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn | null>(null);

/**
 * Replaces all native window.confirm() calls with an accessible Base UI AlertDialog
 * (vibedesign No.009: action button names the concrete verb, not generic "OK").
 */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [state, setState] = useState<(ConfirmOptions & { resolve: (ok: boolean) => void }) | null>(null);

  const confirm = useCallback<ConfirmFn>((opts) => {
    return new Promise<boolean>((resolve) => {
      setState({ ...opts, resolve });
    });
  }, []);

  const settle = (result: boolean) => {
    if (!state) return;
    const fn = state.resolve;
    setState(null);
    fn(result);
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <BaseAlert.Root open={!!state} onOpenChange={(open) => { if (!open) settle(false); }}>
        <BaseAlert.Portal>
          <BaseAlert.Backdrop
            className={cn(
              'fixed inset-0 z-[var(--z-overlay)] bg-[var(--overlay)] backdrop-blur-[2px]',
              'transition-opacity duration-[var(--dur-fast)] data-[starting-style]:opacity-0 data-[ending-style]:opacity-0',
            )}
          />
          <BaseAlert.Viewport className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center p-4 pl-[max(16px,var(--safe-left))] pr-[max(16px,var(--safe-right))]">
            <BaseAlert.Popup
              className={cn(
                'flex max-h-[calc(100dvh-32px)] w-full max-w-[420px] flex-col gap-4 overflow-y-auto rounded-[var(--radius-2xl)] border border-border bg-card p-4 text-card-foreground shadow-[var(--shadow)]',
                'transition-[opacity,transform] duration-[var(--dur-fast)] ease-[var(--ease-out)]',
                'data-[starting-style]:opacity-0 data-[starting-style]:scale-95',
                'data-[ending-style]:opacity-0 data-[ending-style]:scale-95',
              )}
            >
              <div className="flex flex-col gap-2">
                <BaseAlert.Title className="text-base font-semibold text-foreground leading-snug">
                  {state?.title}
                </BaseAlert.Title>
                {state?.description && (
                  <BaseAlert.Description className="text-sm text-muted-foreground leading-relaxed">
                    {state.description}
                  </BaseAlert.Description>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button variant="outline" size="sm" onClick={() => settle(false)}>
                  {state?.cancelLabel || t('common.cancel')}
                </Button>
                <Button
                  variant={state?.destructive ? 'destructive' : 'default'}
                  size="sm"
                  onClick={() => settle(true)}
                >
                  {state?.confirmLabel || t('common.confirm')}
                </Button>
              </div>
            </BaseAlert.Popup>
          </BaseAlert.Viewport>
        </BaseAlert.Portal>
      </BaseAlert.Root>
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext);
  if (!ctx) {
    return async (opts) => window.confirm(opts.description ? `${opts.title}\n${opts.description}` : opts.title);
  }
  return ctx;
}
