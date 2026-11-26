import { useReducer, useState } from "react";

import type { StreamView } from "@/api/client";

import { createDraft, draftReducer, isDirty } from "./draft";

/**
 * The editable draft of one stream, seeded from `stream` (the query data).
 *
 * IMPORTANT: when `stream` is replaced by a refetch, a clean draft re-seeds from it and a dirty one
 * keeps its edits but compares and discards against the new stream, so a background refetch never
 * discards typed work. Mount it per stream (`key={stream.id}`). After a successful save the caller
 * dispatches `{ type: "reset", stream: <the PUT response> }`.
 */
export function useStreamDraft(stream: StreamView) {
  const [draft, dispatch] = useReducer(draftReducer, stream, createDraft);
  const [source, setSource] = useState(stream);
  if (source !== stream) {
    setSource(stream);
    dispatch({ type: isDirty(draft) ? "rebase" : "reset", stream });
  }
  return { draft, dispatch };
}
