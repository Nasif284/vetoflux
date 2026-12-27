import type { DisplayError } from "../../../shared/errors/error-copy.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { Card } from "../../../shared/ui/card.tsx";
import { ErrorBanner } from "./error-banner.tsx";

export interface UpstreamAddedPanelProps {
  readonly name: string;
  readonly syncError: DisplayError;
  readonly onOpen: () => void;
}

export function UpstreamAddedPanel({ name, syncError, onOpen }: UpstreamAddedPanelProps) {
  return (
    <Card title={`${name} is added, but its tools did not sync`}>
      <ErrorBanner error={syncError} />
      <div className="flex w-full justify-end">
        <Button onClick={onOpen}>Open upstream</Button>
      </div>
    </Card>
  );
}
