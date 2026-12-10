import { AlertTriangle } from "lucide-react";
import type { ReactNode } from "react";
import { CopyButton } from "./copy-button.tsx";
import { Logo } from "./logo.tsx";

export interface SystemPageProps {
  readonly code: string;
  readonly title: string;
  readonly description: string;
  readonly requestId?: string;
  readonly actions?: ReactNode;
}

export function SystemPage({ code, title, description, requestId, actions }: SystemPageProps) {
  return (
    <div className="flex min-h-screen flex-col justify-between bg-bg-page px-6 py-8 sm:px-12 sm:py-10">
      <header className="flex w-full items-center">
        <Logo variant="horizontal" size="md" />
      </header>

      <main className="flex flex-1 items-center justify-center py-8">
        <div className="flex w-full max-w-[380px] flex-col gap-5">
          <div
            aria-label={code}
            className="flex size-12 items-center justify-center rounded-lg bg-status-held-bg text-status-held"
          >
            <AlertTriangle size={22} strokeWidth={1.5} aria-hidden="true" />
          </div>

          <div className="flex flex-col gap-2">
            <h1 className="text-2xl leading-8 font-semibold tracking-tight text-text-primary">
              {title}
            </h1>
            <p className="text-sm leading-5 text-text-secondary">{description}</p>
          </div>

          {requestId !== undefined ? (
            <div className="flex items-center justify-between gap-2 rounded-md bg-bg-subtle px-3 py-2">
              <div className="flex min-w-0 items-center gap-2">
                <span className="shrink-0 text-xs leading-4 text-text-tertiary">Request ID</span>
                <span className="truncate font-mono text-xs leading-4 text-text-primary">
                  {requestId}
                </span>
              </div>
              <CopyButton value={requestId} label="Copy request ID" />
            </div>
          ) : null}

          {actions !== undefined ? <div className="flex flex-col gap-2">{actions}</div> : null}
        </div>
      </main>

      <footer className="flex w-full items-center">
        <p className="text-xs leading-4 text-text-tertiary">© 2026 Vetoflux</p>
      </footer>
    </div>
  );
}
