import { Badge } from "@/components/ui/badge";

export function StateBadge({ state }: { state: string }) {
  return (
    <Badge variant={state === "active" ? "default" : "secondary"}>
      {state}
    </Badge>
  );
}
