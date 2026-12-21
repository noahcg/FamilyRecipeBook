import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/lib/apple-plus.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const product = "com.tryhomecooked.ios.plus.annual";
const original = "test-original";
const owner = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const payload = Buffer.from(JSON.stringify({ environment: "Sandbox" })).toString("base64url");
const jws = `header.${payload}.signature`;

function fixture({ signedUser, boundUser, environment = "Sandbox" } = {}) {
  const calls = [];
  const transaction = { originalTransactionId: original, productId: product, appAccountToken: signedUser, transactionId: "latest", expiresDate: Date.now() + 100000 };
  class Verifier {
    async verifyAndDecodeTransaction() { return transaction; }
    async verifyAndDecodeRenewalInfo() { return { originalTransactionId: original, autoRenewStatus: 1 }; }
    async verifyAndDecodeNotification() { return { data: { signedTransactionInfo: jws } }; }
  }
  class Client {
    async getAllSubscriptionStatuses() {
      return { data: [{ lastTransactions: [{ originalTransactionId: original, signedTransactionInfo: jws, signedRenewalInfo: jws, status: 1 }] }] };
    }
  }
  const admin = {
    from(table) {
      return { select() { return this; }, eq() { return this; }, async maybeSingle() {
        return { data: table === "apple_plus_subscriptions" ? (boundUser ? { user_id: boundUser } : null) : { user_id: owner } };
      } };
    },
    async rpc(name, values) { calls.push([name, values]); return {}; },
  };
  const exports = {};
  new Function("require", "exports", "process", compiled)(name => {
    if (name === "server-only") return {};
    if (name === "@/lib/supabase/service") return { createServiceClient: () => admin };
    if (name === "@apple/app-store-server-library") return {
      AppStoreServerAPIClient: Client, SignedDataVerifier: Verifier,
      Environment: { SANDBOX: "Sandbox", PRODUCTION: "Production" }, Status: { REVOKED: 5, BILLING_GRACE_PERIOD: 4 },
    };
    throw Error(name);
  }, exports, { env: {
    APPLE_IAP_ENVIRONMENT: environment, NEXT_PUBLIC_SUPABASE_URL: "https://okaxpzuypmlfnmzjvpfm.supabase.co",
    APPLE_IAP_ROOT_CERTIFICATES: "[]", APPLE_IAP_PRIVATE_KEY: "fake", APPLE_IAP_KEY_ID: "fake", APPLE_IAP_ISSUER_ID: "fake",
    APPLE_IAP_APP_ID: "1234",
  } });
  return { exports, calls };
}

test("verified renewal without an Apple account token uses its existing immutable account binding", async () => {
  const { exports, calls } = fixture({ boundUser: owner });
  await exports.processAppleNotification(jws);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].p_user, owner);
});

test("missing Apple token cannot establish a new account binding", async () => {
  const { exports, calls } = fixture();
  await exports.processAppleNotification(jws);
  assert.deepEqual(calls, []);
  await assert.rejects(exports.reconcileAppleTransaction(jws, owner));
});

test("signed account mismatch and wrong-account restore both fail", async () => {
  const mismatch = fixture({ signedUser: other, boundUser: owner });
  await assert.rejects(mismatch.exports.reconcileAppleTransaction(jws, other));
  assert.deepEqual(mismatch.calls, []);
  const wrongRestore = fixture({ boundUser: owner });
  await assert.rejects(wrongRestore.exports.reconcileAppleTransaction(jws, other));
  assert.deepEqual(wrongRestore.calls, []);
});

test("production rejects unallowlisted sandbox notification without changing billing", async () => {
  const { exports, calls } = fixture({ signedUser: owner, environment: "Production" });
  await exports.processAppleNotification(jws);
  assert.deepEqual(calls, []);
  await assert.rejects(exports.reconcileAppleTransaction(jws, owner));
});
