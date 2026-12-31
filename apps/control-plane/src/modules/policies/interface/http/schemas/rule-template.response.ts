import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { RULE_ACTION_VALUES } from "../../../domain/enums/rule-action.enum.ts";
import { TEMPLATE_CATEGORY_VALUES } from "../../../domain/enums/template-category.enum.ts";
import { TEMPLATE_PARAMETER_TYPE_VALUES } from "../../../domain/enums/template-parameter-type.enum.ts";

export interface IRuleTemplateParameterResponse {
  name: string;
  type: string;
  default: string | number | null;
}

export interface IRuleTemplateResponse {
  id: string;
  key: string;
  templateVersion: number;
  category: string;
  name: string;
  description: string;
  expressionTemplate: string;
  parameters: IRuleTemplateParameterResponse[];
  defaultAction: string;
}

@ApiSchema({ name: "RuleTemplateParameterResponse" })
export class RuleTemplateParameterResponseDoc implements IRuleTemplateParameterResponse {
  @ApiProperty({ type: String })
  name!: string;

  @ApiProperty({ type: String, enum: TEMPLATE_PARAMETER_TYPE_VALUES })
  type!: string;

  // Nest needs a type here; with Array it writes only the anyOf into the document.
  @ApiProperty({
    type: Array,
    anyOf: [{ type: "string", nullable: true }, { type: "number" }],
    description: "Null: the person has to give a value.",
  })
  default!: string | number | null;
}

@ApiSchema({ name: "RuleTemplateResponse" })
export class RuleTemplateResponseDoc implements IRuleTemplateResponse {
  @ApiProperty({ type: String, pattern: "^tpl_[0-9a-f-]{36}$" })
  id!: string;

  @ApiProperty({ type: String })
  key!: string;

  @ApiProperty({ type: "integer" })
  templateVersion!: number;

  @ApiProperty({ type: String, enum: TEMPLATE_CATEGORY_VALUES })
  category!: string;

  @ApiProperty({ type: String })
  name!: string;

  @ApiProperty({ type: String })
  description!: string;

  @ApiProperty({ type: String, description: "A CEL expression with places for the parameters." })
  expressionTemplate!: string;

  @ApiProperty({ type: [RuleTemplateParameterResponseDoc] })
  parameters!: RuleTemplateParameterResponseDoc[];

  @ApiProperty({ type: String, enum: RULE_ACTION_VALUES })
  defaultAction!: string;
}
