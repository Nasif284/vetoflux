import { useState } from "react";
import { Link } from "react-router";
import { AuthLayout } from "../../../shared/ui/auth-layout.tsx";
import { CheckEmail } from "../components/check-email.tsx";
import { GoogleButton } from "../components/google-button.tsx";
import { SignUpForm } from "../components/sign-up-form.tsx";

export interface ISignUpPageProps {
  readonly loginPath: string;
}

export function SignUpPage({ loginPath }: ISignUpPageProps) {
  const [sentEmail, setSentEmail] = useState<string | null>(null);

  if (sentEmail !== null) {
    return (
      <AuthLayout title="Check your email">
        <CheckEmail
          email={sentEmail}
          onReset={() => {
            setSentEmail(null);
          }}
        />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Enter your work email. We'll send you a link to finish signing up."
      footer={
        <>
          <span>Already have an account?</span>
          <Link to={loginPath} className="text-small-medium text-text-primary">
            Sign in
          </Link>
        </>
      }
    >
      <GoogleButton returnTo="/" />

      <div className="flex items-center gap-12">
        <div className="h-[1px] flex-1 bg-border-default" />
        <span className="text-small text-text-tertiary">or with email</span>
        <div className="h-[1px] flex-1 bg-border-default" />
      </div>

      <SignUpForm
        onSent={(email) => {
          setSentEmail(email);
        }}
      />
    </AuthLayout>
  );
}
