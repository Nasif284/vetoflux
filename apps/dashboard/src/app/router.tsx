import { Route, Routes } from "react-router";
import { CompleteSignUpPage, SignInPage, SignUpPage } from "../features/auth/index.ts";
import { HomePage } from "../features/home/index.ts";
import { LandingPage } from "../features/landing/index.ts";
import { NotFoundPage } from "../features/system/index.ts";
import { RequireAuth } from "./require-auth.tsx";
import { RequireGuest } from "./require-guest.tsx";
import { ROUTES } from "./routes.ts";

export function AppRouter() {
  return (
    <Routes>
      <Route
        path={ROUTES.landing}
        element={<LandingPage loginPath={ROUTES.login} signUpPath={ROUTES.signUp} />}
      />
      <Route element={<RequireAuth />}>
        <Route path={ROUTES.app} element={<HomePage />} />
      </Route>
      <Route element={<RequireGuest />}>
        <Route path={ROUTES.login} element={<SignInPage signUpPath={ROUTES.signUp} />} />
        <Route path={ROUTES.signUp} element={<SignUpPage loginPath={ROUTES.login} />} />
      </Route>
      <Route element={<RequireGuest bootOnMount={false} />}>
        <Route
          path={ROUTES.completeSignUp}
          element={<CompleteSignUpPage signUpPath={ROUTES.signUp} loginPath={ROUTES.login} />}
        />
      </Route>
      <Route path="*" element={<NotFoundPage homePath={ROUTES.app} />} />
    </Routes>
  );
}
