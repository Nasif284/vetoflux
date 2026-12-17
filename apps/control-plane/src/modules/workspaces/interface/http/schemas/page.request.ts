import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsOptional, IsString, Matches } from "class-validator";

export class PageRequest {
  @ApiPropertyOptional({
    type: String,
    pattern: "^[0-9]{1,5}$",
    description: "Page number, 1–10000; default 1.",
  })
  @IsOptional()
  @IsString()
  @Matches(/^[0-9]{1,5}$/)
  page?: string;

  @ApiPropertyOptional({
    type: String,
    pattern: "^[0-9]{1,3}$",
    description: "Page size, 1–100; default 50.",
  })
  @IsOptional()
  @IsString()
  @Matches(/^[0-9]{1,3}$/)
  limit?: string;
}

export function paginationOf(query: PageRequest): { page?: number; limit?: number } {
  return {
    ...(query.page === undefined ? {} : { page: Number(query.page) }),
    ...(query.limit === undefined ? {} : { limit: Number(query.limit) }),
  };
}
