import { useId, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { TabPanel, Tabs } from "../../../shared/ui/tabs.tsx";
import { UpstreamKinds } from "../constants/upstream-kinds.ts";
import { UpstreamStatuses } from "../constants/upstream-statuses.ts";
import { TAB_ITEMS, type UpstreamTab, UpstreamTabs } from "../constants/upstream-tabs.ts";
import { useSyncTools } from "../hooks/use-sync-tools.ts";
import { useUpdateUpstream } from "../hooks/use-update-upstream.ts";
import type { RenderToolsTab } from "../interfaces/tools-tab.interfaces.ts";
import type { IUpstreamDetail } from "../interfaces/upstreams.interfaces.ts";
import { mapSyncError, mapSyncErrorAboveTools } from "../messages/sync.messages.ts";
import { LAST_SYNC_FAILED_COPY } from "../messages/upstreams.messages.ts";
import { parseUpstreamTab } from "../validators/upstream-tab.schema.ts";
import { ArchiveUpstreamDialog } from "./archive-upstream-dialog.tsx";
import { DisableUpstreamDialog } from "./disable-upstream-dialog.tsx";
import { ErrorBanner } from "./error-banner.tsx";
import { RotateCredentialDialog } from "./rotate-credential-dialog.tsx";
import { UpstreamCredentialTab } from "./upstream-credential-tab.tsx";
import { UpstreamHeader } from "./upstream-header.tsx";
import { UpstreamSettingsTab } from "./upstream-settings-tab.tsx";

export interface IUpstreamDetailViewProps {
  readonly workspaceId: string;
  readonly upstream: IUpstreamDetail;
  readonly canManage: boolean;
  readonly upstreamsPath: string;
  readonly buildAgentPath: (agentId: string) => string;
  readonly renderToolsTab: RenderToolsTab;
}

type OpenDialog = "none" | "disable" | "archive" | "rotate";

export function UpstreamDetailView({
  workspaceId,
  upstream,
  canManage,
  upstreamsPath,
  buildAgentPath,
  renderToolsTab,
}: IUpstreamDetailViewProps) {
  const tabsId = useId();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const settingsUpdate = useUpdateUpstream(workspaceId, upstream.id);
  const statusUpdate = useUpdateUpstream(workspaceId, upstream.id);
  const [openDialog, setOpenDialog] = useState<OpenDialog>("none");
  const [notice, setNotice] = useState<IDisplayError | null>(null);

  const [syncError, setSyncError] = useState<unknown>(null);
  const syncTools = useSyncTools(workspaceId);

  const activeTab = parseUpstreamTab(searchParams.get("tab"), upstream.kind);
  const canSync =
    canManage &&
    upstream.kind === UpstreamKinds.MCP_REMOTE &&
    upstream.status !== UpstreamStatuses.DISABLED;

  function open(dialog: OpenDialog): void {
    setNotice(null);
    setOpenDialog(dialog);
  }

  function closeDialog(): void {
    setOpenDialog("none");
  }

  function selectTab(tab: UpstreamTab): void {
    setNotice(null);
    setSyncError(null);
    setSearchParams({ tab }, { replace: true });
  }

  function sync(): void {
    setNotice(null);
    setSyncError(null);
    syncTools.mutate(upstream, {
      onError: (error) => {
        setSyncError(error);
      },
    });
  }

  function syncErrorCopy(): IDisplayError | null {
    if (syncError === null) {
      return null;
    }
    return activeTab === UpstreamTabs.TOOLS
      ? mapSyncErrorAboveTools(syncError, upstream.lastSyncedAt)
      : mapSyncError(syncError);
  }

  const syncProps = {
    isSyncing: syncTools.isPending,
    ...(canSync ? { onSync: sync } : {}),
  };

  function renderTab() {
    switch (activeTab) {
      case UpstreamTabs.SETTINGS:
        return (
          <UpstreamSettingsTab
            settingsUpdate={settingsUpdate}
            statusUpdate={statusUpdate}
            upstream={upstream}
            canManage={canManage}
            buildAgentPath={buildAgentPath}
            onDisable={() => {
              open("disable");
            }}
            onNotice={setNotice}
          />
        );
      case UpstreamTabs.CREDENTIAL:
        return (
          <UpstreamCredentialTab
            upstream={upstream}
            canManage={canManage}
            onRotate={() => {
              open("rotate");
            }}
          />
        );
      case UpstreamTabs.TOOLS:
        return renderToolsTab({
          upstreamId: upstream.id,
          lastSyncedAt: upstream.lastSyncedAt,
          ...syncProps,
        });
    }
  }

  return (
    <>
      <UpstreamHeader
        upstream={upstream}
        canManage={canManage}
        {...syncProps}
        onArchive={() => {
          open("archive");
        }}
      />
      <Tabs
        idPrefix={tabsId}
        label="Upstream sections"
        items={TAB_ITEMS[upstream.kind]}
        activeId={activeTab}
        onSelect={selectTab}
      />
      {upstream.status === UpstreamStatuses.UNREACHABLE && syncError === null ? (
        <ErrorBanner error={LAST_SYNC_FAILED_COPY} />
      ) : null}
      <ErrorBanner error={syncErrorCopy()} />
      <ErrorBanner error={notice} />
      <TabPanel idPrefix={tabsId} activeId={activeTab}>
        {renderTab()}
      </TabPanel>
      {openDialog === "disable" ? (
        <DisableUpstreamDialog
          workspaceId={workspaceId}
          upstream={upstream}
          onClose={closeDialog}
        />
      ) : null}
      {openDialog === "rotate" ? (
        <RotateCredentialDialog
          workspaceId={workspaceId}
          upstream={upstream}
          onClose={closeDialog}
        />
      ) : null}
      {openDialog === "archive" ? (
        <ArchiveUpstreamDialog
          workspaceId={workspaceId}
          upstream={upstream}
          buildAgentPath={buildAgentPath}
          onClose={closeDialog}
          onArchived={() => {
            void navigate(upstreamsPath);
          }}
        />
      ) : null}
    </>
  );
}
