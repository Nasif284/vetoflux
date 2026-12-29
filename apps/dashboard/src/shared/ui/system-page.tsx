import type { ReactNode } from "react";
import { CopyField } from "./copy-field.tsx";
import { IconAlert } from "./icons/alert.tsx";
import { Logo } from "./logo.tsx";

export interface ISystemPageProps {
  readonly code: string;
  readonly title: string;
  readonly description: string;
  readonly requestId?: string;
  readonly actions?: ReactNode;
}

export function SystemPage({ code, title, description, requestId, actions }: ISystemPageProps) {
  return (
    <div className="flex min-h-screen flex-col justify-between bg-bg-page px-48 py-40">
      <header className="flex w-full items-center">
        <Logo variant="horizontal" size="md" />
      </header>

      <main className="flex flex-1 items-center justify-center py-32">
        <div className="flex w-full max-w-[380px] flex-col gap-20">
          <div className="flex w-[48px] h-[48px] items-center justify-center rounded-lg bg-status-held-bg text-status-held">
            <IconAlert size={22} />
            <span className="sr-only">{code}</span>
          </div>

          <div className="flex flex-col gap-8">
            <h1 className="text-heading-1 text-text-primary">{title}</h1>
            <p className="text-body text-text-secondary">{description}</p>
          </div>

          {requestId !== undefined ? (
            <CopyField label="Request ID" value={requestId} copyLabel="Copy request ID" />
          ) : null}

          {actions !== undefined ? <div className="flex flex-col gap-8">{actions}</div> : null}
        </div>
      </main>

      <footer className="flex w-full items-center">
        <p className="text-small text-text-tertiary">© 2026 Vetoflux</p>
      </footer>
    </div>
  );
}
