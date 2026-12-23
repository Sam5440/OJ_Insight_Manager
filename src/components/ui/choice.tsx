import { type ReactNode } from 'react';
import { Switch as BaseSwitch } from '@base-ui/react/switch';
import { Checkbox as BaseCheckbox } from '@base-ui/react/checkbox';
import { RadioGroup as BaseRadioGroup } from '@base-ui/react/radio-group';
import { Radio as BaseRadio } from '@base-ui/react/radio';
import { cn } from '@/lib/utils';
import { CheckIcon } from './icons';

/** Immediate-effect binary toggle (vibedesign No.020: never pair with a Save button for standalone prefs) */
export function Switch({
  checked,
  onCheckedChange,
  disabled,
  id,
  ariaLabel,
  className,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <BaseSwitch.Root
      id={id}
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      aria-label={ariaLabel}
      className={cn(
        'relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-transparent p-0.5',
        'bg-[var(--panel-3)] transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)]',
        'data-[checked]:bg-primary',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
    >
      <BaseSwitch.Thumb
        className={cn(
          'pointer-events-none block h-4 w-4 rounded-full bg-card shadow-[var(--shadow-xs)]',
          'transition-transform duration-[var(--dur-fast)] ease-[var(--ease-spring)]',
          'data-[checked]:translate-x-4 data-[checked]:bg-primary-foreground',
        )}
      />
    </BaseSwitch.Root>
  );
}

/** Form-submitted boolean or multi-select checkbox */
export function Checkbox({
  checked,
  onCheckedChange,
  disabled,
  id,
  label,
  className,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
  label?: ReactNode;
  className?: string;
}) {
  const control = (
    <BaseCheckbox.Root
      id={id}
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      className={cn(
        'inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-xs)] border border-[var(--line-strong)] bg-card',
        'transition-[background-color,border-color] duration-[var(--dur-fast)] ease-[var(--ease-out)]',
        'data-[checked]:border-primary data-[checked]:bg-primary data-[checked]:text-primary-foreground',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
    >
      <BaseCheckbox.Indicator className="flex items-center justify-center animate-[ui-check-pop_140ms_var(--ease-overshoot)]">
        <CheckIcon size={12} strokeWidth={2.5} trigger="none" />
      </BaseCheckbox.Indicator>
    </BaseCheckbox.Root>
  );

  if (!label) return control;
  return (
    <label className={cn('inline-flex cursor-pointer items-center gap-2 text-sm text-foreground select-none', disabled && 'opacity-50 cursor-not-allowed')}>
      {control}
      <span className="min-w-0 leading-snug">{label}</span>
    </label>
  );
}

export function RadioGroup<T extends string>({
  value,
  onValueChange,
  options,
  ariaLabel,
  className,
}: {
  value: T;
  onValueChange: (val: T) => void;
  options: Array<{ value: T; label: ReactNode; note?: string; disabled?: boolean }>;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <BaseRadioGroup
      value={value}
      onValueChange={(next) => onValueChange(next as T)}
      aria-label={ariaLabel}
      className={cn('flex flex-col gap-2', className)}
    >
      {options.map((opt) => (
        <label
          key={opt.value}
          className={cn(
            'inline-flex cursor-pointer items-start gap-2 rounded-[var(--radius-sm)] px-2 py-1 text-sm select-none hover:bg-secondary/70 transition-colors',
            opt.disabled && 'opacity-50 cursor-not-allowed',
          )}
        >
          <BaseRadio.Root
            value={opt.value}
            disabled={opt.disabled}
            className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-[var(--line-strong)] bg-card data-[checked]:border-primary data-[checked]:bg-primary transition-colors"
          >
            <BaseRadio.Indicator className="h-1.5 w-1.5 rounded-full bg-primary-foreground" />
          </BaseRadio.Root>
          <span className="flex flex-col gap-0.5 min-w-0">
            <span className="font-medium text-foreground">{opt.label}</span>
            {opt.note && <span className="text-xs text-subtle">{opt.note}</span>}
          </span>
        </label>
      ))}
    </BaseRadioGroup>
  );
}

/**
 * Segmented control for 2–5 short fixed choices (vibedesign No.020).
 * Uses concentric radii: outer 12px (p-1 = 4px) -> inner 8px.
 */
export function Segmented<T extends string>({
  value,
  onValueChange,
  options,
  ariaLabel,
  size = 'md',
  className,
}: {
  value: T;
  onValueChange: (val: T) => void;
  options: Array<{ value: T; label: ReactNode; title?: string; disabled?: boolean; muted?: boolean }>;
  ariaLabel?: string;
  size?: 'sm' | 'md';
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn(
        'flex max-w-full flex-wrap items-center gap-1 rounded-[var(--radius-md)] border border-border bg-secondary p-1',
        className,
      )}
    >
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            title={opt.title}
            disabled={opt.disabled}
            aria-pressed={active}
            onClick={() => onValueChange(opt.value)}
            className={cn(
              'inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[var(--radius-sm)] font-medium whitespace-nowrap',
              'transition-[background-color,color,box-shadow] duration-[var(--dur-fast)] ease-[var(--ease-strong-out)]',
              'disabled:opacity-40 disabled:pointer-events-none',
              size === 'sm' ? 'h-7 px-2 text-xs' : 'h-8 px-3 text-[0.8125rem]',
              active
                ? 'bg-card text-foreground shadow-[var(--seg-active-shadow)]'
                : opt.muted
                  ? 'text-foreground/75 bg-card/50 hover:bg-card/80'
                  : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
