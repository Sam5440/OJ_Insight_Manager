import { forwardRef, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactElement } from 'react';
import { Button as BaseButton } from '@base-ui/react/button';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';
import { RefreshIcon } from './icons';

export const buttonVariants = cva(
  [
    'ui-btn inline-flex items-center justify-center gap-2 shrink-0 whitespace-nowrap font-medium select-none',
    'border border-transparent transition-[background-color,color,border-color,box-shadow,transform] duration-[var(--dur-fast)] ease-[var(--ease-strong-out)]',
    'cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
    'disabled:pointer-events-none disabled:opacity-50',
    'active:scale-[0.985]',
    '[&_svg]:pointer-events-none [&_svg]:shrink-0',
  ].join(' '),
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground shadow-[var(--shadow-xs)] hover:opacity-90',
        secondary: 'bg-secondary text-secondary-foreground border-border hover:bg-[var(--panel-3)]',
        outline: 'bg-card text-foreground border-border hover:bg-secondary hover:border-[var(--line-strong)]',
        ghost: 'bg-transparent text-muted-foreground hover:bg-secondary hover:text-foreground',
        destructive: 'bg-[var(--bad)] text-[var(--destructive-foreground)] shadow-[var(--shadow-xs)] hover:opacity-90',
        'destructive-outline': 'bg-card text-[var(--bad)] border-[var(--bad-border)] hover:bg-[var(--bad-bg)]',
        link: 'bg-transparent text-foreground underline-offset-4 hover:underline p-0 h-auto',
      },
      size: {
        xs: 'h-7 px-2 text-xs rounded-[var(--radius-sm)] gap-1',
        sm: 'h-8 px-3 text-[0.8125rem] rounded-[var(--radius-sm)] gap-1.5',
        md: 'h-9 px-4 text-sm rounded-[var(--radius-sm)] gap-2',
        lg: 'h-11 px-5 text-sm rounded-[var(--radius-md)] gap-2',
        icon: 'h-9 w-9 rounded-[var(--radius-sm)] p-0 touch-target',
        'icon-sm': 'h-8 w-8 rounded-[var(--radius-sm)] p-0 touch-target',
        'icon-xs': 'h-7 w-7 rounded-[var(--radius-sm)] p-0',
      },
    },
    defaultVariants: {
      variant: 'outline',
      size: 'md',
    },
  },
);

export interface ButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'color'>,
    VariantProps<typeof buttonVariants> {
  /** Base UI render prop for polymorphic links/elements */
  render?: ReactElement;
  nativeButton?: boolean;
  /** Locks width at click time & displays centered spinner (vibedesign No.028) */
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant, size, loading = false, disabled, children, style, type = 'button', ...props },
  ref,
) {
  const innerRef = useRef<HTMLButtonElement | null>(null);
  const [lockedWidth, setLockedWidth] = useState<number | undefined>(undefined);

  useEffect(() => {
    if (!loading) {
      setLockedWidth(undefined);
    } else if (innerRef.current && lockedWidth === undefined) {
      setLockedWidth(innerRef.current.getBoundingClientRect().width);
    }
  }, [loading, lockedWidth]);

  const setRefs = (node: HTMLButtonElement | null) => {
    innerRef.current = node;
    if (typeof ref === 'function') ref(node);
    else if (ref) (ref as { current: HTMLButtonElement | null }).current = node;
  };

  return (
    <BaseButton
      ref={setRefs}
      type={props.render ? undefined : type}
      disabled={disabled || loading}
      data-kubai-trigger=""
      className={cn(buttonVariants({ variant, size }), loading && 'relative', className)}
      style={loading && lockedWidth ? { ...style, width: lockedWidth } : style}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? (
        <>
          <span className="inline-flex items-center justify-center opacity-0">{children}</span>
          <span className="pointer-events-none absolute inset-0 inline-flex items-center justify-center">
            <RefreshIcon size={15} className="ui-spin" trigger="none" />
          </span>
        </>
      ) : (
        children
      )}
    </BaseButton>
  );
});
