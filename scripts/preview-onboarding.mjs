// Keep the public build and the server on the same loopback-only credentials.
// Misconfigured public keys could otherwise send client requests to a live project.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";

const env = { ...process.env };
const example = await readFile(new URL("../.env.local.example", import.meta.url), "utf8");
for (const [, key] of example.matchAll(/^([A-Z][A-Z0-9_]+)=/gm)) env[key] = "";
Object.assign(env, {
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:3102",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "smoke-anon-key", SUPABASE_SERVICE_ROLE_KEY: "smoke-server-key",
  ADMIN_EMAILS: "admin@example.invalid", NEXT_PUBLIC_SITE_URL: "http://127.0.0.1:3100",
  NEXT_PUBLIC_VERCEL_ENV: "development", NEXT_PUBLIC_GA_MEASUREMENT_ID: "", NEXT_TELEMETRY_DISABLED: "1",
  ONBOARDING_PUSH_ENABLED: "false", ONBOARDING_PREVIEW: "1", APPLE_IAP_ENVIRONMENT: "",
  OPENAI_API_KEY: "", STRIPE_SECRET_KEY: "", NEXT_PUBLIC_APP_STORE_URL: "",
});
const next = "node_modules/next/dist/bin/next";
const children = new Set();
function start(...args) {
  const child = spawn(process.execPath, args, { stdio: "inherit", env });
  children.add(child);
  child.on("exit", () => children.delete(child));
  return child;
}
function stop() {
  for (const child of children) child.kill("SIGTERM");
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
try {
  const [result] = await once(start(next, "build", "--webpack"), "exit");
  if (result !== 0) throw Error("Preview build did not finish.");
  const fixture = start("tests/browser/fixtures/cookbook-supabase.mjs");
  const app = start(next, "start", "--hostname", "127.0.0.1", "--port", "3100");
  console.log("Local onboarding scenarios at http://127.0.0.1:3102/preview");
  const [code] = await Promise.race([once(fixture, "exit"), once(app, "exit")]);
  process.exitCode = code ?? 0;
} finally {
  stop();
}
