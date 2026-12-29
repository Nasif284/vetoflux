import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Banner } from "../../../shared/ui/banner.tsx";
import { applyFieldErrors } from "../../../shared/errors/field-errors.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { PasswordField } from "../../../shared/ui/password-field.tsx";
import { TextField } from "../../../shared/ui/text-field.tsx";
import { useCompleteSignUp } from "../hooks/use-complete-sign-up.ts";
import { mapCompleteSignUpError, type IDisplayError } from "../messages/auth.messages.ts";
import {
  completeSignUpSchema,
  type CompleteSignUpFormValues,
} from "../validators/complete-sign-up.schema.ts";

export interface ICompleteSignUpFormProps {
  readonly token: string;
  readonly onProblem: (kind: "expired" | "conflict") => void;
}

export function CompleteSignUpForm({ token, onProblem }: ICompleteSignUpFormProps) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<CompleteSignUpFormValues>({
    resolver: zodResolver(completeSignUpSchema),
    defaultValues: { displayName: "", password: "", confirmPassword: "" },
  });

  const [bannerError, setBannerError] = useState<IDisplayError | null>(null);

  const mutation = useCompleteSignUp(token);
  const nameField = register("displayName");
  const passwordField = register("password");
  const confirmField = register("confirmPassword");

  function submitValues(values: CompleteSignUpFormValues): void {
    setBannerError(null);
    mutation.mutate(values, {
      onError: (error) => {
        const mapped = mapCompleteSignUpError(error, values.password.length);
        switch (mapped.kind) {
          case "token-invalid":
            onProblem("expired");
            return;
          case "conflict":
            onProblem("conflict");
            return;
          case "error":
            applyFieldErrors(
              mapped.fieldErrors,
              ["displayName", "password"],
              (field, message, shouldFocus) => {
                setError(field, { message }, { shouldFocus });
              },
            );
            if (mapped.bannerError !== undefined) {
              setBannerError(mapped.bannerError);
            }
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
      className="flex flex-col gap-16"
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
        id="complete-sign-up-name"
        name={nameField.name}
        inputRef={nameField.ref}
        onChange={(event) => {
          void nameField.onChange(event);
        }}
        onBlur={(event) => {
          void nameField.onBlur(event);
        }}
        label="Your name"
        type="text"
        autoComplete="name"
        placeholder="Arjun Menon"
        error={errors.displayName?.message}
        disabled={mutation.isPending}
      />

      <PasswordField
        id="complete-sign-up-password"
        name={passwordField.name}
        inputRef={passwordField.ref}
        onChange={(event) => {
          void passwordField.onChange(event);
        }}
        onBlur={(event) => {
          void passwordField.onBlur(event);
        }}
        label="Password"
        autoComplete="new-password"
        help="12 to 128 characters"
        error={errors.password?.message}
        disabled={mutation.isPending}
      />

      <PasswordField
        id="complete-sign-up-confirm"
        name={confirmField.name}
        inputRef={confirmField.ref}
        onChange={(event) => {
          void confirmField.onChange(event);
        }}
        onBlur={(event) => {
          void confirmField.onBlur(event);
        }}
        label="Confirm password"
        autoComplete="new-password"
        error={errors.confirmPassword?.message}
        disabled={mutation.isPending}
      />

      <Button type="submit" variant="primary" className="w-full" loading={mutation.isPending}>
        Create account
      </Button>
    </form>
  );
}
