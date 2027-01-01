import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsIn, IsOptional } from "class-validator";
import { PageRequest } from "../../../../../shared/interface/http/schemas/page.request.ts";
import {
  TEMPLATE_CATEGORY_VALUES,
  type TemplateCategory,
} from "../../../domain/enums/template-category.enum.ts";

export class ListRuleTemplatesRequest extends PageRequest {
  @ApiPropertyOptional({ type: String, enum: TEMPLATE_CATEGORY_VALUES })
  @IsOptional()
  @IsIn(TEMPLATE_CATEGORY_VALUES)
  category?: TemplateCategory;
}
