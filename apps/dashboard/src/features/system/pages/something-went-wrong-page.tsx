import { Button } from "../../../shared/ui/button.tsx";
import { SystemPage } from "../../../shared/ui/system-page.tsx";

export interface SomethingWentWrongPageProps {
  readonly requestId?: string;
  readonly message?: string;
  readonly onRetry?: () => void;
}

export function SomethingWentWrongPage({
  requestId,
  message = "Try again in a moment; if it keeps happening, send us the request ID.",
  onRetry,
}: SomethingWentWrongPageProps) {
  return (
    <SystemPage
      code="500 · Error"
      title="Something went wrong on our side"
      description={message}
      requestId={requestId}
      actions={
        onRetry !== undefined ? (
          <Button variant="primary" onClick={onRetry}>
            Try again
          </Button>
        ) : undefined
      }
    />
  );
}
