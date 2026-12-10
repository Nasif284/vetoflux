import { useState } from "react";
import { Link, useLocation } from "react-router";
import { consumeFragmentToken } from "../../../shared/lib/fragment-token.ts";
import { AuthLayout } from "../../../shared/ui/auth-layout.tsx";
import { CompleteSignUpForm } from "../components/complete-sign-up-form.tsx";
import { LinkProblem } from "../components/link-problem.tsx";

export interface CompleteSignUpPageProps {
  readonly signUpPath: string;
  readonly loginPath: string;
}

export function CompleteSignUpPage({ signUpPath, loginPath }: CompleteSignUpPageProps) {
  const location = useLocation();
  const [token] = useState<string | null>(() => consumeFragmentToken(location.hash));
  const [problem, setProblem] = useState<"expired" | "conflict" | null>(
    token === null ? "expired" : null,
  );

  if (token === null || problem !== null) {
    return (
      <LinkProblem
        kind={problem ?? "expired"}
        signUpPath={signUpPath}
        loginPath={loginPath}
      />
    );
  }

  return (
    <AuthLayout
      title="Create your account"
      footer={
        <span>
          Already have an account?{" "}
          <Link to={loginPath} className="font-medium text-text-primary underline">
            Sign in
          </Link>
        </span>
      }
    >
      <CompleteSignUpForm
        token={token}
        onProblem={(kind) => {
          setProblem(kind);
        }}
      />
    </AuthLayout>
  );
}
