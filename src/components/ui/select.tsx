import { useMemo, useState } from 'react';
import { Select as BaseSelect } from '@base-ui/react/select';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';
import { CheckIcon, ChevronDownIcon, ChevronUpIcon, SearchIcon } from './icons';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  group?: string;
}

export interface SelectProps {
  value: string;
  onValueChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
  /** Enable in-menu search box for long/dynamic lists (vibedesign No.020) */
  searchable?: boolean;
  searchPlaceholder?: string;
  size?: 'sm' | 'md';
}

const EMPTY_VALUE = '__oj_empty__';

export function Select({
  value,
  onValueChange,
  options,
  placeholder,
  ariaLabel,
  className,
  disabled,
  searchable,
  searchPlaceholder,
  size = 'md',
}: SelectProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const autoSearch = searchable ?? options.length >= 10;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!autoSearch || !q) return options;
    return options.filter((o) => o.label.toLowerCase().includes(q) || (o.group?.toLowerCase().includes(q) ?? false));
  }, [options, query, autoSearch]);

  const hasGroups = filtered.some((o) => o.group);
  const groups = useMemo(() => {
    if (!hasGroups) return [];
    const map = new Map<string, SelectOption[]>();
    const out: Array<{ name: string; items: SelectOption[] }> = [];
    for (const opt of filtered) {
      const name = opt.group || t('common.other');
      let list = map.get(name);
      if (!list) {
        list = [];
        map.set(name, list);
        out.push({ name, items: list });
      }
      list.push(opt);
    }
    return out;
  }, [filtered, hasGroups, t]);

  const encoded = options.some((o) => o.value === value) ? (value || EMPTY_VALUE) : EMPTY_VALUE;
  const activeLabel = options.find((o) => o.value === value)?.label;

  return (
    <BaseSelect.Root
      value={encoded}
      disabled={disabled}
      onOpenChange={(open) => { if (!open) setQuery(''); }}
      onValueChange={(next) => {
        if (next == null) return;
        onValueChange(next === EMPTY_VALUE ? '' : String(next));
      }}
    >
      <BaseSelect.Trigger
        aria-label={ariaLabel}
        data-kubai-trigger=""
        className={cn(
          'inline-flex w-full min-w-0 items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-input bg-card text-foreground',
          'transition-[border-color,box-shadow,background-color] duration-[var(--dur-fast)] ease-[var(--ease-out)]',
          'cursor-pointer select-none hover:border-[var(--line-strong)] hover:bg-[var(--panel-2)]/50',
          'focus-visible:outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25',
          'disabled:cursor-not-allowed disabled:opacity-50',
          size === 'sm' ? 'h-8 px-2 text-[0.8125rem]' : 'h-9 px-3 text-sm',
          className,
        )}
      >
        <span className={cn('min-w-0 truncate text-left', !activeLabel && 'text-subtle')}>
          <BaseSelect.Value placeholder={placeholder}>{activeLabel ?? placeholder ?? ''}</BaseSelect.Value>
        </span>
        <BaseSelect.Icon className="inline-flex shrink-0 text-muted-foreground transition-transform duration-[var(--dur-fast)] ease-[var(--ease-out)] data-[popup-open]:rotate-180">
          <ChevronDownIcon size={14} trigger="none" />
        </BaseSelect.Icon>
      </BaseSelect.Trigger>

      <BaseSelect.Portal>
        <BaseSelect.Positioner
          sideOffset={8}
          collisionPadding={16}
          alignItemWithTrigger={false}
          className="z-[var(--z-popover)] outline-none"
        >
          <BaseSelect.Popup
            className={cn(
              'min-w-[min(var(--anchor-width),calc(100vw-32px))] max-w-[min(360px,calc(100vw-32px))] max-h-[min(360px,var(--available-height))]',
              'flex flex-col overflow-hidden rounded-[var(--radius-lg)] border border-border bg-popover text-popover-foreground shadow-[var(--shadow-md)]',
              'origin-[var(--transform-origin)]',
              'data-[starting-style]:opacity-0 data-[starting-style]:scale-95',
              'data-[ending-style]:opacity-0 data-[ending-style]:scale-95',
              'transition-[opacity,transform] duration-[var(--dur-fast)] ease-[var(--ease-out)]',
            )}
          >
            {autoSearch && (
              <div className="flex items-center gap-2 border-b border-border-soft p-2 focus-within:bg-secondary/40 transition-colors">
                <SearchIcon size={14} className="text-subtle shrink-0" trigger="none" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => e.stopPropagation()}
                  placeholder={searchPlaceholder || t('common.search')}
                  aria-label={t('common.search')}
                  className="h-7 w-full min-w-0 bg-transparent text-sm text-foreground placeholder:text-subtle outline-none focus-visible:outline-none"
                />
              </div>
            )}
            <BaseSelect.ScrollUpArrow className="flex h-6 items-center justify-center text-muted-foreground [&[hidden]]:hidden">
              <ChevronUpIcon size={14} trigger="none" />
            </BaseSelect.ScrollUpArrow>
            <BaseSelect.List className="flex flex-col gap-0.5 overflow-y-auto p-2 outline-none">
              {filtered.length === 0 ? (
                <div className="px-2 py-4 text-center text-xs text-subtle">
                  {t('common.searchNoResults', { q: query })}
                </div>
              ) : hasGroups ? (
                groups.map((g) => (
                  <BaseSelect.Group key={g.name} className="flex flex-col gap-0.5">
                    <BaseSelect.GroupLabel className="px-2 pt-2 pb-1 text-[0.6875rem] font-semibold uppercase tracking-wider text-subtle">
                      {g.name}
                    </BaseSelect.GroupLabel>
                    {g.items.map((opt) => (
                      <SelectOptionRow key={opt.value || EMPTY_VALUE} opt={opt} />
                    ))}
                  </BaseSelect.Group>
                ))
              ) : (
                filtered.map((opt) => (
                  <SelectOptionRow key={opt.value || EMPTY_VALUE} opt={opt} />
                ))
              )}
            </BaseSelect.List>
            <BaseSelect.ScrollDownArrow className="flex h-6 items-center justify-center text-muted-foreground [&[hidden]]:hidden">
              <ChevronDownIcon size={14} trigger="none" />
            </BaseSelect.ScrollDownArrow>
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
}

function SelectOptionRow({ opt }: { opt: SelectOption }) {
  const itemVal = opt.value || EMPTY_VALUE;
  return (
    <BaseSelect.Item
      value={itemVal}
      disabled={opt.disabled}
      className={cn(
        'flex min-h-9 cursor-pointer select-none items-center justify-between gap-2 rounded-[var(--radius-sm)] px-2 py-1 text-sm outline-none',
        'transition-colors duration-100',
        'data-[highlighted]:bg-secondary data-[highlighted]:text-foreground',
        'data-[selected]:font-medium',
        'data-[disabled]:pointer-events-none data-[disabled]:opacity-40',
      )}
    >
      <BaseSelect.ItemText className="min-w-0 truncate">{opt.label}</BaseSelect.ItemText>
      <BaseSelect.ItemIndicator className="inline-flex shrink-0 text-[var(--ok)]">
        <CheckIcon size={14} trigger="none" />
      </BaseSelect.ItemIndicator>
    </BaseSelect.Item>
  );
}
