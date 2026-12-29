import { zodResolver } from "@hookform/resolvers/zod";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { applyFieldErrors } from "../../../shared/errors/field-errors.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { TextField } from "../../../shared/ui/text-field.tsx";
import { useForgotPassword } from "../hooks/use-forgot-password.ts";
import { mapForgotPasswordError, type IDisplayError } from "../messages/auth.messages.ts";
import {
  forgotPasswordSchema,
  type ForgotPasswordFormValues,
} from "../validators/forgot-password.schema.ts";

export interface IForgotPasswordFormProps {
  readonly onSent: (email: string) => void;
}

export function ForgotPasswordForm({ onSent }: IForgotPasswordFormProps) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<ForgotPasswordFormValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: "" },
  });

  const [bannerError, setBannerError] = useState<IDisplayError | null>(null);
  const forgotMutation = useForgotPassword();
  const inFlight = useRef(false);
  const emailField = register("email");

  function submitValues(values: ForgotPasswordFormValues): void {
    // The disabled button stops clicks after React re-renders; this flag, set synchronously,
    // also stops a second submit that arrives before that render.
    if (inFlight.current) {
      return;
    }
    inFlight.current = true;
    setBannerError(null);
    forgotMutation.mutate(values, {
      onSuccess: (email) => {
        onSent(email);
      },
      onSettled: () => {
        inFlight.current = false;
        forgotMutation.reset();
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
