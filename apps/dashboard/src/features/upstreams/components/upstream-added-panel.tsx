import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { Card } from "../../../shared/ui/card.tsx";
import { ErrorBanner } from "./error-banner.tsx";

export interface IUpstreamAddedPanelProps {
  readonly name: string;
  readonly syncError: IDisplayError;
  /** The answer was lost, so the tools may be there. */
  readonly maySync: boolean;
  readonly onOpen: () => void;
}

export function UpstreamAddedPanel({ name, syncError, maySync, onOpen }: IUpstreamAddedPanelProps) {
  return (
    <Card
      title={
        maySync
          ? `${name} is added, but its sync may not be done`
          : `${name} is added, but its tools did not sync`
      }
    >
      <ErrorBanner error={syncError} />
      <div className="flex w-full justify-end">
        <Button onClick={onOpen}>Open upstream</Button>
      </div>
    </Card>
  );
}
