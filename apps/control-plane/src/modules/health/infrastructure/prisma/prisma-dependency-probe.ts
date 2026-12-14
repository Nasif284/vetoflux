import type { PrismaClient } from "../../../../generated/prisma/client.ts";
import { checkDatabaseRole } from "../../../../shared/infrastructure/prisma/database-role.check.ts";
import type { DependencyProbe } from "../../application/ports/services/dependency-probe.port.ts";

export class PrismaDependencyProbe implements DependencyProbe {
  readonly name = "postgres";
  readonly #prisma: PrismaClient;
  #roleChecked = false;

  constructor(prisma: PrismaClient) {
    this.#prisma = prisma;
  }

  async check(): Promise<void> {
    // Security: runs the role check skipped at startup (F10), so an RLS-bypass login never readies.
    if (!this.#roleChecked) {
      await checkDatabaseRole(this.#prisma);
      this.#roleChecked = true;
      return;
    }
    await this.#prisma.$queryRaw`SELECT 1`;
  }
}
