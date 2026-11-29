import { useState } from "react";

import { useLanguage } from "@/i18n/language";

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
  "aria-describedby"?: string;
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
  const { t } = useLanguage();
  const [query, setQuery] = useState("");
  const visible = rankOptions(options, query, optionLabel);

  return (
    <Command shouldFilter={false} label={t("Search options")}>
      <CommandInput
        value={query}
        onValueChange={setQuery}
        placeholder={t("Search by id or name…")}
      />
      <CommandList label={t("Options")}>
        <CommandEmpty>
          {t("No match for “{query}”", { query: query.trim() })}
        </CommandEmpty>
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
  "aria-describedby": describedBy,
  optionLabel = (option) => option.name,
  optionDisabled = () => false,
  disabled = false,
  placeholder,
  emptyMessage,
}: LookupComboboxProps<T>) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);

  const prompt = placeholder ?? t("Select…");
  const selected = options?.find((option) => option.id === value);

  function triggerLabel(): string {
    if (options === undefined) {
      return prompt;
    }
    if (options.length === 0) {
      return emptyMessage;
    }
    return selected ? optionLabel(selected) : prompt;
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        id={id}
        role="combobox"
        aria-label={ariaLabel}
        aria-describedby={describedBy}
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
