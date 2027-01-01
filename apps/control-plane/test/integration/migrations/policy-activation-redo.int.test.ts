import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { PolicyStatuses } from "../../../src/modules/policies/domain/enums/policy-status.enum.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { publishDraft, seedVersion, versionId } from "../policies/policies-seed.ts";
import { requireUrl, seedUsersAndWorkspaces, WORKSPACE_A } from "../upstreams/upstreams-seed.ts";
import { deploy, inDatabase, undoMigration } from "./migration-cli.ts";

const DATABASE = "vf_policy_activation_redo_test";
const MIGRATION = "20261231000002_policy_activation";

interface IForeignKey {
  name: string;
  valid: boolean;
}

describe("policy_activation migration: down.sql, then deploy again", () => {
  const { adminUrl, urls } = inject("postgres");
  const migratorUrl = inDatabase(requireUrl(urls, "s4_migrator"), DATABASE);
  const clients: PrismaClient[] = [];
  let server: PrismaClient;
  let admin: PrismaClient;

  function connect(url: string): PrismaClient {
    const client = createPrismaClient(url);
    clients.push(client);
    return client;
  }

  beforeAll(async () => {
    server = connect(adminUrl);
    // A throwaway database: undoing a migration must never touch the one other tests share.
    await server.$executeRaw`DROP DATABASE IF EXISTS vf_policy_activation_redo_test WITH (FORCE)`;
    await server.$executeRaw`CREATE DATABASE vf_policy_activation_redo_test`;
    admin = connect(inDatabase(adminUrl, DATABASE));
    await admin.$executeRaw`CREATE EXTENSION IF NOT EXISTS citext`;
    await admin.$executeRaw`GRANT CREATE ON SCHEMA public TO s4_migrator`;
    await deploy(migratorUrl);
    await seedUsersAndWorkspaces(admin);
  });

  afterAll(async () => {
    await admin.$disconnect();
    await server.$executeRaw`DROP DATABASE IF EXISTS vf_policy_activation_redo_test WITH (FORCE)`;
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  it("applies again when a workspace has a published policy, and forces row-level security", async () => {
    const id = versionId(1);
    const draft = { workspaceId: WORKSPACE_A, id, versionNo: 1, status: PolicyStatuses.DRAFT };
    await seedVersion(admin, draft);
    await publishDraft(admin, WORKSPACE_A, id);

    await undoMigration(migratorUrl, admin, MIGRATION);
    await deploy(migratorUrl);

    const keys = await admin.$queryRaw<IForeignKey[]>`
      SELECT conname AS name, convalidated AS valid FROM pg_constraint
      WHERE conname IN ('fk_workspaces__id__active_policy_version_id',
        'fk_config_publications__workspace_id__policy_version_id')
      ORDER BY conname`;
    expect(keys).toEqual([
      { name: "fk_config_publications__workspace_id__policy_version_id", valid: true },
      { name: "fk_workspaces__id__active_policy_version_id", valid: true },
    ]);
    const security = await admin.$queryRaw<{ forced: boolean }[]>`
      SELECT relforcerowsecurity AS forced FROM pg_class
      WHERE oid = 'public.policy_versions'::regclass`;
    expect(security).toEqual([{ forced: true }]);
  });
});
