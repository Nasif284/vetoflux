interface HeaderReply {
  header(name: string, value: string): unknown;
}

export interface ConnectionDrainHooks {
  preClose: () => Promise<void>;
  onSend: <T>(request: unknown, reply: HeaderReply, payload: T) => Promise<T>;
}

/** After shutdown starts, send `Connection: close`, so keep-alive sockets do not stall closing. */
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
