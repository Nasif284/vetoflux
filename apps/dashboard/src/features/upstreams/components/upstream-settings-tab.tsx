import { useState } from "react";
import type { DisplayError } from "../../../shared/errors/error-copy.ts";
import { UpstreamKinds } from "../constants/upstream-kinds.ts";
import { UpstreamStatuses } from "../constants/upstream-statuses.ts";
import { useUpdateUpstream } from "../hooks/use-update-upstream.ts";
import type { UpstreamChanges, UpstreamDetail } from "../interfaces/upstreams.interfaces.ts";
import {
  isVersionConflict,
  mapSaveSettingsError,
  mapUpstreamWriteError,
} from "../messages/upstreams.messages.ts";
import { UpstreamAgentsCard } from "./upstream-agents-card.tsx";
import { UpstreamReadOnlySettings } from "./upstream-read-only-settings.tsx";
import { type SettingsFieldErrors, UpstreamSettingsForm } from "./upstream-settings-form.tsx";
import { UpstreamStatusCard } from "./upstream-status-card.tsx";

export interface UpstreamSettingsTabProps {
  readonly workspaceId: string;
  readonly upstream: UpstreamDetail;
  readonly canManage: boolean;
  readonly buildAgentPath: (agentId: string) => string;
  readonly onDisable: () => void;
  readonly onNotice: (notice: DisplayError | null) => void;
}

export function UpstreamSettingsTab({
  workspaceId,
  upstream,
  canManage,
  buildAgentPath,
  onDisable,
  onNotice,
}: UpstreamSettingsTabProps) {
  // Kept here and not in the form: a conflict remounts the form before the answer is handled.
  const { run: saveSettings, isPending: isSaving } = useUpdateUpstream(workspaceId, upstream.id);
  const { run: enableUpstream, isPending: isEnabling } = useUpdateUpstream(
    workspaceId,
    upstream.id,
  );
  // A new form after every save and conflict, so no typed credential outlives its request.
  const [formNumber, setFormNumber] = useState(0);

  function renewForm(): void {
    setFormNumber((number) => number + 1);
  }

  function save(
    changes: UpstreamChanges,
    showFieldErrors: (fieldErrors: SettingsFieldErrors | undefined) => void,
  ): void {
    onNotice(null);
    if (Object.keys(changes).length === 0) {
      return;
    }
    saveSettings(
      { version: upstream.version, ...changes },
      {
        onDone: renewForm,
        onFailed: (error) => {
          const mapped = mapSaveSettingsError(error, upstream.authType);
          onNotice(mapped.banner ?? null);
          showFieldErrors(mapped.fieldErrors);
          if (isVersionConflict(error)) {
            renewForm();
          }
        },
      },
    );
  }

  function enable(): void {
    onNotice(null);
    enableUpstream(
      { version: upstream.version, status: UpstreamStatuses.ACTIVE },
      {
        onDone: () => undefined,
        onFailed: (error) => {
          onNotice(mapUpstreamWriteError(error));
        },
      },
    );
  }

  return (
    <div className="flex w-full items-start gap-24">
      <div className="min-w-0 flex-1">
        {canManage && upstream.kind !== UpstreamKinds.MCP_LOCAL ? (
          <UpstreamSettingsForm
            key={[formNumber, upstream.baseUrl, upstream.transport, upstream.authType].join("|")}
            upstream={upstream}
            isSaving={isSaving}
            onSave={save}
          />
        ) : (
          <UpstreamReadOnlySettings upstream={upstream} canManage={canManage} />
        )}
      </div>
      <div className="flex w-[360px] shrink-0 flex-col gap-24">
        <UpstreamStatusCard
          upstream={upstream}
          canManage={canManage}
          isEnabling={isEnabling}
          onDisable={onDisable}
          onEnable={enable}
        />
        <UpstreamAgentsCard agents={upstream.grantedAgents} buildAgentPath={buildAgentPath} />
      </div>
    </div>
  );
}
