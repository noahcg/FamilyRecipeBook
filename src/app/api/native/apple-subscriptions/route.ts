import { Environment } from "@apple/app-store-server-library";
import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { appleBillingConfigured, allowedEnvironment, reconcileAppleTransaction } from "@/lib/apple-plus";
import { getStripe } from "@/lib/stripe";
import { getEffectiveEntitlements } from "@/lib/entitlements";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const schema = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("eligibility"), environment: z.enum(["Production", "Sandbox"]) }).strict(),
  z.object({ operation: z.literal("sync"), signedTransaction: z.string().min(1).max(30000) }).strict(),
]);
const respond = (body: unknown, status = 200) => NextResponse.json(body, {
  status, headers: { "Cache-Control": "no-store" },
});

export async function POST(request: NextRequest) {
  const token = request.headers.get("authorization")?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!token) return respond({ success: false, error: "Sign in again." }, 401);
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) return respond({ success: false, error: "Sign in again." }, 401);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return respond({ success: false, error: "Invalid subscription request." }, 400);
  if (!appleBillingConfigured()) return respond({ success: false, error: "Subscriptions are temporarily unavailable." }, 503);
  try {
    if (parsed.data.operation === "sync") await reconcileAppleTransaction(parsed.data.signedTransaction, user.id);
    if (parsed.data.operation === "eligibility" && !allowedEnvironment(parsed.data.environment === "Sandbox" ? Environment.SANDBOX : Environment.PRODUCTION, user.id)) {
      return respond({ success: false, error: "Subscription testing is unavailable for this account." }, 403);
    }
    const billing = await getEffectiveEntitlements(user.id, supabase);
    const { data: record, error: recordError } = await supabase.from("billing_accounts")
      .select("stripe_subscription_id,status,apple_plus_status,apple_plus_auto_renew").eq("user_id", user.id).single();
    if (recordError || !record) throw new Error("Billing state unavailable");
    const blockingStripeStatuses = ["active", "trialing", "past_due", "unpaid"];
    let existingStripe = Boolean(record.stripe_subscription_id && blockingStripeStatuses.includes(record.status));
    if (parsed.data.operation === "eligibility" && billing.plan === "free" && record.stripe_subscription_id && !existingStripe) {
      try {
        const subscription = await getStripe().subscriptions.retrieve(record.stripe_subscription_id);
        existingStripe = blockingStripeStatuses.includes(subscription.status);
      } catch (error) {
        if (!(typeof error === "object" && error !== null && "code" in error && error.code === "resource_missing")) throw error;
      }
    }
    const existingApple = record.apple_plus_auto_renew && [1, 3, 4].includes(record.apple_plus_status);
    return respond({ success: true, data: { canPurchase: billing.plan === "free" && !existingStripe && !existingApple,
      plus: billing.plan === "plus", provider: billing.provider ?? null } });
  } catch {
    return respond({ success: false, error: "Could not verify your subscription. Please try again." }, 503);
  }
}
