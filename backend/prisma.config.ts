try { process.loadEnvFile(); } catch {} // no .env in production; vars come from the host
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // not env(): that throws when DATABASE_URL is unset, and `prisma generate` at build time does not need it
  datasource: { url: process.env.DATABASE_URL ?? "" },
});
