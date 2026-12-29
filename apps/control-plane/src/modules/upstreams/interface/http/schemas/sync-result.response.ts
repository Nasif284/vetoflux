import { ApiProperty, ApiSchema } from "@nestjs/swagger";

export interface ISyncResultResponse {
  added: number;
  changed: number;
  removed: number;
  restored: number;
  unchanged: number;
  held: number;
  toolCount: number;
  durationMs: number;
  syncedAt: string;
}

@ApiSchema({ name: "SyncResultResponse" })
export class SyncResultResponseDoc implements ISyncResultResponse {
  @ApiProperty({ type: "integer", minimum: 0 })
  added!: number;

  @ApiProperty({
    type: "integer",
    minimum: 0,
    description: "Includes tools that returned to their approved definition.",
  })
  changed!: number;

  @ApiProperty({ type: "integer", minimum: 0 })
  removed!: number;

  @ApiProperty({ type: "integer", minimum: 0 })
  restored!: number;

  @ApiProperty({ type: "integer", minimum: 0 })
  unchanged!: number;

  @ApiProperty({
    type: "integer",
    minimum: 0,
    description: "Every listed tool that waits for a review now, not only those this sync held.",
  })
  held!: number;

  @ApiProperty({ type: "integer", minimum: 0, maximum: 1000 })
  toolCount!: number;

  @ApiProperty({ type: "integer", minimum: 0, description: "Time the upstream took to answer." })
  durationMs!: number;

  @ApiProperty({ type: String, format: "date-time" })
  syncedAt!: string;
}
