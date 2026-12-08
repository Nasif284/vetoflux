import { Global, Inject, Module, type OnApplicationShutdown } from "@nestjs/common";
import type { PrismaClient } from "../../../generated/prisma/client.ts";
import { CONFIG } from "../config/config.module.ts";
import type { ControlPlaneConfig } from "../config/control-plane-config.ts";
import { createPrismaClient } from "./prisma-client.ts";

export const PRISMA_CLIENT = Symbol("PrismaClient");

/** Provides PRISMA_CLIENT, connected lazily as the configured login; disconnects on shutdown. */
@Global()
@Module({
  providers: [
    {
      provide: PRISMA_CLIENT,
      inject: [CONFIG],
      useFactory: (config: ControlPlaneConfig): PrismaClient =>
        createPrismaClient(config.DATABASE_URL.reveal()),
    },
  ],
  exports: [PRISMA_CLIENT],
})
export class PrismaModule implements OnApplicationShutdown {
  readonly #prisma: PrismaClient;

  constructor(@Inject(PRISMA_CLIENT) prisma: PrismaClient) {
    this.#prisma = prisma;
  }

  async onApplicationShutdown(): Promise<void> {
    await this.#prisma.$disconnect();
  }
}
