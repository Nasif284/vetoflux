import type { DisplayError } from "../../../shared/errors/error-copy.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";

export interface ErrorBannerProps {
  readonly error: DisplayError | null | undefined;
  readonly onRetry?: () => void;
  readonly retryLabel?: string;
}

export function ErrorBanner({ error, onRetry, retryLabel = "Retry" }: ErrorBannerProps) {
  if (error === null || error === undefined) {
    return null;
  }
  return (
    <Banner
      tone={error.tone}
      title={error.title}
      message={error.message}
      action={
        onRetry !== undefined ? (
          <Button variant="ghost" size="sm" className="-mt-6 -mr-8" onClick={onRetry}>
            {retryLabel}
          </Button>
        ) : undefined
      }
    />
  );
}
