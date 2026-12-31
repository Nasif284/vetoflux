import { ErrorRules } from "@vetoflux/errors";
import { RuleActions, type RuleAction } from "../enums/rule-action.enum.ts";
import { PoliciesErrors } from "../errors/policies.errors.ts";
import { blockProblem, lineProblem } from "../services/rule-text.ts";
import { AgentMessage } from "../value-objects/agent-message.value-object.ts";
import { ApprovalRoute } from "../value-objects/approval-route.value-object.ts";
import { RuleExpression } from "../value-objects/rule-expression.value-object.ts";
import { RuleKey } from "../value-objects/rule-key.value-object.ts";
import { RuleTemplateId } from "../value-objects/rule-template-id.value-object.ts";

const MAX_NAME_CODE_POINTS = 100;
const MAX_DESCRIPTION_CODE_POINTS = 1000;
const MAX_PRIORITY = 10_000;

export interface ICreatePolicyRuleInput {
  id: string;
  ruleKey: string;
  name: string;
  description?: string;
  priority: number;
  expression: string;
  action: RuleAction;
  approvalRoute?: string;
  agentMessage?: string;
  templateId?: string;
  isEnabled: boolean;
}

interface IPolicyRuleState {
  id: string;
  key: RuleKey;
  name: string;
  description: string | null;
  priority: number;
  expression: RuleExpression;
  action: RuleAction;
  approvalRoute: ApprovalRoute | null;
  agentMessage: AgentMessage | null;
  templateId: RuleTemplateId | null;
  isEnabled: boolean;
}

function checkedName(raw: string, field: string): string {
  const problem = lineProblem(raw, MAX_NAME_CODE_POINTS);
  if (problem !== null) {
    throw PoliciesErrors.ruleInvalid(field, problem);
  }
  return raw;
}

function checkedDescription(raw: string | undefined, field: string): string | null {
  if (raw === undefined) {
    return null;
  }
  const problem = blockProblem(raw, MAX_DESCRIPTION_CODE_POINTS);
  if (problem !== null) {
    throw PoliciesErrors.ruleInvalid(field, problem);
  }
  return raw;
}

function checkedPriority(raw: number, field: string): number {
  if (!Number.isInteger(raw) || raw < 0 || raw > MAX_PRIORITY) {
    throw PoliciesErrors.ruleInvalid(field, ErrorRules.RANGE);
  }
  return raw;
}

function checkedRoute(
  action: RuleAction,
  raw: string | undefined,
  field: string,
): ApprovalRoute | null {
  if (action === RuleActions.REQUIRE_APPROVAL) {
    if (raw === undefined) {
      throw PoliciesErrors.ruleInvalid(field, ErrorRules.REQUIRED);
    }
    return ApprovalRoute.create(raw, field);
  }
  if (raw !== undefined) {
    throw PoliciesErrors.ruleInvalid(field, ErrorRules.NOT_ALLOWED);
  }
  return null;
}

/** One rule. It never changes: an edit of the draft replaces its rules. */
export class PolicyRule {
  readonly #state: IPolicyRuleState;

  private constructor(state: IPolicyRuleState) {
    this.#state = state;
  }

  /** `path` is the rule's place in the request, such as `rules.3`; errors name it. */
  static create(input: ICreatePolicyRuleInput, path?: string): PolicyRule {
    const at = (field: string): string => (path === undefined ? field : `${path}.${field}`);
    const { agentMessage, templateId } = input;
    return new PolicyRule({
      id: input.id,
      key: RuleKey.create(input.ruleKey, at("ruleKey")),
      name: checkedName(input.name, at("name")),
      description: checkedDescription(input.description, at("description")),
      priority: checkedPriority(input.priority, at("priority")),
      expression: RuleExpression.create(input.expression, at("expression")),
      action: input.action,
      approvalRoute: checkedRoute(input.action, input.approvalRoute, at("approvalRoute")),
      agentMessage:
        agentMessage === undefined ? null : AgentMessage.create(agentMessage, at("agentMessage")),
      templateId:
        templateId === undefined ? null : RuleTemplateId.create(templateId, at("templateId")),
      isEnabled: input.isEnabled,
    });
  }

  get id(): string {
    return this.#state.id;
  }

  get key(): RuleKey {
    return this.#state.key;
  }

  get name(): string {
    return this.#state.name;
  }

  get description(): string | null {
    return this.#state.description;
  }

  get priority(): number {
    return this.#state.priority;
  }

  get expression(): RuleExpression {
    return this.#state.expression;
  }

  get action(): RuleAction {
    return this.#state.action;
  }

  get approvalRoute(): ApprovalRoute | null {
    return this.#state.approvalRoute;
  }

  get agentMessage(): AgentMessage | null {
    return this.#state.agentMessage;
  }

  get templateId(): RuleTemplateId | null {
    return this.#state.templateId;
  }

  get isEnabled(): boolean {
    return this.#state.isEnabled;
  }

  copyAs(id: string): PolicyRule {
    return new PolicyRule({ ...this.#state, id });
  }

  /** Compares everything but the id. */
  hasSameContent(other: PolicyRule): boolean {
    return (
      this.key.equals(other.key) &&
      this.name === other.name &&
      this.description === other.description &&
      this.priority === other.priority &&
      this.expression.equals(other.expression) &&
      this.action === other.action &&
      this.approvalRoute?.value === other.approvalRoute?.value &&
      this.agentMessage?.value === other.agentMessage?.value &&
      this.templateId?.value === other.templateId?.value &&
      this.isEnabled === other.isEnabled
    );
  }
}
