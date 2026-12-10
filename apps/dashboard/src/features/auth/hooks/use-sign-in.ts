import { useMutation } from "@tanstack/react-query";
import { useSessionRuntime } from "../session/session-context.tsx";
import type { SignInFormValues } from "../validators/sign-in.schema.ts";
import { useAuthService } from "./use-auth-service.ts";

export function useSignIn(onSuccess: () => void) {
  const authService = useAuthService();
  const runtime = useSessionRuntime();

  return useMutation({
    mutationFn: (values: SignInFormValues) => authService.signIn(values),
    onSuccess: (session) => {
      runtime.store.setAuthenticated(session);
      onSuccess();
    },
  });
}
