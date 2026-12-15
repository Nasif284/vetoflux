import type { Type } from "@nestjs/common";
import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import type { PageMeta } from "./api-response.ts";

@ApiSchema({ name: "PageMeta" })
export class PageMetaDoc implements PageMeta {
  @ApiProperty({ type: Number, minimum: 1 })
  page!: number;

  @ApiProperty({ type: Number, minimum: 1 })
  limit!: number;

  @ApiProperty({ type: Number, minimum: 0 })
  totalItems!: number;

  @ApiProperty({ type: Number, minimum: 0 })
  totalPages!: number;
}

@ApiSchema({ name: "MessageResponse" })
export class MessageResponseDoc {
  @ApiProperty({ type: Number, description: "The HTTP status, repeated in the body." })
  statusCode!: number;

  @ApiProperty({ type: String })
  message!: string;
}

// One class per response type, so each envelope is a named schema in openapi.json.
const envelopes = new Map<string, Type>();

// `WorkspaceResponseDoc` is documented as `WorkspaceResponse`, so its envelope is named after it.
function schemaNameOf(doc: Type): string {
  return doc.name.endsWith("Doc") ? doc.name.slice(0, -"Doc".length) : doc.name;
}

function defineEnvelope(name: string, properties: (prototype: object) => void): Type {
  const existing = envelopes.get(name);
  if (existing !== undefined) {
    return existing;
  }
  class Envelope extends MessageResponseDoc {}
  Object.defineProperty(Envelope, "name", { value: name });
  ApiSchema({ name })(Envelope);
  properties(Envelope.prototype);
  envelopes.set(name, Envelope);
  return Envelope;
}

/** `{ statusCode, message, data }` around one `doc`. */
export function envelopeDocOf(doc: Type): Type {
  return defineEnvelope(`${schemaNameOf(doc)}Envelope`, (prototype) => {
    ApiProperty({ type: doc })(prototype, "data");
  });
}

/** `{ statusCode, message, data: doc[], meta }` for a list route. */
export function pageEnvelopeDocOf(doc: Type): Type {
  return defineEnvelope(`${schemaNameOf(doc)}Page`, (prototype) => {
    ApiProperty({ type: [doc] })(prototype, "data");
    ApiProperty({ type: PageMetaDoc })(prototype, "meta");
  });
}
