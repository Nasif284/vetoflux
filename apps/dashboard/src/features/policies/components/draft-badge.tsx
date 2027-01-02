import { useCurrentWorkspace } from "../../workspaces/index.ts";
import { useDraft } from "../hooks/use-draft.ts";

export function DraftBadge() {
  const { workspaceId } = useCurrentWorkspace();
  const draftQuery = useDraft(workspaceId);

  if (!draftQuery.isSuccess) {
    return null;
  }

  return (
    <span className="flex h-[20px] min-w-[20px] shrink-0 items-center justify-center rounded-full bg-bg-muted px-6 text-small-medium text-text-secondary">
      Draft
    </span>
  );
}
