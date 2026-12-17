type MessageListener = (event: MessageEvent<unknown>) => void;

/**
 * Shared hub for FakeBroadcastChannel instances so multiple simulated tabs
 * receive messages sent on the same channel name, excluding the sender itself.
 */
export class FakeBroadcastChannelHub {
  readonly #channels = new Map<string, Set<FakeBroadcastChannel>>();

  createChannel(name: string): FakeBroadcastChannel {
    const channel = new FakeBroadcastChannel(name, this);
    const group = this.#channels.get(name) ?? new Set<FakeBroadcastChannel>();
    group.add(channel);
    this.#channels.set(name, group);
    return channel;
  }

  dispatch(name: string, sender: FakeBroadcastChannel, data: unknown): void {
    const group = this.#channels.get(name);
    if (group === undefined) {
      return;
    }
    for (const target of group) {
      if (target !== sender && !target.closed) {
        target.receive(data);
      }
    }
  }

  remove(name: string, channel: FakeBroadcastChannel): void {
    const group = this.#channels.get(name);
    if (group === undefined) {
      return;
    }
    group.delete(channel);
    if (group.size === 0) {
      this.#channels.delete(name);
    }
  }
}

export class FakeBroadcastChannel {
  readonly name: string;
  readonly #hub: FakeBroadcastChannelHub;
  readonly #listeners = new Set<MessageListener>();
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  closed = false;

  constructor(name: string, hub: FakeBroadcastChannelHub) {
    this.name = name;
    this.#hub = hub;
  }

  postMessage(data: unknown): void {
    if (this.closed) {
      return;
    }
    this.#hub.dispatch(this.name, this, data);
  }

  addEventListener(type: string, listener: MessageListener): void {
    if (type === "message") {
      this.#listeners.add(listener);
    }
  }

  removeEventListener(type: string, listener: MessageListener): void {
    if (type === "message") {
      this.#listeners.delete(listener);
    }
  }

  receive(data: unknown): void {
    const event = new MessageEvent("message", { data });
    if (this.onmessage !== null) {
      this.onmessage(event);
    }
    for (const listener of this.#listeners) {
      listener(event);
    }
  }

  close(): void {
    this.closed = true;
    this.#hub.remove(this.name, this);
    this.#listeners.clear();
  }
}
