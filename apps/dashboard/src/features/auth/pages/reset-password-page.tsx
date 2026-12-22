import { useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { consumeFragmentToken } from "../../../shared/lib/fragment-token.ts";
import { AuthLayout } from "../../../shared/ui/auth-layout.tsx";
import { IconLockLarge } from "../../../shared/ui/icons/lock-large.tsx";
import { AuthIconHeading } from "../components/auth-icon-heading.tsx";
import { ResetLinkProblem } from "../components/reset-link-problem.tsx";
import { ResetPasswordDone } from "../components/reset-password-done.tsx";
import { ResetPasswordForm } from "../components/reset-password-form.tsx";
import { resetTokenSchema } from "../validators/reset-password.schema.ts";

export interface ResetPasswordPageProps {
  readonly loginPath: string;
  readonly forgotPasswordPath: string;
}

type ResetStep = "form" | "done" | "link-problem";

function readResetToken(routerHash: string): string | null {
  const token = consumeFragmentToken(routerHash);
  return token !== null && resetTokenSchema.safeParse(token).success ? token : null;
}

export function ResetPasswordPage({ loginPath, forgotPasswordPath }: ResetPasswordPageProps) {
  const location = useLocation();
  const navigate = useNavigate();

  // Security: the token is read from the fragment once (the fragment is then removed) and is
  // only passed to the request: it never renders, enters the query cache or storage, and is gone
  // after a reload. It is cleared as soon as the link is used or found dead.
  const [token, setToken] = useState<string | null>(() => readResetToken(location.hash));
  const [step, setStep] = useState<ResetStep>(token === null ? "link-problem" : "form");

  function finish(nextStep: Exclude<ResetStep, "form">): void {
    setToken(null);
    setStep(nextStep);
  }

  return (
    <AuthLayout>
      {step === "done" ? (
        <ResetPasswordDone
          onSignIn={() => {
            void navigate(loginPath);
          }}
        />
      ) : null}
      {step === "link-problem" ? (
        <ResetLinkProblem
          onSendNewLink={() => {
            void navigate(forgotPasswordPath);
          }}
        />
      ) : null}
      {step === "form" ? (
        <>
          <AuthIconHeading
            icon={<IconLockLarge />}
            title="Choose a new password"
            subtitle="Changing it signs you out on other devices."
          />
          <ResetPasswordForm
            getToken={() => token}
            onDone={() => {
              finish("done");
            }}
            onTokenInvalid={() => {
              finish("link-problem");
            }}
          />
        </>
      ) : null}
    </AuthLayout>
  );
}
