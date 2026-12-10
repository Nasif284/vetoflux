import { useMutation } from "@tanstack/react-query";
import { signInWithPassword } from "../api.ts";
import type { SignInFormValues } from "../schemas/sign-in.schema.ts";
import { useSessionRuntime } from "../session/session-context.tsx";

export function useSignIn(onSuccess: () => void) {
  const runtime = useSessionRuntime();

  return useMutation({
    mutationFn: (values: SignInFormValues) => signInWithPassword(runtime.httpClient, values),
    onSuccess: (session) => {
      runtime.store.setAuthenticated(session);
      onSuccess();
    },
  });
}
