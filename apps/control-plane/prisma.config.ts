// Prisma CLI settings for S4 (spec s4-sign-in step 18).
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    // Migrations run as s4_migrator, the login that owns the tables. The running service
    // connects as s4_app instead, which owns nothing and so cannot switch off row-level
    // security. Read here, not with Prisma's env(), so commands that need no database
    // (generate, validate) work without it; migrate commands fail if it is missing.
    url: process.env["S4_MIGRATOR_DATABASE_URL"],
  },
});
