import { useMutation } from "@tanstack/react-query";
import type { SignUpFormValues } from "../validators/sign-up.schema.ts";
import { useAuthService } from "./use-auth-service.ts";

export function useSignUp(onSent: (email: string) => void) {
  const authService = useAuthService();

  return useMutation({
    mutationFn: (values: SignUpFormValues) => authService.startSignUp(values),
    onSuccess: (email) => {
      onSent(email);
    },
  });
}
