import { Link } from "react-router";
import { AuthLayout } from "../../../shared/ui/auth-layout.tsx";

export interface ResetPasswordPageProps {
  readonly loginPath: string;
  readonly forgotPasswordPath: string;
}

export function ResetPasswordPage({ loginPath, forgotPasswordPath }: ResetPasswordPageProps) {
  return (
    <AuthLayout title="Choose a new password">
      <Link to={forgotPasswordPath}>Send a new link</Link>
      <Link to={loginPath}>Back to sign in</Link>
    </AuthLayout>
  );
}
