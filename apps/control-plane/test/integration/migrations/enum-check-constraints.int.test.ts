import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { AGENT_ENVIRONMENT_VALUES } from "../../../src/modules/agents/domain/enums/agent-environment.enum.ts";
import { AGENT_KEY_MODE_VALUES } from "../../../src/modules/agents/domain/enums/agent-key-mode.enum.ts";
import { AGENT_STATUS_VALUES } from "../../../src/modules/agents/domain/enums/agent-status.enum.ts";
import { KEY_REVOKE_REASON_VALUES } from "../../../src/modules/agents/domain/enums/key-revoke-reason.enum.ts";
import { TOOL_SCOPE_VALUES } from "../../../src/modules/agents/domain/enums/tool-scope.enum.ts";
import { PUBLICATION_ERROR_VALUES } from "../../../src/modules/config-publish/domain/enums/publication-error.enum.ts";
import { PUBLICATION_STATUS_VALUES } from "../../../src/modules/config-publish/domain/enums/publication-status.enum.ts";
import { EMAIL_FAILURE_CATEGORY_VALUES } from "../../../src/modules/email-delivery/domain/enums/email-failure-category.enum.ts";
import { RELAY_FAILURE_REASON_VALUES } from "../../../src/modules/event-relay/domain/enums/relay-failure-reason.enum.ts";
import { ACTION_TOKEN_PURPOSE_VALUES } from "../../../src/modules/identity/domain/enums/action-token-purpose.enum.ts";
import { EXTERNAL_LOGIN_PROVIDER_VALUES } from "../../../src/modules/identity/domain/enums/external-login-provider.enum.ts";
import { POLICY_STATUS_VALUES } from "../../../src/modules/policies/domain/enums/policy-status.enum.ts";
import { RULE_ACTION_VALUES } from "../../../src/modules/policies/domain/enums/rule-action.enum.ts";
import { TEMPLATE_CATEGORY_VALUES } from "../../../src/modules/policies/domain/enums/template-category.enum.ts";
import { AUDIT_RETENTION_CLASS_VALUES } from "../../../src/modules/workspaces/domain/enums/audit-retention-class.enum.ts";
import { FAIL_MODE_VALUES } from "../../../src/modules/workspaces/domain/enums/fail-mode.enum.ts";
import { INVITE_ROLE_VALUES } from "../../../src/modules/workspaces/domain/enums/invite-role.enum.ts";
import { ROLE_VALUES } from "../../../src/modules/workspaces/domain/enums/role.enum.ts";
import { WORKSPACE_STATUS_VALUES } from "../../../src/modules/workspaces/domain/enums/workspace-status.enum.ts";
import { AUTH_TYPE_VALUES } from "../../../src/modules/upstreams/domain/enums/auth-type.enum.ts";
import { LLM_PROVIDER_VALUES } from "../../../src/modules/upstreams/domain/enums/llm-provider.enum.ts";
import { LABEL_SOURCE_VALUES } from "../../../src/modules/upstreams/domain/enums/label-source.enum.ts";
import { TOOL_FINGERPRINT_STATUS_VALUES } from "../../../src/modules/upstreams/domain/enums/tool-fingerprint-status.enum.ts";
import { TOOL_STATUS_VALUES } from "../../../src/modules/upstreams/domain/enums/tool-status.enum.ts";
import { UPSTREAM_KIND_VALUES } from "../../../src/modules/upstreams/domain/enums/upstream-kind.enum.ts";
import { UPSTREAM_STATUS_VALUES } from "../../../src/modules/upstreams/domain/enums/upstream-status.enum.ts";
import { UPSTREAM_TRANSPORT_VALUES } from "../../../src/modules/upstreams/domain/enums/upstream-transport.enum.ts";
import { CONFIG_PUBLICATION_REASON_VALUES } from "../../../src/shared/domain/enums/config-publication-reasons.enum.ts";
import { EMAIL_TEMPLATE_VALUES } from "../../../src/shared/domain/enums/email-template.enum.ts";
import { OUTBOUND_EMAIL_STATUS_VALUES } from "../../../src/shared/domain/enums/outbound-email-status.enum.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";

const CONSTRAINTS: readonly { name: string; values: readonly string[] }[] = [
  { name: "ck_memberships__role", values: ROLE_VALUES },
  { name: "ck_invites__role", values: INVITE_ROLE_VALUES },
  { name: "ck_workspaces__status", values: WORKSPACE_STATUS_VALUES },
  { name: "ck_workspaces__fail_mode_write_tools", values: FAIL_MODE_VALUES },
  { name: "ck_workspaces__fail_mode_read_tools", values: FAIL_MODE_VALUES },
  { name: "ck_workspaces__audit_retention_class", values: AUDIT_RETENTION_CLASS_VALUES },
  { name: "ck_user_external_logins__provider", values: EXTERNAL_LOGIN_PROVIDER_VALUES },
  { name: "ck_user_action_tokens__purpose", values: ACTION_TOKEN_PURPOSE_VALUES },
  { name: "ck_email_outbox__template", values: EMAIL_TEMPLATE_VALUES },
  { name: "ck_email_outbox__status", values: OUTBOUND_EMAIL_STATUS_VALUES },
  { name: "ck_email_outbox__last_error", values: EMAIL_FAILURE_CATEGORY_VALUES },
  { name: "ck_upstreams__kind", values: UPSTREAM_KIND_VALUES },
  { name: "ck_upstreams__provider", values: LLM_PROVIDER_VALUES },
  { name: "ck_upstreams__transport", values: UPSTREAM_TRANSPORT_VALUES },
  { name: "ck_upstreams__auth_type", values: AUTH_TYPE_VALUES },
  { name: "ck_upstreams__status", values: UPSTREAM_STATUS_VALUES },
  { name: "ck_agents__environment", values: AGENT_ENVIRONMENT_VALUES },
  { name: "ck_agents__status", values: AGENT_STATUS_VALUES },
  { name: "ck_agent_keys__mode", values: AGENT_KEY_MODE_VALUES },
  { name: "ck_agent_keys__revoke_reason", values: KEY_REVOKE_REASON_VALUES },
  { name: "ck_agent_grants__tool_scope", values: TOOL_SCOPE_VALUES },
  { name: "ck_config_publications__reason", values: CONFIG_PUBLICATION_REASON_VALUES },
  { name: "ck_config_publications__redis_status", values: PUBLICATION_STATUS_VALUES },
  { name: "ck_config_publications__error", values: PUBLICATION_ERROR_VALUES },
  { name: "ck_tools__status", values: TOOL_STATUS_VALUES },
  { name: "ck_tools__label_source", values: LABEL_SOURCE_VALUES },
  { name: "ck_tool_fingerprints__status", values: TOOL_FINGERPRINT_STATUS_VALUES },
  { name: "ck_policy_versions__status", values: POLICY_STATUS_VALUES },
  { name: "ck_policy_rules__action", values: RULE_ACTION_VALUES },
  { name: "ck_rule_templates__category", values: TEMPLATE_CATEGORY_VALUES },
  { name: "ck_rule_templates__default_action", values: RULE_ACTION_VALUES },
  { name: "ck_outbox_events__last_error", values: RELAY_FAILURE_REASON_VALUES },
];

interface IDefinitionRow {
  definition: string;
}

function listedValues(definition: string): string[] {
  return [...definition.matchAll(/'((?:[^']|'')*)'::text/g)].map((match) =>
    (match[1] ?? "").replaceAll("''", "'"),
  );
}

function sorted(values: readonly string[]): string[] {
  return [...values].sort();
}

describe("CHECK constraints list exactly the values of their domain enums", () => {
  const { adminUrl } = inject("postgres");
  let admin: PrismaClient;

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
  });

  afterAll(async () => {
    await admin.$disconnect();
  });

  async function valuesOf(constraint: string): Promise<string[]> {
    const rows = await admin.$queryRaw<IDefinitionRow[]>`
      SELECT pg_get_constraintdef(oid) AS definition
      FROM pg_constraint
      WHERE conname = ${constraint} AND contype = 'c'`;
    const row = rows[0];
    if (rows.length !== 1 || row === undefined) {
      throw new Error(
        `expected one CHECK constraint named ${constraint}, found ${String(rows.length)}`,
      );
    }
    return listedValues(row.definition);
  }

  it.each(CONSTRAINTS)("$name matches its enum", async ({ name, values }) => {
    expect(sorted(await valuesOf(name))).toStrictEqual(sorted(values));
  });

  it("reads quoted values from a printed constraint, so an empty list cannot pass by accident", () => {
    const printed = "CHECK ((role = ANY (ARRAY['owner'::text, 'it''s'::text])))";

    expect(listedValues(printed)).toStrictEqual(["owner", "it's"]);
  });
});
