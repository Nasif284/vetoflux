import type { Redis } from "ioredis";
import type { IReadinessProbe } from "../../../application/ports/services/readiness-probe.port.ts";
import { redisAnswer } from "./redis-answer.ts";

export class RedisReadinessProbe implements IReadinessProbe {
  readonly #commands: Redis;
  readonly #subscriber: Redis;

  constructor(deps: { commands: Redis; subscriber: Redis }) {
    this.#commands = deps.commands;
    this.#subscriber = deps.subscriber;
  }

  async pingRedis(): Promise<void> {
    await redisAnswer(() => this.#commands.ping());
  }

  isSubscribed(): boolean {
    return this.#subscriber.status === "ready" && this.#subscriber.mode === "subscriber";
  }
}
