import { useId, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import type { DisplayError } from "../../../shared/errors/error-copy.ts";
import { TabPanel, Tabs } from "../../../shared/ui/tabs.tsx";
import { UpstreamKinds } from "../constants/upstream-kinds.ts";
import { UpstreamStatuses } from "../constants/upstream-statuses.ts";
import {
  LOCAL_UPSTREAM_TAB_ITEMS,
  UPSTREAM_TAB_ITEMS,
  type UpstreamTab,
  UpstreamTabs,
} from "../constants/upstream-tabs.ts";
import { useUpdateUpstream } from "../hooks/use-update-upstream.ts";
import type { UpstreamDetail } from "../interfaces/upstreams.interfaces.ts";
import { LAST_SYNC_FAILED_COPY } from "../messages/upstreams.messages.ts";
import { parseUpstreamTab } from "../validators/upstream-tab.schema.ts";
import { ArchiveUpstreamDialog } from "./archive-upstream-dialog.tsx";
import { DisableUpstreamDialog } from "./disable-upstream-dialog.tsx";
import { ErrorBanner } from "./error-banner.tsx";
import { RotateCredentialDialog } from "./rotate-credential-dialog.tsx";
import { UpstreamCredentialTab } from "./upstream-credential-tab.tsx";
import { UpstreamHeader } from "./upstream-header.tsx";
import { UpstreamSettingsTab } from "./upstream-settings-tab.tsx";

export interface UpstreamDetailViewProps {
  readonly workspaceId: string;
  readonly upstream: UpstreamDetail;
  readonly canManage: boolean;
  readonly upstreamsPath: string;
  readonly buildAgentPath: (agentId: string) => string;
}

type OpenDialog = "none" | "disable" | "archive" | "rotate";

export function UpstreamDetailView({
  workspaceId,
  upstream,
  canManage,
  upstreamsPath,
  buildAgentPath,
}: UpstreamDetailViewProps) {
  const tabsId = useId();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const settingsUpdate = useUpdateUpstream(workspaceId, upstream.id);
  const statusUpdate = useUpdateUpstream(workspaceId, upstream.id);
  const [openDialog, setOpenDialog] = useState<OpenDialog>("none");
  const [notice, setNotice] = useState<DisplayError | null>(null);

  const isLocal = upstream.kind === UpstreamKinds.MCP_LOCAL;
  const activeTab = isLocal ? UpstreamTabs.SETTINGS : parseUpstreamTab(searchParams.get("tab"));

  function open(dialog: OpenDialog): void {
    setNotice(null);
    setOpenDialog(dialog);
  }

  function closeDialog(): void {
    setOpenDialog("none");
  }

  function selectTab(tab: UpstreamTab): void {
    setNotice(null);
    setSearchParams({ tab }, { replace: true });
  }

  return (
    <>
      <UpstreamHeader
        upstream={upstream}
        canManage={canManage}
        onArchive={() => {
          open("archive");
        }}
      />
      <Tabs
        idPrefix={tabsId}
        label="Upstream sections"
        items={isLocal ? LOCAL_UPSTREAM_TAB_ITEMS : UPSTREAM_TAB_ITEMS}
        activeId={activeTab}
        onSelect={selectTab}
      />
      {upstream.status === UpstreamStatuses.UNREACHABLE ? (
        <ErrorBanner error={LAST_SYNC_FAILED_COPY} />
      ) : null}
      <ErrorBanner error={notice} />
      <TabPanel idPrefix={tabsId} activeId={activeTab}>
        {activeTab === UpstreamTabs.SETTINGS ? (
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
        ) : (
          <UpstreamCredentialTab
            upstream={upstream}
            canManage={canManage}
            onRotate={() => {
              open("rotate");
            }}
          />
        )}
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
