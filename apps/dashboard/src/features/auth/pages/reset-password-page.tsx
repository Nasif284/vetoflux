import { useState } from "react";
import { useLocation } from "react-router";
import { consumeFragmentToken } from "../../../shared/lib/fragment-token.ts";
import { AuthLayout } from "../../../shared/ui/auth-layout.tsx";
import { IconLockLarge } from "../../../shared/ui/icons/lock-large.tsx";
import { AuthIconHeading } from "../components/auth-icon-heading.tsx";
import { ResetLinkProblem } from "../components/reset-link-problem.tsx";
import { ResetPasswordDone } from "../components/reset-password-done.tsx";
import { ResetPasswordForm } from "../components/reset-password-form.tsx";
import { resetTokenSchema } from "../validators/reset-password.schema.ts";

export interface IResetPasswordPageProps {
  readonly loginPath: string;
  readonly forgotPasswordPath: string;
}

type ResetStep = "form" | "done" | "link-problem";

function readResetToken(routerHash: string): string | null {
  const token = consumeFragmentToken(routerHash);
  return token !== null && resetTokenSchema.safeParse(token).success ? token : null;
}

export function ResetPasswordPage(props: IResetPasswordPageProps) {
  const location = useLocation();
  // A new link opened in a tab already on this page changes only the fragment, which does not
  // reload the page: keying by it starts the page over so the new token is read. Removing the
  // fragment with replaceState does not change the router's hash, so this cannot loop.
  return <ResetPasswordFlow key={location.hash} routerHash={location.hash} {...props} />;
}

interface IResetPasswordFlowProps extends IResetPasswordPageProps {
  readonly routerHash: string;
}

function ResetPasswordFlow({ loginPath, forgotPasswordPath, routerHash }: IResetPasswordFlowProps) {
  // Security: the token is read from the fragment once (the fragment is then removed) and is
  // only passed to the request: it never renders, enters the query cache or storage, and is gone
  // after a reload. It is cleared as soon as the link is used or found dead.
  const [token, setToken] = useState<string | null>(() => readResetToken(routerHash));
  const [step, setStep] = useState<ResetStep>(token === null ? "link-problem" : "form");

  function finish(nextStep: Exclude<ResetStep, "form">): void {
    setToken(null);
    setStep(nextStep);
  }

  return (
    <AuthLayout>
      {step === "done" ? <ResetPasswordDone loginPath={loginPath} /> : null}
      {step === "link-problem" ? (
        <ResetLinkProblem forgotPasswordPath={forgotPasswordPath} />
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
