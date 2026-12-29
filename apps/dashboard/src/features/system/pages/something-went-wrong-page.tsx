import { Button } from "../../../shared/ui/button.tsx";
import { SystemPage } from "../../../shared/ui/system-page.tsx";

export interface ISomethingWentWrongPageProps {
  readonly requestId?: string;
  readonly message?: string;
  readonly onRetry?: () => void;
}

export function SomethingWentWrongPage({
  requestId,
  message = "Try again. If it keeps happening, quote this request ID.",
  onRetry,
}: ISomethingWentWrongPageProps) {
  return (
    <SystemPage
      code="500 · Error"
      title="Something went wrong"
      description={message}
      requestId={requestId}
      actions={
        onRetry !== undefined ? (
          <Button variant="primary" className="w-full" onClick={onRetry}>
            Try again
          </Button>
        ) : undefined
      }
    />
  );
}
