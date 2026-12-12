import bcrypt from "bcryptjs";
import { prisma } from "./db.ts";
import { app } from "./app.ts";

const prod = process.env.NODE_ENV === "production";
/** Misconfiguration is fatal in production, a warning in dev. */
const problem = (msg: string) => {
  if (prod) throw new Error(msg);
  console.warn(`WARNING: ${msg}`);
};

if ((process.env.JWT_SECRET?.length ?? 0) < 32) problem("JWT_SECRET must be at least 32 random characters");
if (!process.env.SECRETS_KEY) console.warn(`${prod ? "WARNING (production)" : "WARNING"}: SECRETS_KEY is not set; saving AI API keys will fail`);

async function ensureAdmin() {
  const { ADMIN_EMAIL: email, ADMIN_PASSWORD: password } = process.env;
  if (!email || !password) return console.warn("ADMIN_EMAIL/ADMIN_PASSWORD not set: no admin account created");
  if (password.length < 12) problem("ADMIN_PASSWORD must be at least 12 characters");
  const passwordHash = await bcrypt.hash(password, 12);
  await prisma.user.upsert({
    where: { email: email.trim().toLowerCase() },
    update: { role: "ADMIN", passwordHash },
    create: { email: email.trim().toLowerCase(), name: "Admin", role: "ADMIN", passwordHash },
  });
}

const port = Number(process.env.PORT ?? 4000);
await ensureAdmin();
app.listen(port, () => console.log(`API on http://localhost:${port}`));
