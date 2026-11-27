import type { Option } from "@/api/client";

/**
 * Filters `options` by a typed query: an option whose id equals the trimmed query comes first,
 * then those whose id starts with it or whose label contains it, in their original order.
 */
export function rankOptions<T extends Option>(
  options: readonly T[],
  query: string,
  optionLabel: (option: T) => string,
): T[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") {
    return [...options];
  }
  const exact: T[] = [];
  const rest: T[] = [];
  for (const option of options) {
    const id = String(option.id);
    if (id === needle) {
      exact.push(option);
    } else if (
      id.startsWith(needle) ||
      optionLabel(option).toLowerCase().includes(needle)
    ) {
      rest.push(option);
    }
  }
  return [...exact, ...rest];
}
