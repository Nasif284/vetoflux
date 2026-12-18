import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Banner } from "../../../shared/ui/banner.tsx";
import { applyFieldErrors } from "../../../shared/errors/field-errors.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { PasswordField } from "../../../shared/ui/password-field.tsx";
import { TextField } from "../../../shared/ui/text-field.tsx";
import { useSignIn } from "../hooks/use-sign-in.ts";
import { mapSignInError, type DisplayError } from "../messages/auth.messages.ts";
import { signInSchema, type SignInFormValues } from "../validators/sign-in.schema.ts";

export interface SignInFormProps {
  readonly onSignedIn: () => void;
  readonly lockedEmail?: string;
  readonly submitLabel?: string;
  readonly isSubmitting?: boolean;
}

export function SignInForm({
  onSignedIn,
  lockedEmail,
  submitLabel = "Sign in",
  isSubmitting = false,
}: SignInFormProps) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<SignInFormValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: lockedEmail ?? "", password: "" },
  });

  const [formError, setFormError] = useState<DisplayError | null>(null);

  const signInMutation = useSignIn();
  const isBusy = signInMutation.isPending || isSubmitting;
  const emailField = register("email");
  const passwordField = register("password");

  return (
    <form
      noValidate
      onSubmit={(event) => {
        void handleSubmit((values) => {
          setFormError(null);
          const payload =
            lockedEmail !== undefined ? { ...values, email: lockedEmail } : values;
          signInMutation.mutate(payload, {
            onSuccess: () => {
              onSignedIn();
            },
            onError: (error) => {
              const mapped = mapSignInError(error);
              applyFieldErrors(
                mapped.fieldErrors,
                ["email", "password"],
                (field, message, shouldFocus) => {
                  setError(field, { message }, { shouldFocus });
                },
              );
              if (mapped.bannerError !== undefined) {
                setFormError(mapped.bannerError);
              }
            },
          });
        })(event);
      }}
      className="flex flex-col gap-16"
    >
      {formError !== null ? (
        <Banner
          tone={formError.tone}
          title={formError.title}
          message={formError.message}
          role="alert"
        />
      ) : null}

      <TextField
        id="sign-in-email"
        name={emailField.name}
        inputRef={emailField.ref}
        onChange={(event) => {
          void emailField.onChange(event);
        }}
        onBlur={(event) => {
          void emailField.onBlur(event);
        }}
        label={lockedEmail !== undefined ? "Email · from the invite" : "Work email"}
        type="email"
        autoComplete="email"
        placeholder="name@company.com"
        error={errors.email?.message}
        disabled={lockedEmail !== undefined || isBusy}
      />

      <PasswordField
        id="sign-in-password"
        name={passwordField.name}
        inputRef={passwordField.ref}
        onChange={(event) => {
          void passwordField.onChange(event);
        }}
        onBlur={(event) => {
          void passwordField.onBlur(event);
        }}
        label="Password"
        autoComplete="current-password"
        error={errors.password?.message}
        disabled={isBusy}
      />

      <Button type="submit" variant="primary" className="w-full" loading={isBusy}>
        {submitLabel}
      </Button>
    </form>
  );
}
