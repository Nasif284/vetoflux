export const UpstreamTransports = Object.freeze({
  STREAMABLE_HTTP: "streamable_http",
  SSE: "sse",
  STDIO: "stdio",
} as const);

export type UpstreamTransport = (typeof UpstreamTransports)[keyof typeof UpstreamTransports];

export const UPSTREAM_TRANSPORT_VALUES: readonly UpstreamTransport[] = Object.freeze(
  Object.values(UpstreamTransports),
);
