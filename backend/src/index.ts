import { app } from "./app.ts";
import { scheduleAssetCleanup } from "./lib/assets.ts";

const prod = process.env.NODE_ENV === "production";
/** Misconfiguration is fatal in production, a warning in dev. */
const problem = (msg: string) => {
  if (prod) throw new Error(msg);
  console.warn(`WARNING: ${msg}`);
};

if ((process.env.JWT_SECRET?.length ?? 0) < 32) problem("JWT_SECRET must be at least 32 random characters");
if (!process.env.SECRETS_KEY) console.warn(`${prod ? "WARNING (production)" : "WARNING"}: SECRETS_KEY is not set; saving AI API keys will fail`);

if (process.env.ADMIN_EMAIL || process.env.ADMIN_PASSWORD) console.warn("WARNING: ADMIN_EMAIL/ADMIN_PASSWORD are no longer used; remove them from your env file. The first admin is created on the website.");

const port = Number(process.env.PORT ?? 4000);
app.listen(port, () => console.log(`API on http://localhost:${port}`));
scheduleAssetCleanup();
