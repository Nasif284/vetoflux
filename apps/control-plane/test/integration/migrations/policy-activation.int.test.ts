import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { PolicyStatuses } from "../../../src/modules/policies/domain/enums/policy-status.enum.ts";
import type { PolicyVersionId } from "../../../src/modules/policies/domain/value-objects/policy-version-id.value-object.ts";
import { ConfigPublicationReasons } from "../../../src/shared/domain/enums/config-publication-reasons.enum.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import {
  type TransactionClient,
  withUser,
  withWorkspace,
} from "../../../src/shared/infrastructure/prisma/rls-context.ts";
import {
  publishVersion,
  seedPolicyTenants,
  seedVersion,
  untilAppWaitsForLock,
  versionId,
} from "../policies/policies-seed.ts";
import {
  rejectionOf,
  requireUrl,
  rowId,
  USER_A,
  WORKSPACE_A,
  WORKSPACE_B,
} from "../upstreams/upstreams-seed.ts";

const SUPERSEDED_A = versionId(601);
const DISCARDED_A = versionId(602);
const PUBLISHED_A = versionId(603);
const DRAFT_A = versionId(604);
const NEXT_A = versionId(605);
const PUBLISHED_B = versionId(610);
const UNKNOWN = versionId(699);

const NOT_ACTIVATABLE = /P0002|no_data_found/i;
const NO_CONTEXT = /42501|insufficient_privilege/i;
const FOREIGN_KEY_VIOLATION = /foreign ?key|23503/i;
const CALLER_FAILED = /caller failed after the activation/;

const SIGNATURE = "policies_activate_version(uuid)";

interface IPointer {
  id: string;
  active: string | null;
}

function activate(db: TransactionClient, id: string | null): Promise<number> {
  // $queryRaw cannot read the function's void column.
  return db.$executeRaw`SELECT policies_activate_version(${id}::uuid)`;
}

describe("policy activation migration: policies_activate_version and the foreign keys", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;

  function connect(url: string): PrismaClient {
    const client = createPrismaClient(url);
    clients.push(client);
    return client;
  }

  function inA<T>(work: (tx: TransactionClient) => Promise<T>): Promise<T> {
    return withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, work);
  }

  function pointers(): Promise<IPointer[]> {
    return admin.$queryRaw<IPointer[]>`
      SELECT id::text, active_policy_version_id::text AS active FROM workspaces ORDER BY id`;
  }

  function pointersAt(a: PolicyVersionId | null, b: PolicyVersionId | null): IPointer[] {
    return [
      { id: WORKSPACE_A, active: a?.value ?? null },
      { id: WORKSPACE_B, active: b?.value ?? null },
    ];
  }

  function setPointer(workspaceId: string, id: PolicyVersionId): Promise<number> {
    return admin.$executeRaw`
      UPDATE workspaces SET active_policy_version_id = ${id.value}::uuid
      WHERE id = ${workspaceId}::uuid`;
  }

  async function seedActive(
    workspaceId: string,
    id: PolicyVersionId,
    versionNo: number,
  ): Promise<void> {
    await seedVersion(admin, { workspaceId, id, versionNo, status: PolicyStatuses.PUBLISHED });
    await setPointer(workspaceId, id);
  }

  function seedDraftA(id: PolicyVersionId, versionNo: number): Promise<void> {
    const status = PolicyStatuses.DRAFT;
    return seedVersion(admin, { workspaceId: WORKSPACE_A, id, versionNo, status });
  }

  beforeAll(() => {
    admin = connect(adminUrl);
    app = connect(requireUrl(urls, "s4_app"));
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await seedPolicyTenants(admin);
  });

  describe("policies_activate_version refuses a draft, another workspace's version and no context", () => {
    beforeEach(async () => {
      const a = { workspaceId: WORKSPACE_A };
      await seedVersion(admin, {
        ...a,
        id: SUPERSEDED_A,
        versionNo: 1,
        status: PolicyStatuses.SUPERSEDED,
      });
      await seedVersion(admin, {
        ...a,
        id: DISCARDED_A,
        versionNo: 2,
        status: PolicyStatuses.DISCARDED,
      });
      await seedActive(WORKSPACE_A, PUBLISHED_A, 3);
      await seedDraftA(DRAFT_A, 4);
      await seedActive(WORKSPACE_B, PUBLISHED_B, 1);
    });

    it.each<[string, string | null]>([
      ["a draft", DRAFT_A.value],
      ["a superseded version", SUPERSEDED_A.value],
      ["a discarded version", DISCARDED_A.value],
      ["another workspace's published version", PUBLISHED_B.value],
      ["an unknown id", UNKNOWN.value],
      ["NULL", null],
    ])("refuses %s with the same error as an unknown id", async (_label, id) => {
      const refusal = async (target: string | null): Promise<string> =>
        String(await rejectionOf(inA((tx) => activate(tx, target))));

      const refused = await refusal(id);

      expect(refused).toMatch(NOT_ACTIVATABLE);
      expect(refused).toBe(await refusal(UNKNOWN.value));
      expect(await pointers()).toEqual(pointersAt(PUBLISHED_A, PUBLISHED_B));
    });

    it.each<[string, (id: string) => Promise<number>]>([
      ["no context", (id) => activate(app, id)],
      ["a user-only context", (id) => withUser(app, USER_A, (tx) => activate(tx, id))],
    ])("refuses %s", async (_label, run) => {
      // The pointer starts elsewhere, so a successful activation would show.
      await setPointer(WORKSPACE_A, SUPERSEDED_A);

      await expect(run(PUBLISHED_A.value)).rejects.toThrow(NO_CONTEXT);

      expect(await pointers()).toEqual(pointersAt(SUPERSEDED_A, PUBLISHED_B));
    });
  });

  it("activates a published version and changes nothing else", async () => {
    await seedVersion(admin, {
      workspaceId: WORKSPACE_A,
      id: PUBLISHED_A,
      versionNo: 1,
      status: PolicyStatuses.PUBLISHED,
    });
    await seedActive(WORKSPACE_B, PUBLISHED_B, 1);
    const otherColumns = (): Promise<unknown[]> => admin.$queryRaw<unknown[]>`
      SELECT to_jsonb(w) - 'active_policy_version_id' AS rest FROM workspaces AS w ORDER BY id`;
    const before = await otherColumns();

    await inA((tx) => activate(tx, PUBLISHED_A.value));

    expect(await pointers()).toEqual(pointersAt(PUBLISHED_A, PUBLISHED_B));
    expect(await otherColumns()).toEqual(before);
  });

  describe("with an active version and a next draft", () => {
    beforeEach(async () => {
      await seedActive(WORKSPACE_A, PUBLISHED_A, 1);
      await seedDraftA(NEXT_A, 2);
    });

    const publishAndActivateNext = async (tx: TransactionClient): Promise<void> => {
      await publishVersion(tx, WORKSPACE_A, NEXT_A);
      await activate(tx, NEXT_A.value);
    };

    it("replaces the earlier active version in the transaction that publishes the next", async () => {
      await inA(publishAndActivateNext);

      expect(await pointers()).toEqual(pointersAt(NEXT_A, null));
    });

    it("keeps the old version active when the caller rolls back", async () => {
      await expect(
        inA(async (tx) => {
          await publishAndActivateNext(tx);
          throw new Error("caller failed after the activation");
        }),
      ).rejects.toThrow(CALLER_FAILED);

      expect(await pointers()).toEqual(pointersAt(PUBLISHED_A, null));
    });

    it("refuses a version that a concurrent publish superseded while it waited", async () => {
      let second: Promise<unknown> = Promise.resolve();

      await inA(async (tx) => {
        await publishAndActivateNext(tx);
        second = rejectionOf(inA((other) => activate(other, PUBLISHED_A.value)));
        await untilAppWaitsForLock(admin);
      });

      expect(String(await second)).toMatch(NOT_ACTIVATABLE);
      expect(await pointers()).toEqual(pointersAt(NEXT_A, null));
    });
  });

  it("the publication requested after an activation records that version", async () => {
    await seedVersion(admin, {
      workspaceId: WORKSPACE_A,
      id: PUBLISHED_A,
      versionNo: 1,
      status: PolicyStatuses.PUBLISHED,
    });

    await inA(async (tx) => {
      await activate(tx, PUBLISHED_A.value);
      await tx.$queryRaw`
        SELECT config_request_publication(${ConfigPublicationReasons.POLICY_PUBLISHED}::text)`;
    });

    const rows = await admin.$queryRaw<{ version: string | null }[]>`
      SELECT policy_version_id::text AS version FROM config_publications`;
    expect(rows).toEqual([{ version: PUBLISHED_A.value }]);
  });

  describe("foreign keys", () => {
    const refused: readonly [string, PolicyVersionId][] = [
      ["an unknown version", UNKNOWN],
      ["a version of another workspace", PUBLISHED_B],
    ];

    beforeEach(async () => {
      await seedActive(WORKSPACE_A, PUBLISHED_A, 1);
      await seedVersion(admin, {
        workspaceId: WORKSPACE_B,
        id: PUBLISHED_B,
        versionNo: 1,
        status: PolicyStatuses.PUBLISHED,
      });
    });

    it.each(refused)("active_policy_version_id refuses %s, even for admin", async (_label, id) => {
      await expect(setPointer(WORKSPACE_A, id)).rejects.toThrow(FOREIGN_KEY_VIOLATION);

      expect(await pointers()).toEqual(pointersAt(PUBLISHED_A, null));
    });

    it.each(refused)(
      "config_publications.policy_version_id refuses %s, even for admin",
      async (_label, id) => {
        await expect(
          admin.$executeRaw`
            INSERT INTO config_publications (id, workspace_id, config_version, policy_version_id,
                                             reason, redis_status)
            VALUES (${rowId(300)}::uuid, ${WORKSPACE_A}::uuid, 1, ${id.value}::uuid,
                    ${ConfigPublicationReasons.POLICY_PUBLISHED}, 'pending')`,
        ).rejects.toThrow(FOREIGN_KEY_VIOLATION);
      },
    );

    it("the active version cannot be deleted, even by admin", async () => {
      await expect(
        admin.$executeRaw`DELETE FROM policy_versions WHERE id = ${PUBLISHED_A.value}::uuid`,
      ).rejects.toThrow(FOREIGN_KEY_VIOLATION);

      expect(await pointers()).toEqual(pointersAt(PUBLISHED_A, null));
    });
  });

  it("is SECURITY DEFINER, owned by s4_migrator, with a pinned search_path", async () => {
    const rows = await admin.$queryRaw<unknown[]>`
      SELECT prosecdef AS definer, pg_get_userbyid(proowner)::text AS owner, proconfig AS config
      FROM pg_proc WHERE oid = ${SIGNATURE}::text::regprocedure`;

    expect(rows).toEqual([
      {
        definer: true,
        owner: "s4_migrator",
        config: ["search_path=pg_catalog, public, pg_temp"],
      },
    ]);
  });

  it("is executable by s4_app only, never by PUBLIC", async () => {
    const allowed = await admin.$queryRaw<{ role: string }[]>`
      SELECT r.rolname::text AS role FROM pg_roles AS r
      WHERE r.rolname IN ('s4_app', 's4_system', 's4_publisher', 's4_relay')
        AND has_function_privilege(r.rolname, ${SIGNATURE}::text::regprocedure, 'EXECUTE')`;
    const publicGrants = await admin.$queryRaw<unknown[]>`
      SELECT 1 FROM pg_proc AS p,
        aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) AS acl
      WHERE p.oid = ${SIGNATURE}::text::regprocedure AND acl.grantee = 0`;

    expect(allowed).toEqual([{ role: "s4_app" }]);
    expect(publicGrants).toEqual([]);
  });
});
