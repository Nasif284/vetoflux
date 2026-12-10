import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, type RenderResult } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router";
import { App } from "../../src/app/app.tsx";

export interface RenderWithProvidersOptions {
  readonly initialEntries?: string[];
}

export interface RenderAppOptions {
  readonly initialEntries?: string[];
  readonly apiBaseUrl?: unknown;
}

export interface RenderedApp extends RenderResult {
  readonly user: UserEvent;
  readonly queryClient: QueryClient;
}

export function createTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
      mutations: {
        retry: false,
      },
    },
  });
}

export function renderWithProviders(
  ui: ReactElement,
  options: RenderWithProvidersOptions = {},
): RenderedApp {
  const queryClient = createTestQueryClient();
  const user = userEvent.setup();
  const result = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={options.initialEntries ?? ["/"]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...result, user, queryClient };
}

export function renderApp(options: RenderAppOptions = {}): RenderedApp {
  const queryClient = createTestQueryClient();
  const user = userEvent.setup();
  const result = render(
    <App
      initialEntries={options.initialEntries ?? ["/"]}
      apiBaseUrl={"apiBaseUrl" in options ? options.apiBaseUrl : "http://localhost:3000"}
      queryClient={queryClient}
    />,
  );
  return { ...result, user, queryClient };
}
