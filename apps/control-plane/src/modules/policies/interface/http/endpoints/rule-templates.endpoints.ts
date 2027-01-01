import { HttpStatus } from "@nestjs/common";
import { ErrorCodes } from "@vetoflux/errors";
import {
  Access,
  type EndpointOptions,
} from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { PoliciesMessages } from "../messages/policies.messages.ts";
import { ListRuleTemplatesRequest } from "../schemas/list-rule-templates.request.ts";
import { RuleTemplateResponseDoc } from "../schemas/rule-template.response.ts";

export const RuleTemplatesEndpoints = {
  list: {
    access: Access.USER,
    status: HttpStatus.OK,
    message: PoliciesMessages.TEMPLATES_RETRIEVED,
    query: ListRuleTemplatesRequest,
    response: RuleTemplateResponseDoc,
    list: true,
    errors: [ErrorCodes.VALIDATION_FAILED],
  },
} as const satisfies Record<string, EndpointOptions>;
