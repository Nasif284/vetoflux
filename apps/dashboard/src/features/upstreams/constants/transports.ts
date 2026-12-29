import type { RemoteTransport, Transport } from "../interfaces/upstreams.interfaces.ts";

export const RemoteTransports = {
  STREAMABLE_HTTP: "streamable_http",
  SSE: "sse",
} as const satisfies Record<string, RemoteTransport>;

export const STDIO = "stdio" satisfies Transport;

export const TRANSPORT_LABELS: Record<Transport, string> = {
  streamable_http: "Streamable HTTP",
  sse: "SSE",
  stdio: "stdio",
};

export const REMOTE_TRANSPORT_OPTIONS = Object.values(RemoteTransports).map((value) => ({
  value,
  label: TRANSPORT_LABELS[value],
}));

export const LOCAL_TRANSPORT_OPTIONS = [{ value: STDIO, label: TRANSPORT_LABELS[STDIO] }];
