import { Route, Routes } from "react-router";
import { NotFoundPage } from "../features/system/index.ts";
import { ROUTES } from "./routes.ts";

export function AppRouter() {
  return (
    <Routes>
      <Route path={ROUTES.home} element={<main>Vetoflux</main>} />
      <Route path="*" element={<NotFoundPage homePath={ROUTES.home} />} />
    </Routes>
  );
}
