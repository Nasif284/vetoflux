import { useState } from "react";
import { Link } from "react-router";
import { AuthLayout } from "../../../shared/ui/auth-layout.tsx";
import { IconKey } from "../../../shared/ui/icons/key.tsx";
import { IconMail } from "../../../shared/ui/icons/mail.tsx";
import { AuthIconHeading } from "../components/auth-icon-heading.tsx";
import { ForgotPasswordForm } from "../components/forgot-password-form.tsx";
import { ForgotPasswordSent } from "../components/forgot-password-sent.tsx";

export interface IForgotPasswordPageProps {
  readonly loginPath: string;
}

export function ForgotPasswordPage({ loginPath }: IForgotPasswordPageProps) {
  // Security: the typed email lives only in this state; never in the URL, cache or storage.
  const [sentEmail, setSentEmail] = useState<string | null>(null);

  const backToSignIn = (
    <Link to={loginPath} className="text-small-medium text-text-primary">
      Back to sign in
    </Link>
  );

  if (sentEmail !== null) {
    return (
      <AuthLayout
        footer={
          <>
            <span>Done?</span>
            {backToSignIn}
          </>
        }
      >
        <AuthIconHeading
          icon={<IconMail />}
          title="Check your email"
          subtitle={`If an account exists for ${sentEmail}, a reset link is on its way. It works once, for 30 minutes.`}
        />
        <ForgotPasswordSent email={sentEmail} />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      footer={
        <>
          <span>Remembered it?</span>
          {backToSignIn}
        </>
      }
    >
      <AuthIconHeading
        icon={<IconKey />}
        title="Reset your password"
        subtitle="Enter your work email. If an account exists, we’ll send a reset link that works for 30 minutes."
      />
      <ForgotPasswordForm
        onSent={(email) => {
          setSentEmail(email);
        }}
      />
    </AuthLayout>
  );
}
