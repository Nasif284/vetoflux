import { useState } from "react";
import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { hasFieldErrors } from "../../../shared/errors/field-errors.ts";
import { useIsMounted } from "../../../shared/hooks/use-is-mounted.ts";
import { UpstreamKinds } from "../constants/upstream-kinds.ts";
import { UpstreamStatuses } from "../constants/upstream-statuses.ts";
import type { useUpdateUpstream } from "../hooks/use-update-upstream.ts";
import type { IUpstreamChanges, IUpstreamDetail } from "../interfaces/upstreams.interfaces.ts";
import {
  isVersionConflict,
  mapSaveSettingsError,
  mapUpstreamWriteError,
  settingsNotSavedCopy,
} from "../messages/upstreams.messages.ts";
import { UpstreamAgentsCard } from "./upstream-agents-card.tsx";
import { UpstreamReadOnlySettings } from "./upstream-read-only-settings.tsx";
import { type SettingsFieldErrors, UpstreamSettingsForm } from "./upstream-settings-form.tsx";
import { UpstreamStatusCard } from "./upstream-status-card.tsx";

export interface IUpstreamSettingsTabProps {
  /** From the page: a tab switch unmounts this tab, and a failed write must still be shown. */
  readonly settingsUpdate: ReturnType<typeof useUpdateUpstream>;
  readonly statusUpdate: ReturnType<typeof useUpdateUpstream>;
  readonly upstream: IUpstreamDetail;
  readonly canManage: boolean;
  readonly buildAgentPath: (agentId: string) => string;
  readonly onDisable: () => void;
  readonly onNotice: (notice: IDisplayError | null) => void;
}

export function UpstreamSettingsTab({
  settingsUpdate,
  statusUpdate,
  upstream,
  canManage,
  buildAgentPath,
  onDisable,
  onNotice,
}: IUpstreamSettingsTabProps) {
  // A new form after every save and conflict, so no typed credential outlives its request.
  const [formNumber, setFormNumber] = useState(0);
  const isMounted = useIsMounted();

  function renewForm(): void {
    setFormNumber((number) => number + 1);
  }

  function save(
    changes: IUpstreamChanges,
    showFieldErrors: (fieldErrors: SettingsFieldErrors | undefined) => void,
  ): void {
    onNotice(null);
    if (Object.keys(changes).length === 0) {
      return;
    }
    settingsUpdate.run(
      { version: upstream.version, ...changes },
      {
        onDone: renewForm,
        onFailed: (error) => {
          const mapped = mapSaveSettingsError(error, upstream.authType);
          if (isMounted.current || !hasFieldErrors(mapped.fieldErrors)) {
            onNotice(mapped.banner ?? null);
            showFieldErrors(mapped.fieldErrors);
          } else {
            onNotice(settingsNotSavedCopy(mapped.fieldErrors));
          }
          if (isVersionConflict(error)) {
            renewForm();
          }
        },
      },
    );
  }

  function enable(): void {
    onNotice(null);
    statusUpdate.run(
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
            isSaving={settingsUpdate.isPending}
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
          isEnabling={statusUpdate.isPending}
          onDisable={onDisable}
          onEnable={enable}
        />
        <UpstreamAgentsCard agents={upstream.grantedAgents} buildAgentPath={buildAgentPath} />
      </div>
    </div>
  );
}
