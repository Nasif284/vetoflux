import { EventEmitter } from "node:events";
import type { ISubscriberConnection } from "../../../src/interface/redis/config-changed.subscriber.ts";

export interface IHungSubscribe {
  resolve(): void;
  reject(error: Error): void;
}

export class FakeSubscriberConnection implements ISubscriberConnection {
  /** The channel of every subscribe call. */
  readonly subscribeCalls: string[] = [];
  /** One entry per call that was left hanging. */
  readonly hung: IHungSubscribe[] = [];
  readonly #events = new EventEmitter();
  #failure: Error | null = null;
  #hanging = false;

  on(event: "ready", listener: () => void): this;
  on(event: "message", listener: (channel: string, message: string) => void): this;
  on(event: string, listener: (...args: string[]) => void): this {
    this.#events.on(event, listener);
    return this;
  }

  subscribe(channel: string): Promise<unknown> {
    this.subscribeCalls.push(channel);
    if (this.#hanging) {
      return new Promise<unknown>((resolve, reject) => {
        this.hung.push({
          resolve: () => {
            resolve(1);
          },
          reject,
        });
      });
    }
    return this.#failure === null ? Promise.resolve(1) : Promise.reject(this.#failure);
  }

  failSubscribe(error: Error): void {
    this.#failure = error;
  }

  hangSubscribe(): void {
    this.#hanging = true;
  }

  recover(): void {
    this.#failure = null;
    this.#hanging = false;
  }

  emitReady(): void {
    this.#events.emit("ready");
  }

  emitMessage(channel: string, text: string): void {
    this.#events.emit("message", channel, text);
  }
}
