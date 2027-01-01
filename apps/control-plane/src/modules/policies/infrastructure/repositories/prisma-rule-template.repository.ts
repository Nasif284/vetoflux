import type { Pagination } from "../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  IRuleTemplateRepository,
  IRuleTemplatesPage,
} from "../../application/ports/repositories/rule-template.repository.port.ts";
import type { TemplateCategory } from "../../domain/enums/template-category.enum.ts";
import type { RuleTemplateId } from "../../domain/value-objects/rule-template-id.value-object.ts";
import { RuleTemplateMapper } from "./mappers/rule-template.mapper.ts";

export class PrismaRuleTemplateRepository implements IRuleTemplateRepository {
  readonly #db: Pick<TransactionClient, "ruleTemplate">;

  /** The templates belong to no workspace, so a client without a workspace context works too. */
  constructor(db: Pick<TransactionClient, "ruleTemplate">) {
    this.#db = db;
  }

  async listNewest(
    filter: { category: TemplateCategory | null },
    pagination: Pagination,
  ): Promise<IRuleTemplatesPage> {
    // Read whole and cut here: the table holds only what our own migrations seed.
    const newest = await this.#db.ruleTemplate.findMany({
      where: { isActive: true },
      orderBy: [{ templateKey: "asc" }, { templateVersion: "desc" }],
      distinct: ["templateKey"],
    });
    const { category } = filter;
    const rows = newest.filter((row) => category === null || row.category === category);
    const page = rows.slice(pagination.offset, pagination.offset + pagination.limit);
    return {
      items: page.map((row) => RuleTemplateMapper.toDomain(row)),
      totalItems: rows.length,
    };
  }

  async findUnknown(ids: readonly RuleTemplateId[]): Promise<RuleTemplateId[]> {
    const rows = await this.#db.ruleTemplate.findMany({
      where: { id: { in: ids.map((id) => id.value) } },
      select: { id: true },
    });
    const known = new Set(rows.map((row) => row.id));
    return ids.filter((id) => !known.has(id.value));
  }
}
