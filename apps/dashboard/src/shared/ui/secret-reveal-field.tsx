import { useState } from "react";
import { Banner } from "./banner.tsx";
import { CopyButton } from "./copy-button.tsx";

export interface ISecretRevealFieldProps {
  readonly label: string;
  readonly value: string;
  readonly copyLabel: string;
  readonly copyFailedMessage: string;
}

export function SecretRevealField({
  label,
  value,
  copyLabel,
  copyFailedMessage,
}: ISecretRevealFieldProps) {
  const [copyFailed, setCopyFailed] = useState(false);

  return (
    <div className="flex w-full flex-col gap-16">
      <div
        role="group"
        aria-label={label}
        className="flex min-h-control w-full items-center gap-8 rounded-md border border-border-strong bg-bg-subtle px-12 py-2"
      >
        {/* Security: always the whole value, as text only; a cut-off key would be lost for good. */}
        <span
          translate="no"
          className="min-w-0 flex-1 font-mono text-mono break-all text-text-primary select-all"
        >
          {value}
        </span>
        <CopyButton
          value={value}
          label={copyLabel}
          onCopyResult={(copied) => {
            setCopyFailed(!copied);
          }}
        />
      </div>
      {copyFailed ? (
        <Banner tone="blocked" title="Copy failed" message={copyFailedMessage} />
      ) : null}
    </div>
  );
}
