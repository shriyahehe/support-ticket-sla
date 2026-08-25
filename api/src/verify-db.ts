import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main(): Promise<void> {
  await prisma.$queryRaw`SELECT 1`;
  console.log("Database connection verified.");
}

main()
  .catch((error: unknown) => {
    console.error("Database connection failed.", error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
