import type { ReactNode } from "react";
import { CopyButton } from "./copy-button.tsx";
import { Logo } from "./logo.tsx";
import { Panel } from "./panel.tsx";

export interface SystemPageProps {
  readonly code: string;
  readonly title: string;
  readonly description: string;
  readonly requestId?: string;
  readonly actions?: ReactNode;
}

export function SystemPage({ code, title, description, requestId, actions }: SystemPageProps) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-bg-subtle px-4 py-10">
      <div className="flex w-full max-w-[440px] flex-col items-center gap-6">
        <Logo variant="horizontal" size="md" />
        <Panel className="w-full">
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <p className="font-mono text-[11px] leading-4 font-medium tracking-wider text-text-secondary uppercase">
                {code}
              </p>
              <h1 className="text-2xl leading-8 font-semibold tracking-tight text-text-primary">
                {title}
              </h1>
              <p className="text-sm leading-5 text-text-secondary">{description}</p>
            </div>
            {requestId !== undefined ? (
              <div className="flex items-center justify-between gap-2 rounded-md border border-border-default bg-bg-muted px-3 py-2">
                <div className="min-w-0">
                  <span className="block font-mono text-[11px] leading-4 text-text-secondary uppercase">
                    Request ID
                  </span>
                  <span className="block truncate font-mono text-xs leading-4 text-text-primary">
                    {requestId}
                  </span>
                </div>
                <CopyButton value={requestId} label="Copy request ID" />
              </div>
            ) : null}
            {actions !== undefined ? (
              <div className="flex flex-wrap gap-2 pt-1">{actions}</div>
            ) : null}
          </div>
        </Panel>
      </div>
    </main>
  );
}
