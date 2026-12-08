import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema",
  migrations: { path: "prisma/migrations" },
  datasource: {
    // Security: only DATABASE_URL and no .env file, so a migration runs against exactly the URL
    // its caller set (the migrator login), never a database left in the developer's shell setup.
    url: process.env["DATABASE_URL"],
  },
});
