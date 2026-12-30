import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";
import { z } from "zod";
import { schemaFixture } from "./schemaFixture.mjs";

async function load(path, imports = {}) {
  const source = await readFile(new URL("../src/" + path + ".ts", import.meta.url), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const exports = {};
  Function("require", "exports", js)((key) => {
    if (key === "server-only") return {};
    assert.ok(Object.hasOwn(imports, key), "Unexpected dependency " + key);
    return imports[key];
  }, exports);
  return exports;
}

const profile = await load("lib/validators/profile", { zod: { z } });
const redirect = await load("lib/safeRedirect");
const { accountSetup, weeklySetups } = await load("lib/admin/onboarding", { "@/lib/validators/profile": profile });

test("display names are trimmed and support mononyms and non-Latin scripts", () => {
  for (const name of [null, {}, "", "  ", "Unnamed PROFILE", "un\u200bnamed profile", "\u034f\uFE0F", "\u3164", "\u2800", "\u{e0001}", "\u{e0172}", "\u00ad", "A\nB", "𐐀".repeat(101)]) {
    assert.equal(profile.profileNameSchema.safeParse({ full_name: name }).success, false);
    assert.equal(profile.isValidDisplayName(name), false);
  }
  for (const name of ["𐐀".repeat(100), "雪", "Jo", "مریم‌جان", "Anne-Marie O’Neil"]) {
    assert.equal(profile.profileNameSchema.parse({ full_name: "  " + name + "  " }).full_name, name);
  }
});

test("Admin distinguishes pending verification, repair, setup, completion and read failures", () => {
  assert.equal(accountSetup(null, false, false).status, "unverified");
  assert.equal(accountSetup("Unnamed profile", true, true).status, "unnamed");
  assert.equal(accountSetup("Pat", true, false).status, "started");
  assert.equal(accountSetup("Pat", true, true).status, "complete");
  assert.equal(accountSetup("Pat", true, undefined).status, "unknown");
  const verified = { createdAt: "2026-12-20", verifiedAt: "2026-12-21" };
  assert.deepEqual(weeklySetups([
    { ...verified, completedAt: "2026-12-21T12:00Z" },
    { ...verified, completedAt: "2026-12-24" },
    { ...verified, createdAt: "2026-12-01" },
    { ...verified, verifiedAt: null },
    { ...verified, verifiedAt: "2026-12-27T20:00Z" },
  ], "2026-12-19", Date.parse("2026-12-28")), [
    { week: "2026-12-21", dayTotal: 2, dayDone: 1, weekTotal: 2, weekDone: 2 },
  ]);
});

test("auth email delivery never triggers a signup push and resolves the destination once", async () => {
  const origin = "https://app.example.invalid";
  const destination = "/invite/link/fixture?from=email";
  const callback = origin + "/auth/confirm?redirect_to=" + encodeURIComponent(destination);
  for (const path of [destination, callback, origin + destination]) {
    assert.equal(redirect.getEmailDestination(path, origin), destination);
  }
  for (const invalid of ["//external.invalid", origin + "//external.invalid", "https://external.invalid", "/auth/confirm?next=/auth/confirm", "/auth/callback"]) {
    assert.equal(redirect.getEmailDestination(invalid, origin), "/app");
  }
  process.env.SEND_EMAIL_HOOK_SECRET = "test";
  process.env.RESEND_API_KEY = "test";
  process.env.EMAIL_FROM = "fixture@example.invalid";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://auth.example.invalid";
  const sent = [];
  const route = await load("app/api/auth/send-email/route", {
    "next/server": { NextResponse: Response },
    standardwebhooks: { Webhook: class { verify(raw) { return JSON.parse(raw); } } },
    "@/lib/safeRedirect": redirect,
    "@/lib/validators/profile": profile,
    "@/lib/email/signupWelcomeTemplate": { createSignupWelcomeEmail: ({ confirmationUrl, fullName }) => { assert.equal(fullName, null); return { text: confirmationUrl }; } },
    "@/lib/email/authActionTemplate": { createAuthActionEmail: ({ actionUrl }) => ({ text: actionUrl }) },
    "@/lib/email/sendEmail": { getAppBaseUrl: () => origin, getDefaultLogoUrl: () => "", sendEmail: ({ text }) => sent.push(new URL(text)) },
    "@/lib/admin-error": { notifyAdminOfError: () => assert.fail("Unexpected error") },
  });
  const native = "com.tryhomecooked.ios://auth/callback";
  for (const [type, to] of [["signup", callback], ["magiclink", callback], ["signup", native]]) {
    const response = await route.POST(new Request(origin, {
      method: "POST", headers: { "webhook-id": "fixture", "webhook-timestamp": "1", "webhook-signature": "test" },
      body: JSON.stringify({ user: { email: "fixture@example.invalid", user_metadata: { full_name: [] } }, email_data: {
        email_action_type: type, token_hash: "fixture", redirect_to: to,
      } }),
    }));
    assert.equal(response.status, 200);
  }
  assert.deepEqual(sent.map((url) => url.searchParams.get("redirect_to")), [destination, destination, native]);
  assert.equal(sent[2].pathname, "/auth/v1/verify");
});

test("worker refuses unauthenticated or unconfigured callers", async () => {
  let calls = 0;
  const { POST } = await load("app/api/internal/onboarding-push/route", {
    "node:crypto": await import("node:crypto"),
    "@/lib/push/onboarding": { drainOnboardingPushes: async () => ({ sent: ++calls }) },
  });
  const request = (token) => POST(new Request("http://localhost/", { method: "POST", headers: { authorization: "Bearer " + token } }));
  delete process.env.ONBOARDING_WORKER_SECRET;
  assert.equal((await request("undefined")).status, 401);
  process.env.ONBOARDING_WORKER_SECRET = "fixture";
  assert.equal((await request("invalid")).status, 401);
  assert.equal((await request("fixture")).status, 200);
  assert.equal(calls, 1);
});

test("committed web and native setup events reach only eligible admin devices, with targeted retries", async (t) => {
  const { db, as, user } = await schemaFixture(t);
  const actor = await user();
  const admin = await user();
  const retired = await user();
  const messages = [];
  for (const device of ["one", "two", "expired", "retired"]) {
    await db.query("insert into admin_push_subscriptions(user_id,endpoint,p256dh,auth) values ($1,$2,'fixture','fixture')",
      [device === "retired" ? retired : admin, device]);
  }
  const client = {
    auth: { admin: { getUserById: async (id) => ({ data: { user: { email_confirmed_at: "2026-01-01", email: id } } }) } },
    async rpc(method, args) {
      if (method === "claim_onboarding_pushes") return { data: (await db.query("select * from claim_onboarding_pushes($1)", [args.batch_size])).rows };
      assert.equal(method, "finish_onboarding_push");
      return { data: (await db.query("select finish_onboarding_push($1,$2,$3,$4) as finished",
        [args.target_user_id, args.target_subscription_id, args.target_lease_id, args.result])).rows[0].finished };
    },
  };
  const { drainOnboardingPushes } = await load("lib/push/onboarding", {
    "next/server": {},
    "web-push": { sendNotification: async ({ endpoint }, body) => {
      const first = !messages.some((item) => item.endpoint === endpoint);
      messages.push({ endpoint, ...JSON.parse(body) });
      if (endpoint === "two" && first) throw { statusCode: 503 };
      if (endpoint === "expired") throw { statusCode: 410 };
    } },
    "@/lib/admin": { isAdminConfigured: () => true, isAdminEmail: (email) => email === admin },
    "@/lib/supabase/service": { createServiceClient: () => client },
    "./vapid": { configureWebPush: () => true },
  });
  process.env.ONBOARDING_PUSH_ENABLED = "true";
  await drainOnboardingPushes();
  assert.equal(messages.length, 0);
  await as(actor, () => db.query("insert into recipe_books(title,owner_id,creation_token) values ('Fixture',$1,$2)", [actor, randomUUID()]));
  process.env.ONBOARDING_PUSH_ENABLED = "false";
  assert.deepEqual(await drainOnboardingPushes(), { paused: true });
  process.env.ONBOARDING_PUSH_ENABLED = "true";
  assert.deepEqual(await drainOnboardingPushes(), { sent: 1, retry: 1, expired: 1, failed: 1 });
  await db.exec("update onboarding_push_deliveries set next_attempt_at=now() where status='pending'");
  await Promise.all([drainOnboardingPushes(), drainOnboardingPushes()]);
  assert.deepEqual(messages.map((m) => m.endpoint).sort(), ["expired", "one", "two", "two"]);
  assert.equal(new Set(messages.map((m) => m.tag)).size, 1);
  for (const message of messages) {
    assert.equal(message.url, "/app/admin/users/" + actor);
    assert.equal(message.body, "A new member finished setup.");
  }
});
