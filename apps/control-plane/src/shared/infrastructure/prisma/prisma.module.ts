import { Global, Inject, Module, type OnApplicationShutdown } from "@nestjs/common";
import type { PrismaClient } from "../../../generated/prisma/client.ts";
import { CONFIG } from "../config/config.module.ts";
import type { ControlPlaneConfig } from "../config/control-plane-config.ts";
import { createPrismaClient } from "./prisma-client.ts";
import { PrismaTransactionScope } from "./transaction-scope.ts";

// More than twice the 8 upstream calls that may run at once, so they leave room for the rest.
const MAX_CONNECTIONS = 20;

export const PRISMA_CLIENT = Symbol("PrismaClient");

export const TRANSACTION_SCOPE = Symbol("TransactionScope");

@Global()
@Module({
  providers: [
    {
      provide: PRISMA_CLIENT,
      inject: [CONFIG],
      useFactory: (config: ControlPlaneConfig): PrismaClient =>
        createPrismaClient(config.DATABASE_URL.reveal(), { maxConnections: MAX_CONNECTIONS }),
    },
    {
      provide: TRANSACTION_SCOPE,
      inject: [PRISMA_CLIENT],
      useFactory: (prisma: PrismaClient): PrismaTransactionScope =>
        new PrismaTransactionScope(prisma),
    },
  ],
  exports: [PRISMA_CLIENT, TRANSACTION_SCOPE],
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
