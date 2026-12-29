interface IHeaderReply {
  header(name: string, value: string): unknown;
}

export interface IConnectionDrainHooks {
  preClose: () => Promise<void>;
  onSend: <T>(request: unknown, reply: IHeaderReply, payload: T) => Promise<T>;
}

export function createConnectionDrainHooks(): IConnectionDrainHooks {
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
