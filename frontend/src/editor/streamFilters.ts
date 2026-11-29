import type { StreamView } from "@/api/client";
import type { Translate } from "@/i18n/messages";

export function streamFilters(
  { type, filters }: Pick<StreamView, "type" | "filters">,
  t: Translate,
): string {
  if (filters.length === 0) {
    return type === "default" ? t("Fallback (no filter)") : t("No filters");
  }

  return filters
    .map(({ name, mode, payload }) => {
      const label = name === "country" ? t("Country") : name;
      const qualifier =
        name === "country" && mode === "accept" ? "" : ` (${mode})`;
      if (
        Array.isArray(payload) &&
        payload.every((value) => typeof value === "string")
      ) {
        return `${label}${qualifier}: ${payload.join(", ")}`;
      }
      return `${label}${qualifier}: ${typeof payload === "string" ? payload : JSON.stringify(payload)}`;
    })
    .join(" · ");
}
