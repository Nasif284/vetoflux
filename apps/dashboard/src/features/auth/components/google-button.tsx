import { Button } from "../../../shared/ui/button.tsx";
import { useGoogleSignIn } from "../hooks/use-google-sign-in.ts";

export interface GoogleButtonProps {
  readonly returnTo: string;
  readonly disabled?: boolean;
}

export function GoogleButton({ returnTo, disabled = false }: GoogleButtonProps) {
  const signInWithGoogle = useGoogleSignIn();

  return (
    <Button
      type="button"
      variant="secondary"
      className="w-full"
      disabled={disabled}
      onClick={() => {
        signInWithGoogle(returnTo);
      }}
    >
      Continue with Google
    </Button>
  );
}
