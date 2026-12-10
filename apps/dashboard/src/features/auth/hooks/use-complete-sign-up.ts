import { useMutation } from "@tanstack/react-query";
import { completeSignUp } from "../api.ts";
import type { CompleteSignUpFormValues } from "../schemas/complete-sign-up.schema.ts";
import { useSessionRuntime } from "../session/session-context.tsx";

export function useCompleteSignUp(token: string) {
  const runtime = useSessionRuntime();

  return useMutation({
    mutationFn: (values: CompleteSignUpFormValues) =>
      completeSignUp(runtime.httpClient, token, values),
    onSuccess: (session) => {
      runtime.store.setAuthenticated(session);
    },
  });
}
