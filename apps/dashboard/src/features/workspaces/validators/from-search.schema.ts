import { z } from "zod";

export const fromSearchSchema = z.object({
  from: z.string().optional(),
});

export type FromSearch = z.infer<typeof fromSearchSchema>;

export function parseFromSearch(search: string): string | undefined {
  const params = new URLSearchParams(search);
  const parsed = fromSearchSchema.safeParse({
    from: params.get("from") ?? undefined,
  });
  return parsed.success ? parsed.data.from : undefined;
}
