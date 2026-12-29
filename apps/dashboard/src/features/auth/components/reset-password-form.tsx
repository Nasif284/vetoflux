import { zodResolver } from "@hookform/resolvers/zod";
import { useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { applyFieldErrors } from "../../../shared/errors/field-errors.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { PasswordField } from "../../../shared/ui/password-field.tsx";
import { useResetPassword } from "../hooks/use-reset-password.ts";
import { mapResetPasswordError, type IDisplayError } from "../messages/auth.messages.ts";
import {
  resetPasswordSchema,
  type ResetPasswordFormValues,
} from "../validators/reset-password.schema.ts";

export interface IResetPasswordFormProps {
  readonly getToken: () => string | null;
  readonly onDone: () => void;
  readonly onTokenInvalid: () => void;
}

export function ResetPasswordForm({ getToken, onDone, onTokenInvalid }: IResetPasswordFormProps) {
  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors },
  } = useForm<ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: "", confirmPassword: "" },
  });

  const [bannerError, setBannerError] = useState<IDisplayError | null>(null);
  const resetMutation = useResetPassword(getToken);
  const inFlight = useRef(false);
  const passwordField = register("password");
  const confirmField = register("confirmPassword");
  const [password, confirmPassword] = useWatch({ control, name: ["password", "confirmPassword"] });
  const passwordsMatch = confirmPassword.length > 0 && confirmPassword === password;

  function submitValues(values: ResetPasswordFormValues): void {
    // The disabled button stops clicks after React re-renders; this flag, set synchronously,
    // also stops a second submit that arrives before that render.
    if (inFlight.current) {
      return;
    }
    inFlight.current = true;
    setBannerError(null);
    resetMutation.mutate(values, {
      onSuccess: () => {
        onDone();
      },
      onSettled: () => {
        inFlight.current = false;
        resetMutation.reset();
      },
      onError: (error) => {
        const mapped = mapResetPasswordError(error);
        if (mapped.kind === "token-invalid") {
          onTokenInvalid();
          return;
        }
        applyFieldErrors(mapped.fieldErrors, ["password"], (field, message, shouldFocus) => {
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

      <PasswordField
        id="reset-password-new"
        name={passwordField.name}
        inputRef={passwordField.ref}
        onChange={(event) => {
          void passwordField.onChange(event);
        }}
        onBlur={(event) => {
          void passwordField.onBlur(event);
        }}
        label="New password"
        autoComplete="new-password"
        help="At least 12 characters"
        error={errors.password?.message}
      />

      <PasswordField
        id="reset-password-confirm"
        name={confirmField.name}
        inputRef={confirmField.ref}
        onChange={(event) => {
          void confirmField.onChange(event);
        }}
        onBlur={(event) => {
          void confirmField.onBlur(event);
        }}
        label="Confirm new password"
        autoComplete="new-password"
        // Spread because exactOptionalPropertyTypes forbids passing help={undefined}.
        {...(passwordsMatch ? { help: "Passwords match" } : {})}
        error={errors.confirmPassword?.message}
      />

      <Button
        type="submit"
        variant="primary"
        className="w-full"
        loading={resetMutation.isPending}
        disabled={resetMutation.isPending}
      >
        Set new password
      </Button>
    </form>
  );
}
