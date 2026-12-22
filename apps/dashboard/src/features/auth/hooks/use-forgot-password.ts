import { useMutation } from "@tanstack/react-query";
import type { ForgotPasswordFormValues } from "../validators/forgot-password.schema.ts";
import { useAuthService } from "./use-auth-service.ts";

export function useForgotPassword() {
  const authService = useAuthService();

  return useMutation({
    gcTime: 0,
    mutationFn: (values: ForgotPasswordFormValues) => authService.forgotPassword(values),
  });
}
