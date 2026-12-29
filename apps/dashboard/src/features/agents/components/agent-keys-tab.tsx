import { useState } from "react";
import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { EmptyState } from "../../../shared/ui/empty-state.tsx";
import { IconKey } from "../../../shared/ui/icons/key.tsx";
import { IconPlus } from "../../../shared/ui/icons/plus.tsx";
import { SkeletonRows } from "../../../shared/ui/skeleton-rows.tsx";
import { useAgentKeys } from "../hooks/use-agent-keys.ts";
import type {
  IAgentKeySummary,
  IAgentSummary,
  ICreatedAgentKey,
} from "../interfaces/agents.interfaces.ts";
import { KEY_ALREADY_REVOKED_COPY, mapLoadError } from "../messages/agents.messages.ts";
import { AgentKeyRow } from "./agent-key-row.tsx";
import { AGENT_KEYS_TABLE_COLUMNS, AgentKeysTable } from "./agent-keys-table.tsx";
import { CreateKeyDialog } from "./create-key-dialog.tsx";
import { ErrorBanner } from "./error-banner.tsx";
import { KeyCreatedDialog } from "./key-created-dialog.tsx";
import { Note } from "./note.tsx";
import { PageLinks } from "./page-links.tsx";
import { RevokeKeyDialog } from "./revoke-key-dialog.tsx";

export interface IAgentKeysTabProps {
  readonly workspaceId: string;
  readonly agent: IAgentSummary;
  readonly canEdit: boolean;
  readonly page: number;
  readonly onPageChange: (page: number) => void;
  readonly onNotice: (notice: IDisplayError | null) => void;
}

export function AgentKeysTab({
  workspaceId,
  agent,
  canEdit,
  page,
  onPageChange,
  onNotice,
}: IAgentKeysTabProps) {
  const keysQuery = useAgentKeys(workspaceId, agent.id, page);
  const [createOpen, setCreateOpen] = useState(false);
  // Security: the full key lives only in this state, until the person says that it is saved.
  const [createdKey, setCreatedKey] = useState<ICreatedAgentKey | null>(null);
  const [revoking, setRevoking] = useState<IAgentKeySummary | null>(null);

  function renderKeys() {
    if (keysQuery.isPending) {
      return (
        <div role="status" aria-label="Loading keys">
          <AgentKeysTable>
            <SkeletonRows columns={AGENT_KEYS_TABLE_COLUMNS} />
          </AgentKeysTable>
        </div>
      );
    }
    if (keysQuery.isError) {
      return (
        <ErrorBanner
          error={mapLoadError(keysQuery.error, "Could not load keys")}
          onRetry={() => {
            void keysQuery.refetch();
          }}
        />
      );
    }
    if (keysQuery.data.meta.totalItems === 0) {
      return (
        <EmptyState
          icon={<IconKey size={20} />}
          title="No keys yet"
          message="Create a key so your code can call Vetoflux as this agent."
        />
      );
    }
    return (
      <>
        <AgentKeysTable>
          {keysQuery.data.items.map((agentKey) => (
            <AgentKeyRow
              key={agentKey.id}
              agentKey={agentKey}
              canEdit={canEdit}
              onRevoke={() => {
                onNotice(null);
                setRevoking(agentKey);
              }}
            />
          ))}
        </AgentKeysTable>
        <PageLinks meta={keysQuery.data.meta} onPageChange={onPageChange} />
        <Note text="An agent can have at most two active keys. To rotate: create a second key, switch your app to it, then revoke the first. Revoked keys stay listed; calls with them fail with VF_KEY_INVALID once the change reaches the gateway." />
      </>
    );
  }

  return (
    <div className="flex w-full flex-col gap-24">
      <div className="flex w-full items-center gap-16">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <h2 className="text-heading-3 text-text-primary">API keys</h2>
          <p className="text-small text-text-secondary">
            Your code sends one of these as Authorization: Bearer. The full key is shown once, when
            it is created.
          </p>
        </div>
        {canEdit ? (
          <Button
            icon={<IconPlus size={16} />}
            onClick={() => {
              onNotice(null);
              setCreateOpen(true);
            }}
          >
            Create key
          </Button>
        ) : null}
      </div>
      {renderKeys()}
      {createOpen ? (
        <CreateKeyDialog
          workspaceId={workspaceId}
          agentId={agent.id}
          agentName={agent.name}
          onClose={() => {
            setCreateOpen(false);
          }}
          onCreated={(key) => {
            setCreateOpen(false);
            setCreatedKey(key);
          }}
        />
      ) : null}
      {createdKey !== null ? (
        <KeyCreatedDialog
          agentName={agent.name}
          createdKey={createdKey}
          onDone={() => {
            setCreatedKey(null);
          }}
        />
      ) : null}
      {revoking !== null ? (
        <RevokeKeyDialog
          workspaceId={workspaceId}
          agentId={agent.id}
          agentName={agent.name}
          agentKey={revoking}
          onClose={() => {
            setRevoking(null);
          }}
          onAlreadyRevoked={() => {
            setRevoking(null);
            onNotice(KEY_ALREADY_REVOKED_COPY);
          }}
        />
      ) : null}
    </div>
  );
}
