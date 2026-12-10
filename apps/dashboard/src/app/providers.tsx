import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

export interface ProvidersProps {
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
      },
    },
  });
}

export function Providers({ queryClient: injectedClient, children }: ProvidersProps) {
  const [defaultClient] = useState(createDefaultQueryClient);
  const client = injectedClient ?? defaultClient;

  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
