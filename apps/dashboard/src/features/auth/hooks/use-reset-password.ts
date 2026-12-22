import { useMutation } from "@tanstack/react-query";
import { useSessionRuntime } from "../session/session-context.tsx";
import type { ResetPasswordFormValues } from "../validators/reset-password.schema.ts";
import { useAuthService } from "./use-auth-service.ts";

// The token is read through a getter so it stays in the page's ref and never becomes
// mutation variables (which the mutation cache keeps).
export function useResetPassword(getToken: () => string | null) {
  const authService = useAuthService();
  const runtime = useSessionRuntime();

  const mutation = useMutation({
    gcTime: 0,
    mutationFn: (values: ResetPasswordFormValues) => {
      const token = getToken();
      if (token === null) {
        return Promise.reject(new Error("The reset token is no longer available."));
      }
      return authService.resetPassword(token, values);
    },
    onSuccess: () => {
      // Security: the backend revoked every session of this user, so this tab drops its
      // access token and cached data now instead of failing on its next request.
      runtime.endSession("signed-out");
    },
    onSettled: () => {
      // Drop the typed password from the mutation cache once React has rendered the result.
      queueMicrotask(() => {
        queueMicrotask(() => {
          mutation.reset();
        });
      });
    },
  });

  return mutation;
}
