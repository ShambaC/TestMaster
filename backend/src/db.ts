import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client.ts";

// Remote databases (Neon) add a network round trip to every query, so the 5 s default transaction timeout
// is too tight for big writes such as saving or importing a long test.
export const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
  transactionOptions: { timeout: 30_000, maxWait: 10_000 },
});
