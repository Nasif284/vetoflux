import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsOptional, IsString, Matches, MaxLength } from "class-validator";

// `?limit=50&cursor=…`; query values are strings, so `limit` is checked as digits here.
export class PageRequest {
  @ApiPropertyOptional({
    type: String,
    pattern: "^[0-9]{1,3}$",
    description: "Page size, 1–100; default 50.",
  })
  @IsOptional()
  @IsString()
  @Matches(/^[0-9]{1,3}$/)
  limit?: string;

  // decodeCursor checks the content.
  @ApiPropertyOptional({
    type: String,
    maxLength: 64,
    description: "`next_cursor` of the previous page.",
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  cursor?: string;
}
