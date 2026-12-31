/** The plain JSON value behind the description hash. */
export interface IDescriptionPart {
  description: string | null;
  title: string | null;
}

/** The plain JSON value behind the schema hash: every field but name, title, description, _meta. */
export type SchemaPart = Readonly<Record<string, unknown>>;

// Security: every other field is hashed, so a field we do not know cannot change unseen.
const FIELDS_OUTSIDE_SCHEMA_PART: ReadonlySet<string> = new Set([
  "name",
  "title",
  "description",
  "_meta",
]);

export function schemaPartOf(definition: Readonly<Record<string, unknown>>): SchemaPart {
  const hashed = Object.entries(definition).filter(
    ([field]) => !FIELDS_OUTSIDE_SCHEMA_PART.has(field),
  );
  return { annotations: null, outputSchema: null, ...Object.fromEntries(hashed) };
}
