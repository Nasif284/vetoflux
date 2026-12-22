import { useMutation } from "@tanstack/react-query";
import type { ForgotPasswordFormValues } from "../validators/forgot-password.schema.ts";
import { useAuthService } from "./use-auth-service.ts";

export function useForgotPassword() {
  const authService = useAuthService();

  // The caller resets the mutation in its own onSettled, which drops the typed email from the
  // mutation cache after the result has been handled.
  return useMutation({
    gcTime: 0,
    mutationFn: (values: ForgotPasswordFormValues) => authService.forgotPassword(values),
  });
}
