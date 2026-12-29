import { Redis } from "ioredis";

const DEFAULT_PORT = 6379;
const MAX_RETRY_DELAY_MS = 2_000;

export interface IRedisClientOptions {
  /** Only the scheme, host and port are read; `rediss:` means TLS. */
  url: string;
  username: string;
  password: string;
  commandTimeoutMs: number;
}

/** Not connected yet: the caller adds an `error` listener, then calls `connect()`. */
export function createRedisClient(options: IRedisClientOptions): Redis {
  const url = new URL(options.url);
  return new Redis({
    // URL keeps the brackets around an IPv6 host.
    host: url.hostname.replace(/^\[(.*)\]$/, "$1"),
    port: url.port === "" ? DEFAULT_PORT : Number(url.port),
    username: options.username,
    password: options.password,
    ...(url.protocol === "rediss:" ? { tls: {} } : {}),
    lazyConnect: true,
    connectTimeout: options.commandTimeoutMs,
    commandTimeout: options.commandTimeoutMs,
    // A connection this silent is dead; without this it would be used until TCP gives up.
    socketTimeout: options.commandTimeoutMs * 2,
    // Security: a write replayed after a reconnect could bring back a key revoked in between.
    enableOfflineQueue: false,
    autoResendUnfulfilledCommands: false,
    maxRetriesPerRequest: 1,
    retryStrategy: (attempt) => Math.min(attempt * 200, MAX_RETRY_DELAY_MS),
    // The s4_control login may not run INFO or CLIENT, which these would send.
    enableReadyCheck: false,
    disableClientInfo: true,
    maintNotifications: "disabled",
    protocol: 2,
  });
}
