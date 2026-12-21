import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/app/api/billing/checkout/route.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } });

const entitlementSource = await readFile(new URL("../src/lib/entitlements.ts", import.meta.url), "utf8");
const entitlements = {};
new Function("require", "exports", ts.transpileModule(entitlementSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(() => ({}), entitlements);

async function checkout({ customer, failure, status = "canceled", stripeStatus = "canceled", saveFails = false, query = "", apple = {} }) {
  const calls = [];
  const billing = { stripe_customer_id: "cus_old", stripe_subscription_id: "sub_old", status, ...apple };
  const admin = { from: () => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: billing }) }) }),
    upsert: async (data) => { calls.push(["save", data]); return { error: saveFails ? new Error("save failed") : null }; },
  }) };
  const stripe = {
    subscriptions: { retrieve: async () => { calls.push(["subscription"]); return { status: stripeStatus }; } },
    customers: {
      retrieve: async () => { calls.push(["retrieve"]); if (failure) throw failure; return customer; },
      create: async (_, options) => { calls.push(["create", options]); return { id: "cus_new" }; },
    },
    checkout: { sessions: { create: async (params) => { calls.push(["checkout", params]); return { id: "cs_mock", url: "https://checkout.stripe.com/mock" }; } } },
  };
  const mocks = {
    "@/lib/entitlements": entitlements,
    "next/server": { NextResponse: { json: (data, options) => ({ data, status: options?.status ?? 200 }) } },
    "@/lib/auth": { getUser: async () => ({ id: "user_mock", email: "mock@example.com" }) },
    "@/lib/supabase/service": { createServiceClient: () => admin },
    "@/lib/stripe": { getStripe: () => stripe, getBillingAppUrl: () => "https://example.com" },
  };
  const exports = {};
  new Function("require", "exports", "process", "console", outputText)(
    name => { assert.ok(mocks[name], name); return mocks[name]; }, exports,
    { env: { STRIPE_PLUS_ANNUAL_PRICE_ID: "price_mock" } }, { info() {}, error() {} },
  );
  return { response: await exports.POST(new Request(`https://example.com/api/billing/checkout${query}`)), calls };
}

for (const [query, success, cancel] of [
  ["?source=cookbook-limit", "/app/bookshelf?billing=processing", "/app/bookshelf?billing=canceled"],
  ["?source=cookbook-draft", "/app/bookshelf?billing=processing&draft=1", "/app/bookshelf?billing=canceled&draft=1"],
  ["?source=https://outside.invalid&returnTo=https://outside.invalid", "/app?billing=processing", "/pricing?billing=canceled"],
  ["", "/app?billing=processing", "/pricing?billing=canceled"],
]) {
  test(`checkout uses fixed return destinations for ${query || "the default flow"}`, async () => {
    const { response, calls } = await checkout({ customer: { id: "cus_old" }, query });
    assert.equal(response.status, 200);
    const [ , session ] = calls.find(([operation]) => operation === "checkout");
    assert.equal(session.success_url, `https://example.com${success}`);
    assert.equal(session.cancel_url, `https://example.com${cancel}`);
    assert.deepEqual(session.line_items, [{ price: "price_mock", quantity: 1 }]);
  });
}

for (const scenario of [{ failure: { code: "resource_missing" } }, { customer: { deleted: true } }]) {
  test(`checkout replaces a ${scenario.failure ? "missing" : "deleted"} customer before opening checkout`, async () => {
    const { response, calls } = await checkout(scenario);
    assert.equal(response.status, 200);
    assert.deepEqual(calls.map(call => call[0]), ["subscription", "retrieve", "create", "save", "checkout"]);
    assert.equal(calls[2][1].idempotencyKey, "home-cooked-customer-user_mock-cus_old");
    assert.equal(calls[3][1].stripe_customer_id, "cus_new");
    assert.equal(calls[4][1].customer, "cus_new");
  });
}

test("checkout reuses an existing customer", async () => {
  const { response, calls } = await checkout({ customer: { id: "cus_old" } });
  assert.equal(response.status, 200);
  assert.deepEqual(calls.map(call => call[0]), ["subscription", "retrieve", "checkout"]);
  assert.equal(calls[2][1].customer, "cus_old");
});

test("network or authorization failures do not create replacement customers", async () => {
  const { response, calls } = await checkout({ failure: { code: "api_connection_error" } });
  assert.equal(response.status, 500);
  assert.deepEqual(calls.map(call => call[0]), ["subscription", "retrieve"]);
});

test("existing subscriptions block checkout before customer recovery", async () => {
  const { response, calls } = await checkout({ status: "active" });
  assert.equal(response.status, 409);
  assert.deepEqual(calls, []);
});

test("failed mapping saves prevent checkout", async () => {
  const { response, calls } = await checkout({ customer: { deleted: true }, saveFails: true });
  assert.equal(response.status, 500);
  assert.deepEqual(calls.map(call => call[0]), ["subscription", "retrieve", "create", "save"]);
});

test("Stripe-active refunded subscription blocks duplicate checkout even when local status is canceled", async () => {
  const { response, calls } = await checkout({ status: "canceled", stripeStatus: "active" });
  assert.equal(response.status, 409);
  assert.deepEqual(calls.map(call => call[0]), ["subscription"]);
});

test("Apple Plus and Apple billing retry prevent duplicate Stripe checkout", async () => {
  for (const apple of [
    { apple_plus_status: 1, apple_plus_expires_at: "2099-01-01T00:00:00Z" },
    { apple_plus_status: 3, apple_plus_auto_renew: true },
  ]) {
    const { response, calls } = await checkout({ apple });
    assert.equal(response.status, 409);
    assert.deepEqual(calls, []);
  }
});
