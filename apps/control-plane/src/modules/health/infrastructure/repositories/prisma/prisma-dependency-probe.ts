import type { PrismaClient } from "../../../../../generated/prisma/client.ts";
import { checkDatabaseRole } from "../../../../../shared/infrastructure/prisma/database-role.check.ts";
import type { IDependencyProbe } from "../../../application/ports/services/dependency-probe.port.ts";

export class PrismaDependencyProbe implements IDependencyProbe {
  readonly name = "postgres";
  readonly #prisma: PrismaClient;
  #roleChecked = false;

  constructor(prisma: PrismaClient) {
    this.#prisma = prisma;
  }

  async check(): Promise<void> {
    if (!this.#roleChecked) {
      await checkDatabaseRole(this.#prisma);
      this.#roleChecked = true;
      return;
    }
    await this.#prisma.$queryRaw`SELECT 1`;
  }
}
