import { useMutation } from "@tanstack/react-query";
import { useSessionRuntime } from "../session/session-context.tsx";
import type { SignInFormValues } from "../validators/sign-in.schema.ts";
import { useAuthService } from "./use-auth-service.ts";

export function useSignIn() {
  const authService = useAuthService();
  const runtime = useSessionRuntime();

  const mutation = useMutation({
    gcTime: 0,
    mutationFn: (values: SignInFormValues) => authService.signIn(values),
    onSuccess: (session) => {
      runtime.store.getState().setAuthenticated(session);
    },
    onSettled: () => {
      queueMicrotask(() => {
        queueMicrotask(() => {
          mutation.reset();
        });
      });
    },
  });

  return mutation;
}
