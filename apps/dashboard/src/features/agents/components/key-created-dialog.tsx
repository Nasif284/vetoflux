import { formatDate } from "../../../shared/lib/format-date.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { Dialog } from "../../../shared/ui/dialog.tsx";
import { IconAlert } from "../../../shared/ui/icons/alert.tsx";
import { SecretRevealField } from "../../../shared/ui/secret-reveal-field.tsx";
import { useWarnBeforeLeaving } from "../hooks/use-warn-before-leaving.ts";
import type { ICreatedAgentKey } from "../interfaces/agents.interfaces.ts";

export interface IKeyCreatedDialogProps {
  readonly agentName: string;
  readonly createdKey: ICreatedAgentKey;
  readonly onDone: () => void;
}

export function KeyCreatedDialog({ agentName, createdKey, onDone }: IKeyCreatedDialogProps) {
  useWarnBeforeLeaving();
  const expiry =
    createdKey.expiresAt === null ? "never expires" : `expires ${formatDate(createdKey.expiresAt)}`;

  return (
    <Dialog
      open
      onClose={onDone}
      dismissible={false}
      title={`Key created for ${agentName}`}
      description={`${createdKey.mode} · ${expiry}`}
      headerDivider
      centered
      className="max-w-[560px]"
      footer={<Button onClick={onDone}>I’ve saved the key</Button>}
    >
      <SecretRevealField
        label="New API key"
        value={createdKey.secret}
        copyLabel="Copy key"
        copyFailedMessage="Select the key and copy it by hand."
      />
      <div className="flex w-full items-start gap-8 rounded-md bg-status-held-bg p-12">
        <span className="shrink-0 text-status-held">
          <IconAlert size={16} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <p className="text-small-medium text-status-held">You won’t see this key again</p>
          <p className="text-small text-text-secondary">
            Copy it into your secrets manager now. Vetoflux keeps only a hash, so it cannot show it
            to you later.
          </p>
        </div>
      </div>
      <p className="text-small text-text-tertiary">
        Rotating? Switch your app to the new key, then revoke the old one from this tab.
      </p>
    </Dialog>
  );
}
