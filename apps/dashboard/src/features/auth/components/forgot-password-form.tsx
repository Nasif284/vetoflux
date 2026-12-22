import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { applyFieldErrors } from "../../../shared/errors/field-errors.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { TextField } from "../../../shared/ui/text-field.tsx";
import { useForgotPassword } from "../hooks/use-forgot-password.ts";
import { mapForgotPasswordError, type DisplayError } from "../messages/auth.messages.ts";
import {
  forgotPasswordSchema,
  type ForgotPasswordFormValues,
} from "../validators/forgot-password.schema.ts";

export interface ForgotPasswordFormProps {
  readonly onSent: (email: string) => void;
}

export function ForgotPasswordForm({ onSent }: ForgotPasswordFormProps) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<ForgotPasswordFormValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: "" },
  });

  const [bannerError, setBannerError] = useState<DisplayError | null>(null);
  const forgotMutation = useForgotPassword();
  const emailField = register("email");

  function submitValues(values: ForgotPasswordFormValues): void {
    // The button is disabled while a request runs, but a fast double click can submit twice
    // before React re-renders; one request per click keeps the per-email limit intact.
    if (forgotMutation.isPending) {
      return;
    }
    setBannerError(null);
    forgotMutation.mutate(values, {
      onSuccess: (email) => {
        onSent(email);
      },
      onError: (error) => {
        const mapped = mapForgotPasswordError(error);
        applyFieldErrors(mapped.fieldErrors, ["email"], (field, message, shouldFocus) => {
          setError(field, { message }, { shouldFocus });
        });
        if (mapped.bannerError !== undefined) {
          setBannerError(mapped.bannerError);
        }
      },
    });
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        void handleSubmit(submitValues)(event);
      }}
      className="flex flex-col gap-20"
    >
      {bannerError !== null ? (
        <Banner
          tone={bannerError.tone}
          title={bannerError.title}
          message={bannerError.message}
          role="alert"
        />
      ) : null}

      <TextField
        id="forgot-password-email"
        name={emailField.name}
        inputRef={emailField.ref}
        onChange={(event) => {
          void emailField.onChange(event);
        }}
        onBlur={(event) => {
          void emailField.onBlur(event);
        }}
        label="Work email"
        type="email"
        autoComplete="email"
        placeholder="name@company.com"
        error={errors.email?.message}
      />

      <Button
        type="submit"
        variant="primary"
        className="w-full"
        loading={forgotMutation.isPending}
        disabled={forgotMutation.isPending}
      >
        Send reset link
      </Button>
    </form>
  );
}
