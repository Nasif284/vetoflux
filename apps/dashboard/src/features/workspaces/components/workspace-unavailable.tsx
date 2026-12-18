import { Button } from "../../../shared/ui/button.tsx";
import { IconLock } from "../../../shared/ui/icons/lock.tsx";
import { Logo } from "../../../shared/ui/logo.tsx";

export interface WorkspaceUnavailableProps {
  readonly onGoHome: () => void;
}

export function WorkspaceUnavailable({ onGoHome }: WorkspaceUnavailableProps) {
  return (
    <div className="flex min-h-screen flex-col justify-between bg-bg-page px-48 py-40">
      <header className="flex w-full items-center">
        <Logo variant="horizontal" size="md" />
      </header>
      <main className="flex flex-1 items-center justify-center py-32">
        <div className="flex w-full max-w-[420px] flex-col items-center gap-16 rounded-md border border-dashed border-border-default bg-bg-surface p-32 text-center">
          <div className="flex h-[36px] w-[36px] items-center justify-center rounded-sm bg-bg-subtle text-text-secondary">
            <IconLock size={16} />
          </div>
          <div className="flex flex-col gap-6">
            <h1 className="text-heading-2 text-text-primary">Workspace not available</h1>
            <p className="text-body text-text-secondary">
              It doesn&apos;t exist, or you don&apos;t have access to it.
            </p>
          </div>
          <Button variant="primary" onClick={onGoHome}>
            Go to Vetoflux
          </Button>
        </div>
      </main>
      <footer className="flex w-full items-center">
        <p className="text-small text-text-tertiary">© 2026 Vetoflux</p>
      </footer>
    </div>
  );
}
