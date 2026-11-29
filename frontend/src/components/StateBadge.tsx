import { Badge } from "@/components/ui/badge";

import { useLanguage } from "@/i18n/language";
import { stateLabel } from "@/i18n/messages";

export function StateBadge({ state }: { state: string }) {
  const { t } = useLanguage();
  return (
    <Badge variant={state === "active" ? "default" : "secondary"}>
      {stateLabel(state, t)}
    </Badge>
  );
}
