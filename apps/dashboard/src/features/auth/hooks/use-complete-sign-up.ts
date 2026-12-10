import { useMutation } from "@tanstack/react-query";
import { useSessionRuntime } from "../session/session-context.tsx";
import type { CompleteSignUpFormValues } from "../validators/complete-sign-up.schema.ts";
import { useAuthService } from "./use-auth-service.ts";

export function useCompleteSignUp(token: string, onError?: (error: unknown) => void) {
  const authService = useAuthService();
  const runtime = useSessionRuntime();

  const mutation = useMutation({
    gcTime: 0,
    mutationFn: (values: CompleteSignUpFormValues) => authService.completeSignUp(token, values),
    onSuccess: (session) => {
      runtime.store.setAuthenticated(session);
    },
    onError: (error) => {
      onError?.(error);
    },
    onSettled: () => {
      queueMicrotask(() => {
        mutation.reset();
      });
    },
  });

  return mutation;
}
