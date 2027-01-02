import { useEffect, useState } from "react";
import type { IPolicyVersion } from "../interfaces/policies.interfaces.ts";
import { useDraftAutosave } from "./use-draft-autosave.ts";
import { useDraftEditor } from "./use-draft-editor.ts";

export interface IUseEditedDraftOptions {
  readonly workspaceId: string;
  /** The draft of the last read; undefined while there is none. */
  readonly serverDraft: IPolicyVersion | undefined;
  /** The draft this page discarded itself; the cache may still hold it for a moment. */
  readonly closedDraftId: string | null;
  readonly canEdit: boolean;
  readonly onReplaceFromServer?: (latestDraft: IPolicyVersion) => void;
}

/**
 * The draft on the screen, its rules and its saving. A background read may find another draft or
 * none; unsaved edits are then kept and the person is told, instead of being replaced silently.
 */
export function useEditedDraft({
  workspaceId,
  serverDraft: lastReadDraft,
  closedDraftId,
  canEdit,
  onReplaceFromServer,
}: IUseEditedDraftOptions) {
  const serverDraft = lastReadDraft?.id === closedDraftId ? undefined : lastReadDraft;
  const [draft, setDraft] = useState(serverDraft);
  const editor = useDraftEditor(draft);
  const autosave = useDraftAutosave({
    workspaceId,
    draft,
    items: editor.items,
    canEdit,
    onOpenRules: editor.openRules,
    onReplaceFromServer: (latestDraft) => {
      setDraft(latestDraft);
      editor.replaceFromServer(latestDraft);
      onReplaceFromServer?.(latestDraft);
    },
  });
  const { isDirty, saveStatus, stopSaving } = autosave;

  const isReplaced = draft !== undefined && serverDraft?.id !== draft.id;
  const mustKeepEdits =
    isReplaced && draft.id !== closedDraftId && (isDirty || saveStatus.kind === "saving");
  if (serverDraft !== draft && !mustKeepEdits) {
    setDraft(serverDraft);
  }

  const isGone = serverDraft === undefined;
  useEffect(() => {
    if (mustKeepEdits) {
      stopSaving(isGone ? "gone" : "conflict");
    }
  }, [isGone, mustKeepEdits, stopSaving]);

  return { draft, editor, autosave };
}
