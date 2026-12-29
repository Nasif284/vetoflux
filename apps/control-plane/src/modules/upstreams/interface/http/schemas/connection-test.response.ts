import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { UPSTREAM_TRANSPORT_VALUES } from "../../../domain/enums/upstream-transport.enum.ts";

export interface IConnectionTestResponse {
  reachable: true;
  toolCount: number;
  durationMs: number;
  transport: string;
}

@ApiSchema({ name: "ConnectionTestResponse" })
export class ConnectionTestResponseDoc implements IConnectionTestResponse {
  @ApiProperty({ type: Boolean, enum: [true], description: "A failed test answers 422 instead." })
  reachable!: true;

  @ApiProperty({ type: "integer", minimum: 0, maximum: 1000 })
  toolCount!: number;

  @ApiProperty({ type: "integer", minimum: 0 })
  durationMs!: number;

  @ApiProperty({ type: String, enum: UPSTREAM_TRANSPORT_VALUES })
  transport!: string;
}
