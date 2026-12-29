import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { SessionProvider } from "../features/auth/index.ts";
import { ToastProvider } from "../shared/ui/toast-provider.tsx";

export interface IProvidersProps {
  readonly apiBaseUrl: string;
  readonly queryClient?: QueryClient;
  readonly children: ReactNode;
}

function createDefaultQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
      },
      mutations: {
        retry: false,
        // Security: an offline write fails now; the default would send it later, unasked.
        networkMode: "always",
      },
    },
  });
}

export function Providers({ apiBaseUrl, queryClient: injectedClient, children }: IProvidersProps) {
  const [defaultClient] = useState(createDefaultQueryClient);
  const client = injectedClient ?? defaultClient;

  return (
    <QueryClientProvider client={client}>
      <SessionProvider apiBaseUrl={apiBaseUrl}>
        <ToastProvider>{children}</ToastProvider>
      </SessionProvider>
    </QueryClientProvider>
  );
}
