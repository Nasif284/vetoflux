import { Route, Routes } from "react-router";
import { CompleteSignUpPage, SignInPage, SignUpPage } from "../features/auth/index.ts";
import { HomePage } from "../features/home/index.ts";
import { NotFoundPage } from "../features/system/index.ts";
import { RequireAuth } from "./require-auth.tsx";
import { RequireGuest } from "./require-guest.tsx";
import { ROUTES } from "./routes.ts";

export function AppRouter() {
  return (
    <Routes>
      <Route element={<RequireAuth />}>
        <Route path={ROUTES.home} element={<HomePage />} />
      </Route>
      <Route element={<RequireGuest />}>
        <Route path={ROUTES.login} element={<SignInPage signUpPath={ROUTES.signUp} />} />
        <Route path={ROUTES.signUp} element={<SignUpPage loginPath={ROUTES.login} />} />
        <Route
          path={ROUTES.completeSignUp}
          element={<CompleteSignUpPage signUpPath={ROUTES.signUp} loginPath={ROUTES.login} />}
        />
      </Route>
      <Route path="*" element={<NotFoundPage homePath={ROUTES.home} />} />
    </Routes>
  );
}
