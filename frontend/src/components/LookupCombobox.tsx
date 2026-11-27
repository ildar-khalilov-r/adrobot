import { useState } from "react";

import type { Option } from "@/api/client";
import { rankOptions } from "@/components/rankOptions";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { inputClassName } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

interface LookupComboboxProps<T extends Option> {
  /** `undefined` means the options are still loading. */
  options: readonly T[] | undefined;
  value: number | null;
  onSelect: (id: number) => void;
  id?: string;
  "aria-label"?: string;
  optionLabel?: (option: T) => string;
  optionDisabled?: (option: T) => boolean;
  disabled?: boolean;
  placeholder?: string;
  emptyMessage: string;
}

interface OptionListProps<T extends Option> {
  options: readonly T[];
  value: number | null;
  optionLabel: (option: T) => string;
  optionDisabled: (option: T) => boolean;
  onPick: (id: number) => void;
}

function OptionList<T extends Option>({
  options,
  value,
  optionLabel,
  optionDisabled,
  onPick,
}: OptionListProps<T>) {
  const [query, setQuery] = useState("");
  const visible = rankOptions(options, query, optionLabel);

  return (
    <Command shouldFilter={false}>
      <CommandInput
        value={query}
        onValueChange={setQuery}
        placeholder="Search by id or name…"
      />
      <CommandList>
        <CommandEmpty>No match for “{query.trim()}”</CommandEmpty>
        <CommandGroup>
          {visible.map((option) => (
            <CommandItem
              key={option.id}
              value={String(option.id)}
              disabled={optionDisabled(option)}
              onSelect={() => onPick(option.id)}
            >
              <span className="truncate">{optionLabel(option)}</span>
              {option.id === value && <span aria-hidden="true">✓</span>}
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </Command>
  );
}

export function LookupCombobox<T extends Option>({
  options,
  value,
  onSelect,
  id,
  "aria-label": ariaLabel,
  optionLabel = (option) => option.name,
  optionDisabled = () => false,
  disabled = false,
  placeholder = "Select…",
  emptyMessage,
}: LookupComboboxProps<T>) {
  const [open, setOpen] = useState(false);

  const selected = options?.find((option) => option.id === value);

  function triggerLabel(): string {
    if (options === undefined) {
      return placeholder;
    }
    if (options.length === 0) {
      return emptyMessage;
    }
    return selected ? optionLabel(selected) : placeholder;
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        id={id}
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        disabled={disabled || options === undefined || options.length === 0}
        className={cn(
          inputClassName,
          "flex items-center justify-between gap-2 text-left",
          !selected && "text-muted-foreground",
        )}
      >
        <span className="truncate">{triggerLabel()}</span>
        <span aria-hidden="true">▾</span>
      </PopoverTrigger>
      <PopoverContent>
        {options !== undefined && (
          <OptionList
            options={options}
            value={value}
            optionLabel={optionLabel}
            optionDisabled={optionDisabled}
            onPick={(optionId) => {
              onSelect(optionId);
              setOpen(false);
            }}
          />
        )}
      </PopoverContent>
    </Popover>
  );
}
