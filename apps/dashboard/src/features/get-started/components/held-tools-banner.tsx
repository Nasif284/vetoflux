import { Banner } from "../../../shared/ui/banner.tsx";
import { ToolStatuses, useToolCount } from "../../tools/index.ts";
import { heldToolsTitle } from "../messages/get-started.messages.ts";

export interface IHeldToolsBannerProps {
  readonly workspaceId: string;
}

/** Counts the whole workspace, like the number beside Tools in the sidebar. */
export function HeldToolsBanner({ workspaceId }: IHeldToolsBannerProps) {
  const heldQuery = useToolCount(workspaceId, { status: ToolStatuses.HELD, upstreamId: null });

  if (!heldQuery.isSuccess || heldQuery.data === 0) {
    return null;
  }
  return (
    <Banner
      tone="held"
      title={heldToolsTitle(heldQuery.data)}
      message="You can go on now and review the others later from Tools."
    />
  );
}
