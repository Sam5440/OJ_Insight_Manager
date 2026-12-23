import { type ReactElement, type ReactNode } from 'react';
import { Tooltip as BaseTooltip } from '@base-ui/react/tooltip';
import { Popover as BasePopover } from '@base-ui/react/popover';
import { Menu as BaseMenu } from '@base-ui/react/menu';
import { cn } from '@/lib/utils';

/**
 * Shared Tooltip Provider (vibedesign No.025):
 * Warm-up delay 350ms on first hover, instant 0ms switch within group, 400ms cooldown.
 */
export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <BaseTooltip.Provider delay={350} closeDelay={150} timeout={400}>
      {children}
    </BaseTooltip.Provider>
  );
}

/** Text-only supplemental hint for a single element (vibedesign No.009) */
export function Tooltip({
  content,
  side = 'top',
  children,
}: {
  content: ReactNode;
  side?: 'top' | 'bottom' | 'left' | 'right';
  children: ReactElement;
}) {
  if (!content) return children;
  return (
    <BaseTooltip.Root>
      <BaseTooltip.Trigger render={children} />
      <BaseTooltip.Portal>
        <BaseTooltip.Positioner side={side} sideOffset={8} collisionPadding={16} className="z-[var(--z-tooltip)]">
          <BaseTooltip.Popup
            className={cn(
              'max-w-[280px] rounded-[var(--radius-sm)] bg-primary px-2 py-1 text-xs font-medium text-primary-foreground shadow-[var(--shadow-md)]',
              'origin-[var(--transform-origin)]',
              'transition-[opacity,transform] duration-150 ease-[var(--ease-out)]',
              'data-[starting-style]:opacity-0 data-[starting-style]:scale-95',
              'data-[ending-style]:opacity-0 data-[ending-style]:scale-95',
            )}
          >
            {content}
          </BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    </BaseTooltip.Root>
  );
}

/** Interactive click-opened popover (vibedesign No.009: use instead of Tooltip when containing buttons/inputs) */
export const Popover = BasePopover.Root;
export const PopoverTrigger = BasePopover.Trigger;
export const PopoverClose = BasePopover.Close;

export function PopoverContent({
  side = 'bottom',
  align = 'start',
  className,
  children,
}: {
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'center' | 'end';
  className?: string;
  children: ReactNode;
}) {
  return (
    <BasePopover.Portal>
      <BasePopover.Positioner side={side} align={align} sideOffset={8} collisionPadding={16} className="z-[var(--z-popover)]">
        <BasePopover.Popup
          className={cn(
            'max-w-[calc(100vw-32px)] max-h-[var(--available-height)] overflow-y-auto',
            'rounded-[var(--radius-lg)] border border-border bg-popover p-4 text-popover-foreground shadow-[var(--shadow-md)]',
            'origin-[var(--transform-origin)] outline-none',
            'transition-[opacity,transform] duration-[var(--dur-fast)] ease-[var(--ease-out)]',
            'data-[starting-style]:opacity-0 data-[starting-style]:scale-95',
            'data-[ending-style]:opacity-0 data-[ending-style]:scale-95',
            className,
          )}
        >
          {children}
        </BasePopover.Popup>
      </BasePopover.Positioner>
    </BasePopover.Portal>
  );
}

/** Action menu triggered by button click (vibedesign No.020: distinct from Select) */
export const DropdownMenu = BaseMenu.Root;
export const DropdownMenuTrigger = BaseMenu.Trigger;
export const DropdownMenuSeparator = () => <BaseMenu.Separator className="my-1 h-px bg-border-soft" />;

export function DropdownMenuContent({
  side = 'bottom',
  align = 'end',
  className,
  children,
}: {
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'center' | 'end';
  className?: string;
  children: ReactNode;
}) {
  return (
    <BaseMenu.Portal>
      <BaseMenu.Positioner side={side} align={align} sideOffset={8} collisionPadding={16} className="z-[var(--z-popover)]">
        <BaseMenu.Popup
          className={cn(
            'min-w-[180px] max-w-[calc(100vw-32px)] rounded-[var(--radius-lg)] border border-border bg-popover p-2 text-popover-foreground shadow-[var(--shadow-md)]',
            'flex flex-col gap-0.5 origin-[var(--transform-origin)] outline-none',
            'transition-[opacity,transform] duration-[var(--dur-fast)] ease-[var(--ease-out)]',
            'data-[starting-style]:opacity-0 data-[starting-style]:scale-95',
            'data-[ending-style]:opacity-0 data-[ending-style]:scale-95',
            className,
          )}
        >
          {children}
        </BaseMenu.Popup>
      </BaseMenu.Positioner>
    </BaseMenu.Portal>
  );
}

export function DropdownMenuItem({
  className,
  destructive,
  ...props
}: React.ComponentProps<typeof BaseMenu.Item> & { destructive?: boolean }) {
  return (
    <BaseMenu.Item
      data-kubai-trigger=""
      className={cn(
        'flex min-h-9 cursor-pointer select-none items-center gap-2 rounded-[var(--radius-sm)] px-2 py-1 text-sm outline-none',
        'transition-colors duration-100',
        destructive
          ? 'text-[var(--bad)] data-[highlighted]:bg-[var(--bad-bg)]'
          : 'text-foreground data-[highlighted]:bg-secondary',
        'data-[disabled]:pointer-events-none data-[disabled]:opacity-40',
        className,
      )}
      {...props}
    />
  );
}
