import { useState } from "react";
import { Button } from "../../../shared/ui/button.tsx";
import { Spinner } from "../../../shared/ui/spinner.tsx";
import {
  type IAgentDetail,
  type IAgentKeySummary,
  type ICreatedAgentKey,
  CreateKeyDialog,
  KeyCreatedDialog,
} from "../../agents/index.ts";
import { isActiveKey } from "../lib/setup-progress.ts";
import { ActiveKeysTable } from "./active-keys-table.tsx";

export interface IAgentKeySectionProps {
  readonly workspaceId: string;
  readonly agent: IAgentDetail;
  /** Undefined while they load. */
  readonly keys: readonly IAgentKeySummary[] | undefined;
  readonly onManageKeys: (agentId: string) => void;
}

const BEFORE_TEXT =
  "The key is shown once, right after you create it. Have your secrets manager ready.";
const ONE_KEY_TEXT =
  "This is only the start of the key. The full key was shown once. If nobody saved it, create another key, then revoke this one.";
const ALL_KEYS_TEXT =
  "These are only the starts of the keys. Each full key was shown once; revoke the one that nobody saved.";

/** The API allows an agent this many active keys at a time. */
const MAX_ACTIVE_KEYS = 2;

function describeKeys(activeCount: number): string {
  if (activeCount === 0) {
    return BEFORE_TEXT;
  }
  return activeCount < MAX_ACTIVE_KEYS ? ONE_KEY_TEXT : ALL_KEYS_TEXT;
}

export function AgentKeySection({ workspaceId, agent, keys, onManageKeys }: IAgentKeySectionProps) {
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  // Security: the full key lives only in this state, until the person says that it is saved.
  const [createdKey, setCreatedKey] = useState<ICreatedAgentKey | null>(null);
  const activeKeys = keys?.filter(isActiveKey);

  function renderKeys() {
    if (activeKeys === undefined) {
      return <Spinner size="sm" label="Loading keys" />;
    }
    return (
      <>
        {activeKeys.length > 0 ? (
          <ActiveKeysTable
            keys={activeKeys}
            onManage={() => {
              onManageKeys(agent.id);
            }}
          />
        ) : null}
        {activeKeys.length < MAX_ACTIVE_KEYS ? (
          <Button
            variant="secondary"
            className="self-start"
            onClick={() => {
              setIsCreateOpen(true);
            }}
          >
            {activeKeys.length === 0 ? "Create key" : "Create another key"}
          </Button>
        ) : null}
      </>
    );
  }

  return (
    <div className="flex w-full flex-col gap-12">
      <div className="flex w-full flex-col gap-4">
        <h3 className="text-heading-3 text-text-primary">API key</h3>
        <p className="text-small text-text-secondary">{describeKeys(activeKeys?.length ?? 0)}</p>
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
