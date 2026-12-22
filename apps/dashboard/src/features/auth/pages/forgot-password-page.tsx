import { Link } from "react-router";
import { AuthLayout } from "../../../shared/ui/auth-layout.tsx";

export interface ForgotPasswordPageProps {
  readonly loginPath: string;
}

export function ForgotPasswordPage({ loginPath }: ForgotPasswordPageProps) {
  return (
    <AuthLayout title="Reset your password">
      <Link to={loginPath}>Back to sign in</Link>
    </AuthLayout>
  );
}
