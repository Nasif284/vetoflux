import { z } from "zod";

export const inviteTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{1,43}$/);
