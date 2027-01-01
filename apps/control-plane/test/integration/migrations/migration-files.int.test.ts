import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const FOLDER = join(import.meta.dirname, "..", "..", "..", "prisma", "migrations");
const FIRST_CHECKED = "20261231000000";

const names = readdirSync(FOLDER).filter((name) => /^\d{14}_/.test(name) && name >= FIRST_CHECKED);

function statements(name: string): string[] {
  const sql = readFileSync(join(FOLDER, name, "migration.sql"), "utf8");
  return sql.split("\n").filter((line) => line.trim() !== "" && !line.startsWith("--"));
}

describe("migration files", () => {
  it("finds the migrations to check", () => {
    expect(names).toContain("20270101000000_fail_mode_read_closed");
  });

  it.each(names)("%s is one transaction that does not wait long for a lock", (name) => {
    const lines = statements(name);

    expect(lines[0]).toBe("BEGIN;");
    expect(lines[1]).toBe("SET LOCAL lock_timeout = '5s';");
    expect(lines.at(-1)).toBe("COMMIT;");
    expect(lines.filter((line) => /^(COMMIT|ROLLBACK);/.test(line))).toHaveLength(1);
  });
});
