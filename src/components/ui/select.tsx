import * as SelectPrimitive from '@radix-ui/react-select';
import { Check, ChevronDown, ChevronUp } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  group?: string;
}

interface SelectProps {
  value: string;
  onValueChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
}

const EMPTY_VALUE = '__oj_insight_empty__';

function renderItem(option: SelectOption) {
  const itemValue = option.value || EMPTY_VALUE;
  return (
    <SelectPrimitive.Item className="ui-select-item" key={itemValue} value={itemValue} disabled={option.disabled}>
      <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator className="ui-select-indicator"><Check size={14} /></SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  );
}

/** Project shadcn/Nova Select primitive used by all application dropdowns. */
export function Select({ value, onValueChange, options, placeholder, ariaLabel, className, disabled }: SelectProps) {
  const selected = options.some((option) => option.value === value) ? (value || EMPTY_VALUE) : EMPTY_VALUE;
  const hasGroups = options.some((option) => option.group);

  const groups: Array<{ name: string; items: SelectOption[] }> = [];
  if (hasGroups) {
    const map = new Map<string, SelectOption[]>();
    for (const opt of options) {
      const name = opt.group || '其他';
      let list = map.get(name);
      if (!list) { list = []; map.set(name, list); groups.push({ name, items: list }); }
      list.push(opt);
    }
  }

  return (
    <SelectPrimitive.Root value={selected} onValueChange={(next) => onValueChange(next === EMPTY_VALUE ? '' : next)} disabled={disabled}>
      <SelectPrimitive.Trigger aria-label={ariaLabel} className={`ui-select-trigger${className ? ` ${className}` : ''}`}>
        <span className="ui-select-value">
          <SelectPrimitive.Value placeholder={placeholder}>{options.find((option) => option.value === value)?.label ?? placeholder}</SelectPrimitive.Value>
        </span>
        <SelectPrimitive.Icon className="ui-select-chevron"><ChevronDown size={15} /></SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content className="ui-select-content" position="popper" sideOffset={5}>
          <SelectPrimitive.ScrollUpButton className="ui-select-scroll"><ChevronUp size={14} /></SelectPrimitive.ScrollUpButton>
          <SelectPrimitive.Viewport className="ui-select-viewport">
            {hasGroups
              ? groups.map((g) => (
                  <SelectPrimitive.Group key={g.name}>
                    <SelectPrimitive.Label className="ui-select-group-label">{g.name}</SelectPrimitive.Label>
                    {g.items.map(renderItem)}
                  </SelectPrimitive.Group>
                ))
              : options.map(renderItem)}
          </SelectPrimitive.Viewport>
          <SelectPrimitive.ScrollDownButton className="ui-select-scroll"><ChevronDown size={14} /></SelectPrimitive.ScrollDownButton>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
