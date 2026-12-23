import { Tabs as BaseTabs } from '@base-ui/react/tabs';
import { cn } from '@/lib/utils';

export function Tabs({
  value,
  onValueChange,
  defaultValue,
  className,
  children,
}: {
  value?: string;
  defaultValue?: string;
  onValueChange?: (val: string) => void;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <BaseTabs.Root
      value={value}
      defaultValue={defaultValue}
      onValueChange={onValueChange ? (v) => onValueChange(String(v)) : undefined}
      className={cn('flex flex-col gap-4 min-w-0', className)}
    >
      {children}
    </BaseTabs.Root>
  );
}

/**
 * Pill TabsList with continuous sliding indicator (vibedesign No.015).
 * Concentric radii: outer 12px + p-1 (4px) -> inner indicator & tab 8px.
 */
export function TabsList({
  variant = 'pill',
  className,
  children,
}: {
  variant?: 'pill' | 'underline';
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <BaseTabs.List
      className={cn(
        'relative inline-flex max-w-full items-center gap-1 overflow-x-auto',
        variant === 'pill'
          ? 'w-fit rounded-[var(--radius-md)] border border-border bg-secondary p-1'
          : 'w-full border-b border-border pb-0 gap-4 rounded-none bg-transparent',
        className,
      )}
    >
      {children}
      <BaseTabs.Indicator
        className={cn(
          'absolute transition-[left,width,transform] duration-[var(--dur-base)] ease-[var(--ease-in-out)] pointer-events-none',
          variant === 'pill'
            ? 'top-1 bottom-1 left-[var(--active-tab-left)] w-[var(--active-tab-width)] rounded-[var(--radius-sm)] bg-card shadow-[var(--seg-active-shadow)] z-0'
            : 'bottom-[-1px] h-[2px] left-[var(--active-tab-left)] w-[var(--active-tab-width)] bg-primary rounded-full',
        )}
      />
    </BaseTabs.List>
  );
}

export function TabsTrigger({
  value,
  variant = 'pill',
  className,
  children,
  disabled,
}: {
  value: string;
  variant?: 'pill' | 'underline';
  className?: string;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <BaseTabs.Tab
      value={value}
      disabled={disabled}
      data-kubai-trigger=""
      className={cn(
        'relative z-10 inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap font-medium',
        'transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)]',
        'text-muted-foreground hover:text-foreground data-[active]:text-foreground',
        'disabled:pointer-events-none disabled:opacity-40',
        variant === 'pill'
          ? 'h-8 rounded-[var(--radius-sm)] px-3 text-[0.8125rem]'
          : 'h-10 px-1 text-sm border-b-2 border-transparent',
        className,
      )}
    >
      {children}
    </BaseTabs.Tab>
  );
}

export function TabsContent({
  value,
  className,
  children,
}: {
  value: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <BaseTabs.Panel value={value} className={cn('min-w-0 outline-none', className)}>
      {children}
    </BaseTabs.Panel>
  );
}
