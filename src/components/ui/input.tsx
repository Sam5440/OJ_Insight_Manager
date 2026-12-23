import { forwardRef, useState, type InputHTMLAttributes, type LabelHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';
import { EyeIcon, EyeOffIcon } from './icons';

export const inputBaseClasses = [
  'flex w-full min-w-0 rounded-[var(--radius-sm)] border border-input bg-card text-foreground',
  'text-sm leading-normal transition-[border-color,box-shadow,background-color] duration-[var(--dur-fast)] ease-[var(--ease-out)]',
  'placeholder:text-subtle',
  'hover:border-[var(--line-strong)]',
  'focus-visible:outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25',
  'disabled:cursor-not-allowed disabled:opacity-50',
  'aria-[invalid=true]:border-[var(--bad)] aria-[invalid=true]:focus-visible:ring-[var(--bad)]/25',
].join(' ');

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, type, ...props }, ref) {
    return (
      <input
        ref={ref}
        type={type}
        className={cn(inputBaseClasses, 'h-9 px-3 py-1', className)}
        {...props}
      />
    );
  },
);

export const PasswordInput = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>>(
  function PasswordInput({ className, ...props }, ref) {
    const [shown, setShown] = useState(false);
    const { t } = useI18n();
    return (
      <div className="relative flex w-full items-center">
        <input
          ref={ref}
          type={shown ? 'text' : 'password'}
          className={cn(inputBaseClasses, 'h-9 pl-3 pr-9 py-1', className)}
          {...props}
        />
        <button
          type="button"
          data-kubai-trigger=""
          onClick={() => setShown((v) => !v)}
          aria-label={t(shown ? 'common.hidePassword' : 'common.showPassword')}
          className="absolute right-1 inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-xs)] text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors touch-target"
        >
          {shown ? <EyeOffIcon size={14} trigger="parent" /> : <EyeIcon size={14} trigger="parent" />}
        </button>
      </div>
    );
  },
);

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function Textarea({ className, ...props }, ref) {
    return (
      <textarea
        ref={ref}
        className={cn(inputBaseClasses, 'min-h-[88px] px-3 py-2 resize-y', className)}
        {...props}
      />
    );
  },
);

export function Label({ className, ...props }: LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label
      className={cn('text-xs font-medium text-muted-foreground leading-none peer-disabled:opacity-60', className)}
      {...props}
    />
  );
}

/**
 * Form field with reserved single message line (vibedesign No.028):
 * Prevents validation errors from pushing buttons downward during submit.
 */
export function Field({
  label,
  hint,
  error,
  htmlFor,
  reserveMessage = false,
  className,
  children,
}: {
  label?: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  htmlFor?: string;
  reserveMessage?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const hasMessage = Boolean(error || hint);
  return (
    <div className={cn('flex flex-col gap-2 min-w-0', className)}>
      {label && (
        <Label htmlFor={htmlFor} className="flex items-center gap-1">
          {label}
        </Label>
      )}
      {children}
      {(hasMessage || reserveMessage) && (
        <div
          className={cn(
            'min-h-[16px] text-xs leading-4',
            error ? 'text-[var(--bad)]' : 'text-subtle',
          )}
          role={error ? 'alert' : undefined}
        >
          {error || hint || '\u00A0'}
        </div>
      )}
    </div>
  );
}
