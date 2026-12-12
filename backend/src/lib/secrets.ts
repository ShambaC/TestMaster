import crypto from "node:crypto";

// AES-256-GCM with a key that lives only in the environment (SECRETS_KEY), never in the database,
// so a database dump or leaked backup does not reveal stored API keys.
const PREFIX = "enc:v1:";

function key(): Buffer {
  const raw = process.env.SECRETS_KEY?.trim();
  if (!raw) throw new Error("SECRETS_KEY is not set. Generate one with: node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\"");
  const k = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
  if (k.length !== 32) throw new Error("SECRETS_KEY must be 32 bytes (64 hex chars or base64)");
  return k;
}

export const secretsReady = () => {
  try {
    key();
    return true;
  } catch {
    return false;
  }
};

export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return PREFIX + [iv, c.getAuthTag(), ct].map((b) => b.toString("base64")).join(":");
}

export const isEncrypted = (v: string) => v.startsWith(PREFIX);

export function decrypt(stored: string): string {
  if (!isEncrypted(stored)) throw new Error("Value is not encrypted");
  const [iv, tag, ct] = stored.slice(PREFIX.length).split(":").map((s) => Buffer.from(s, "base64"));
  const d = crypto.createDecipheriv("aes-256-gcm", key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]).toString("utf8");
}
