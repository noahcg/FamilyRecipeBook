import { NextResponse } from "next/server";
import { applePlusActive } from "@/lib/entitlements";
import { getUser } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { getStripe, getBillingAppUrl } from "@/lib/stripe";

export async function POST(request: Request) {
  try {
    const user = await getUser();
    if (!user) return NextResponse.json({ error: "Sign in to upgrade." }, { status: 401 });
    const price = process.env.STRIPE_PLUS_ANNUAL_PRICE_ID;
    if (!price) return NextResponse.json({ error: "Plus checkout is not configured yet." }, { status: 503 });
    const admin = createServiceClient();
    const { data: billing, error: billingError } = await admin.from("billing_accounts").select("*").eq("user_id", user.id).maybeSingle();
    if (billingError) throw new Error("Could not read billing account");
    if (applePlusActive(billing) || (billing?.apple_plus_auto_renew && [1, 3, 4].includes(billing.apple_plus_status))) {
      return NextResponse.json({ error: "Your Plus subscription is managed by Apple." }, { status: 409 });
    }
    if (billing?.grandfathered_plus) {
      return NextResponse.json({ error: "Your account already has lifetime Plus access." }, { status: 409 });
    }
    if (billing?.stripe_subscription_id && ["active", "trialing", "past_due", "unpaid"].includes(billing.status)) {
      return NextResponse.json({ error: "You already have a Plus subscription. Use Manage Billing in Settings." }, { status: 409 });
    }
    const stripe = getStripe();
    if (billing?.stripe_subscription_id) {
      try {
        const current = await stripe.subscriptions.retrieve(billing.stripe_subscription_id);
        if (["active", "trialing", "past_due", "unpaid"].includes(current.status)) {
          return NextResponse.json({ error: "A Plus subscription is still active in billing. Manage it in Settings or contact support before purchasing again." }, { status: 409 });
        }
      } catch (error) {
        if (!(typeof error === "object" && error !== null && "code" in error && error.code === "resource_missing")) throw error;
      }
    }
    let customerId = billing?.stripe_customer_id ?? null;
    if (customerId) {
      try {
        const customer = await stripe.customers.retrieve(customerId);
        if (customer.deleted) customerId = null;
      } catch (error) {
        // A saved customer may have been deleted or belong to a previous Stripe mode.
        // Only recover a missing resource; authorization and network failures must fail.
        if (typeof error === "object" && error !== null && "code" in error && error.code === "resource_missing") {
          customerId = null;
        } else {
          throw error;
        }
      }
    }
    if (!customerId) {
      const customer = await stripe.customers.create({ email: user.email ?? undefined, metadata: { home_cooked_user_id: user.id } }, { idempotencyKey: `home-cooked-customer-${user.id}-${billing?.stripe_customer_id ?? "new"}` });
      customerId = customer.id;
      const { error: customerError } = await admin.from("billing_accounts").upsert({ user_id: user.id, stripe_customer_id: customerId }, { onConflict: "user_id" });
      if (customerError) throw new Error("Could not save billing customer mapping");
    }
    const source = new URL(request.url).searchParams.get("source");
    const fromDraft = source === "cookbook-draft";
    const fromCookbookLimit = fromDraft || source === "cookbook-limit";
    const draftParam = fromDraft ? "&draft=1" : "";
    const appUrl = getBillingAppUrl();
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer: customerId,
      line_items: [{ price, quantity: 1 }],
      automatic_tax: { enabled: true },
      billing_address_collection: "required",
      customer_update: { address: "auto" },
      allow_promotion_codes: true,
      success_url: `${appUrl}${fromCookbookLimit ? `/app/bookshelf?billing=processing${draftParam}` : "/app?billing=processing"}`,
      cancel_url: `${appUrl}${fromCookbookLimit ? `/app/bookshelf?billing=canceled${draftParam}` : "/pricing?billing=canceled"}`,
      metadata: { home_cooked_user_id: user.id },
      subscription_data: { metadata: { home_cooked_user_id: user.id } },
    });
    console.info("[billing] checkout_created", { userId: user.id, sessionId: session.id });
    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error("[billing] checkout_failed", { message: error instanceof Error ? error.message : "Unknown checkout error" });
    return NextResponse.json({ error: "Checkout could not be started. Check the server and Stripe configuration, then try again." }, { status: 500 });
  }
}
