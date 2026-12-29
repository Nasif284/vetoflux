import type { QueryClient } from "@tanstack/react-query";
import { BrowserRouter, MemoryRouter } from "react-router";
import { SomethingWentWrongPage } from "../features/system/index.ts";
import { parseApiBaseUrl } from "./api-base-url.ts";
import { ErrorBoundary } from "./error-boundary.tsx";
import { Providers } from "./providers.tsx";
import { AppRouter } from "./router.tsx";

export interface IAppProps {
  readonly initialEntries?: string[];
  readonly apiBaseUrl?: unknown;
  readonly queryClient?: QueryClient;
}

export function App(props: IAppProps) {
  const { initialEntries, queryClient } = props;
  const resolvedBaseUrl =
    "apiBaseUrl" in props ? props.apiBaseUrl : import.meta.env.VITE_API_BASE_URL;
  const checked = parseApiBaseUrl(resolvedBaseUrl);

  if (!checked.ok) {
    return <SomethingWentWrongPage message={checked.message} />;
  }

  return (
    <ErrorBoundary>
      <Providers apiBaseUrl={checked.origin} queryClient={queryClient}>
        {initialEntries !== undefined ? (
          <MemoryRouter initialEntries={initialEntries}>
            <AppRouter />
          </MemoryRouter>
        ) : (
          <BrowserRouter>
            <AppRouter />
          </BrowserRouter>
        )}
      </Providers>
    </ErrorBoundary>
  );
}
