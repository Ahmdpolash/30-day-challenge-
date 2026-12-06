import crypto from "crypto";
import { PrismaClient } from "@prisma/client";

const pin = process.argv[2]?.trim();
if (!pin || !/^\d{4}$/.test(pin)) {
  console.error("Usage: node prisma/set-pin.mjs <4-digit-pin>");
  process.exit(1);
}

const prisma = new PrismaClient();

async function main() {
  const pinSalt = crypto.randomBytes(16).toString("hex");
  const pinHash = crypto.scryptSync(pin, pinSalt, 64).toString("hex");
  const offlineSalt = crypto.randomBytes(16).toString("hex");
  const offlineHash = crypto
    .createHash("sha256")
    .update(`${offlineSalt}:${pin}`)
    .digest("hex");

  await prisma.appSecurity.upsert({
    where: { id: "default" },
    create: {
      id: "default",
      pinSalt,
      pinHash,
      offlineSalt,
      offlineHash,
      sessionHours: 2.5,
    },
    update: {
      pinSalt,
      pinHash,
      offlineSalt,
      offlineHash,
      sessionHours: 2.5,
    },
  });

  console.log("PIN hash updated securely in PostgreSQL (2.5h auto-lock).");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

