import { Button } from "../../../shared/ui/button.tsx";
import { buildGoogleStartUrl } from "../services/auth.service.ts";
import { useSessionRuntime } from "../session/session-context.tsx";

export interface GoogleButtonProps {
  readonly returnTo: string;
  readonly disabled?: boolean;
}

export function GoogleButton({ returnTo, disabled = false }: GoogleButtonProps) {
  const { apiBaseUrl } = useSessionRuntime();

  return (
    <Button
      type="button"
      variant="secondary"
      className="w-full"
      disabled={disabled}
      onClick={() => {
        window.location.assign(buildGoogleStartUrl(apiBaseUrl, returnTo));
      }}
    >
      Continue with Google
    </Button>
  );
}
