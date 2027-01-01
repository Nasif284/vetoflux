import type { QueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import {
  createBrowserRouter,
  createMemoryRouter,
  type RouteObject,
  RouterProvider,
  useRouteError,
} from "react-router";
import { SomethingWentWrongPage } from "../features/system/index.ts";
import { parseApiBaseUrl } from "./api-base-url.ts";
import { ErrorBoundary } from "./error-boundary.tsx";
import { Providers } from "./providers.tsx";
import { AppRouter } from "./router.tsx";

export interface IAppProps {
  readonly initialEntries?: string[];
  readonly apiBaseUrl?: unknown;
  readonly queryClient?: QueryClient;
  readonly children?: ReactNode;
}

function RethrowRouteError(): never {
  throw useRouteError();
}

function createAppRouter(element: ReactNode, initialEntries?: string[]) {
  const routes: RouteObject[] = [
    {
      path: "*",
      element,
      errorElement: <RethrowRouteError />,
    },
  ];
  if (initialEntries !== undefined) {
    return createMemoryRouter(routes, { initialEntries });
  }
  return createBrowserRouter(routes);
}

export function App(props: IAppProps) {
  const { initialEntries, queryClient, children } = props;
  const resolvedBaseUrl =
    "apiBaseUrl" in props ? props.apiBaseUrl : import.meta.env.VITE_API_BASE_URL;
  const checked = parseApiBaseUrl(resolvedBaseUrl);
  const [router] = useState(() => createAppRouter(children ?? <AppRouter />, initialEntries));

  if (!checked.ok) {
    return <SomethingWentWrongPage message={checked.message} />;
  }

  return (
    <ErrorBoundary>
      <Providers apiBaseUrl={checked.origin} queryClient={queryClient}>
        <RouterProvider router={router} />
      </Providers>
    </ErrorBoundary>
  );
}
