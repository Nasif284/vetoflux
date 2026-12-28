import { useState } from "react";
import { Button } from "../../../shared/ui/button.tsx";
import { Spinner } from "../../../shared/ui/spinner.tsx";
import {
  type AgentDetail,
  type AgentKeySummary,
  type CreatedAgentKey,
  CreateKeyDialog,
  KeyCreatedDialog,
} from "../../agents/index.ts";
import { isActiveKey } from "../lib/setup-progress.ts";
import { ActiveKeysTable } from "./active-keys-table.tsx";

export interface AgentKeySectionProps {
  readonly workspaceId: string;
  readonly agent: AgentDetail;
  /** Undefined while they load. */
  readonly keys: readonly AgentKeySummary[] | undefined;
  readonly onManageKeys: (agentId: string) => void;
}

const BEFORE_TEXT =
  "The key is shown once, right after you create it. Have your secrets manager ready.";
const AFTER_TEXT = "This is only the start of the key. The full key was shown once.";

export function AgentKeySection({ workspaceId, agent, keys, onManageKeys }: AgentKeySectionProps) {
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  // Security: the full key lives only in this state, until the person says that it is saved.
  const [createdKey, setCreatedKey] = useState<CreatedAgentKey | null>(null);
  const activeKeys = keys?.filter(isActiveKey);

  function renderKeys() {
    if (activeKeys === undefined) {
      return <Spinner size="sm" label="Loading keys" />;
    }
    if (activeKeys.length > 0) {
      return (
        <ActiveKeysTable
          keys={activeKeys}
          onManage={() => {
            onManageKeys(agent.id);
          }}
        />
      );
    }
    return (
      <Button
        variant="secondary"
        className="self-start"
        onClick={() => {
          setIsCreateOpen(true);
        }}
      >
        Create key
      </Button>
    );
  }

  return (
    <div className="flex w-full flex-col gap-12">
      <div className="flex w-full flex-col gap-4">
        <h3 className="text-heading-3 text-text-primary">API key</h3>
        <p className="text-small text-text-secondary">
          {activeKeys !== undefined && activeKeys.length > 0 ? AFTER_TEXT : BEFORE_TEXT}
        </p>
      </div>
      {renderKeys()}
      {isCreateOpen ? (
        <CreateKeyDialog
          workspaceId={workspaceId}
          agentId={agent.id}
          agentName={agent.name}
          onClose={() => {
            setIsCreateOpen(false);
          }}
          onCreated={(key) => {
            setIsCreateOpen(false);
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
    </div>
  );
}
