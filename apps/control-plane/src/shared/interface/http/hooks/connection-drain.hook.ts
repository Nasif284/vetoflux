interface HeaderReply {
  header(name: string, value: string): unknown;
}

export interface ConnectionDrainHooks {
  preClose: () => Promise<void>;
  onSend: <T>(request: unknown, reply: HeaderReply, payload: T) => Promise<T>;
}

/**
 * Once shutdown starts, every response carries `Connection: close`. Without it a request that
 * was in flight at shutdown leaves a keep-alive socket open, and the server waits out the whole
 * keep-alive timeout (longer than the shutdown grace) before it can close.
 */
export function createConnectionDrainHooks(): ConnectionDrainHooks {
  let closing = false;
  return {
    preClose: () => {
      closing = true;
      return Promise.resolve();
    },
    onSend: (_request, reply, payload) => {
      if (closing) {
        reply.header("connection", "close");
      }
      return Promise.resolve(payload);
    },
  };
}
