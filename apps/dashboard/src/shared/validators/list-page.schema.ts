import { z } from "zod";

export const listPageSchema = z.coerce.number().int().min(1).max(10000);

export function parseListPage(raw: string | null): number {
  if (raw === null || !/^\d+$/.test(raw)) {
    return 1;
  }
  const parsed = listPageSchema.safeParse(raw);
  return parsed.success ? parsed.data : 1;
}
