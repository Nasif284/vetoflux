import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { applyFieldErrors } from "../../../shared/errors/field-errors.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { PasswordField } from "../../../shared/ui/password-field.tsx";
import { TextField } from "../../../shared/ui/text-field.tsx";
import { useInviteSignUp } from "../hooks/use-invite-sign-up.ts";
import { mapInviteSignUpError, type DisplayError } from "../messages/auth.messages.ts";
import {
  inviteSignUpSchema,
  type InviteSignUpFormValues,
} from "../validators/invite-sign-up.schema.ts";

export interface InviteSignUpFormProps {
  readonly token: string;
  readonly email: string;
  readonly onSignedUp: () => void;
  readonly onProblem: (kind: "invalid" | "expired" | "conflict") => void;
}

export function InviteSignUpForm({
  token,
  email,
  onSignedUp,
  onProblem,
}: InviteSignUpFormProps) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<InviteSignUpFormValues>({
    resolver: zodResolver(inviteSignUpSchema),
    defaultValues: { displayName: "", password: "", confirmPassword: "" },
  });

  const [bannerError, setBannerError] = useState<DisplayError | null>(null);
  const mutation = useInviteSignUp(token);
  const nameField = register("displayName");
  const passwordField = register("password");
  const confirmField = register("confirmPassword");

  function submitValues(values: InviteSignUpFormValues): void {
    setBannerError(null);
    mutation.mutate(values, {
      onSuccess: () => {
        onSignedUp();
      },
      onError: (error) => {
        const mapped = mapInviteSignUpError(error, values.password.length);
        switch (mapped.kind) {
          case "invalid":
          case "expired":
          case "conflict":
            onProblem(mapped.kind);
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
        id="invite-sign-up-email"
        label="Email · from the invite"
        type="email"
        value={email}
        disabled
        onChange={() => undefined}
      />

      <TextField
        id="invite-sign-up-name"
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
        id="invite-sign-up-password"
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
        id="invite-sign-up-confirm"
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
        Create account and join
      </Button>
    </form>
  );
}
