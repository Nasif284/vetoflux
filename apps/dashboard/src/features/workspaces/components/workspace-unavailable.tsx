import { Button } from "../../../shared/ui/button.tsx";
import { IconLock } from "../../../shared/ui/icons/lock.tsx";

export interface IWorkspaceUnavailableProps {
  readonly onGoHome: () => void;
}

export function WorkspaceUnavailable({ onGoHome }: IWorkspaceUnavailableProps) {
  return (
    <div className="flex w-full justify-center">
      <div className="flex w-full max-w-[560px] flex-col items-center gap-12 rounded-lg border border-dashed border-border-strong px-40 py-48 text-center">
        <div className="flex h-[40px] w-[40px] items-center justify-center rounded-lg bg-bg-muted text-text-secondary">
          <IconLock size={20} />
        </div>
        <h1 className="text-heading-3 text-text-primary">Workspace not available</h1>
        <p className="max-w-[440px] text-body text-text-secondary">
          It doesn&apos;t exist, or you don&apos;t have access to it.
        </p>
        <Button variant="primary" onClick={onGoHome}>
          Go to Vetoflux
        </Button>
      </div>
    </div>
  );
}
