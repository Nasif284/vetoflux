import { randomBytes } from "node:crypto";

export function newRandomPassword(): string {
  return randomBytes(32).toString("hex");
}
