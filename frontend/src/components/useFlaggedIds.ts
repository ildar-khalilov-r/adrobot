import { useCallback, useState } from "react";

export type FlagChange = (id: number, flagged: boolean) => void;

/**
 * The set of ids currently flagged, reduced to whether any is, plus the callback that flags or clears one.
 *
 * IMPORTANT: `onFlagChange` is stable, so a child can report from an effect and clear its entry when it
 * unmounts.
 */
export function useFlaggedIds() {
  const [flaggedIds, setFlaggedIds] = useState<ReadonlySet<number>>(new Set());
  const onFlagChange = useCallback<FlagChange>((id, flagged) => {
    setFlaggedIds((current) => {
      if (current.has(id) === flagged) {
        return current;
      }
      const next = new Set(current);
      if (flagged) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  }, []);
  return { any: flaggedIds.size > 0, onFlagChange };
}
