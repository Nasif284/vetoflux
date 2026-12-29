import { isLostAnswer } from "../../../shared/errors/lost-answer.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { IconChevronRight } from "../../../shared/ui/icons/chevron-right.tsx";
import type { IUpstreamSummary, useSyncTools } from "../../upstreams/index.ts";
import { notSyncedCopy } from "../messages/get-started.messages.ts";
import { StepActions } from "./step-actions.tsx";

export interface IServerSyncNoticeProps {
  readonly server: IUpstreamSummary;
  readonly sync: ReturnType<typeof useSyncTools>;
  /** False when the last sync worked and found nothing. */
  readonly isUnsynced: boolean;
  readonly onOpenUpstream: (upstreamId: string) => void;
}

/** For a server without tools: they were never read, or there are none. */
export function ServerSyncNotice({
  server,
  sync,
  isUnsynced,
  onOpenUpstream,
}: IServerSyncNoticeProps) {
  const openUpstream = (
    <Button
      variant="ghost"
      size="sm"
      className="-mt-9 -mr-8"
      onClick={() => {
        onOpenUpstream(server.id);
      }}
    >
      Open upstream
    </Button>
  );

  function renderNotice() {
    if (sync.isPending) {
      return <Banner tone="info" title={`Reading the tools of ${server.name}…`} />;
    }
    if (isUnsynced) {
      const copy = notSyncedCopy(server.name, sync.error, isLostAnswer(sync.error));
      return (
        <Banner tone={copy.tone} title={copy.title} message={copy.message} action={openUpstream} />
      );
    }
    return (
      <Banner
        tone="neutral"
        title={`${server.name} has no tools`}
        message="The last sync found nothing. Add tools on the server, then sync again."
        action={openUpstream}
      />
    );
  }

  return (
    <>
      {renderNotice()}
      <StepActions>
        <Button
          icon={<IconChevronRight size={16} />}
          loading={sync.isPending}
          onClick={() => {
            sync.mutate(server);
          }}
        >
          Sync tools now
        </Button>
      </StepActions>
    </>
  );
}
