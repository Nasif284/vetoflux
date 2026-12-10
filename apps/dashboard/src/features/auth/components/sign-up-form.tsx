import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { TextField } from "../../../shared/ui/text-field.tsx";
import { useSignUp } from "../hooks/use-sign-up.ts";
import { mapSignUpError } from "../messages/auth.messages.ts";
import { signUpSchema, type SignUpFormValues } from "../validators/sign-up.schema.ts";

export interface SignUpFormProps {
  readonly onSent: (email: string) => void;
}

export function SignUpForm({ onSent }: SignUpFormProps) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<SignUpFormValues>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { email: "" },
  });

  const [bannerError, setBannerError] = useState<{
    readonly title: string;
    readonly message?: string;
  } | null>(null);

  const signUpMutation = useSignUp(onSent);
  const emailField = register("email");

  function submitValues(values: SignUpFormValues): void {
    setBannerError(null);
    signUpMutation.mutate(values, {
      onError: (error) => {
        const mapped = mapSignUpError(error);
        if (mapped.emailError !== undefined) {
          setError("email", { message: mapped.emailError });
          return;
        }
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
      className="flex flex-col gap-16"
    >
      {bannerError !== null ? (
        <Banner
          tone="blocked"
          title={bannerError.title}
          message={bannerError.message}
          role="alert"
        />
      ) : null}

      <TextField
        id="sign-up-email"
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
        disabled={signUpMutation.isPending}
      />

      <Button type="submit" variant="primary" className="w-full" loading={signUpMutation.isPending}>
        Continue with email
      </Button>
    </form>
  );
}
