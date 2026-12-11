import { PrismaClient as SqliteClient } from "@/generated/sqlite/client";

declare global {
  // eslint-disable-next-line no-var
  var prisma: SqliteClient | undefined;
}

function createClient(): SqliteClient {
  return new SqliteClient({
    datasourceUrl: process.env.DATABASE_URL ?? "file:./main.db"
  });
}

export const db = global.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") {
  global.prisma = db;
}
