import type { PrismaClient } from "../../../../generated/prisma/client.ts";
import type { DependencyProbe } from "../../application/ports/services/dependency-probe.port.ts";

export class PrismaDependencyProbe implements DependencyProbe {
  readonly name = "postgres";
  readonly #prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.#prisma = prisma;
  }

  async check(): Promise<void> {
    await this.#prisma.$queryRaw`SELECT 1`;
  }
}
