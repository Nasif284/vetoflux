import { Link } from "react-router";
import { AuthLayout } from "../../../shared/ui/auth-layout.tsx";

export interface LinkProblemProps {
  readonly kind: "expired" | "conflict";
  readonly signUpPath: string;
  readonly loginPath: string;
}

export function LinkProblem({ kind, signUpPath, loginPath }: LinkProblemProps) {
  const isConflict = kind === "conflict";
  const title = isConflict
    ? "You already have an account"
    : "This link has expired or was already used";
  const subtitle = isConflict
    ? "Sign in with your email and password."
    : "Sign-up links work for 60 minutes, and only once. Ask for a new one to continue.";
  const actionLabel = isConflict ? "Sign in" : "Request a new link";
  const actionTo = isConflict ? loginPath : signUpPath;

  return (
    <AuthLayout title={title} subtitle={subtitle}>
      <Link
        to={actionTo}
        className="inline-flex h-9 w-full items-center justify-center rounded-md bg-action-primary px-3 py-2 text-sm leading-5 font-medium text-action-on-primary transition-colors hover:bg-action-primary-hover"
      >
        {actionLabel}
      </Link>
    </AuthLayout>
  );
}
