import { useMutation } from "@tanstack/react-query";
import { startSignUp } from "../api.ts";
import type { SignUpFormValues } from "../schemas/sign-up.schema.ts";
import { useSessionRuntime } from "../session/session-context.tsx";

export function useSignUp(onSent: (email: string) => void) {
  const runtime = useSessionRuntime();

  return useMutation({
    mutationFn: (values: SignUpFormValues) => startSignUp(runtime.httpClient, values),
    onSuccess: (email) => {
      onSent(email);
    },
  });
}
