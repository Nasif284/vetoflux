import { ApiPropertyOptional } from "@nestjs/swagger";
import { PageRequest } from "../../../../../shared/interface/http/schemas/page.request.ts";

export class ListToolFingerprintsRequest extends PageRequest {
  @ApiPropertyOptional({
    type: String,
    pattern: "^[0-9]{1,3}$",
    description: "Page size, 1–20; default 20.",
  })
  declare limit?: string;
}
