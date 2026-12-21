# Home Cooked billing runbook

Home Cooked uses Stripe-hosted Checkout and the Billing Portal. The durable source of truth is the signed webhook at `/api/billing/webhook`; a successful Checkout redirect alone never grants Plus.

## Policy

Free includes one owned cookbook, 50 recipes created/saved by the user, individual recipe sharing, Favorites, and 5 AI recipe ideas per UTC calendar month. Plus is `$24.99/year`, includes the Plus-only features shown on `/pricing`, and has a 50 AI-idea monthly allowance. The non-public `grandfathered` tier has the same entitlements as Plus without Stripe billing. `active` and `trialing` grant paid Plus. `past_due`, `unpaid`, `canceled`, `incomplete`, and `incomplete_expired` fall back to Free unless the user has an admin grant. Cancellation retains data and leaves existing over-limit records readable/editable; only new restricted mutations are blocked.

Recipe counts use `recipes.created_by = user_id`; cookbook limits use owned `recipe_books.owner_id`. Shared cookbooks do not consume the owner limit for a member.

## Setup

Create a Stripe Product and annual recurring Price for 2499 USD cents. Set `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PLUS_ANNUAL_PRICE_ID`, and `APP_URL` in each environment. Register `POST /api/billing/webhook` and enable checkout, subscription, and invoice events used by the route.

Apply migrations in order, including `026_billing_entitlements.sql`, `027_fix_billing_creation_trigger.sql`, `028_admin_granted_entitlements.sql`, `029_free_cookbook_sharing.sql`, and `030_cookbook_recipe_entitlements.sql`. Migration 028 grants existing billing accounts lifetime Plus access and leaves future accounts on Free by default. Migration 030 makes recipe capacity and Contributor access follow the destination cookbook owner’s plan. No recipe/cookbook rows are deleted.

For local testing, use Stripe test mode and `stripe listen --forward-to localhost:3000/api/billing/webhook`. Inspect `billing_accounts` and `billing_webhook_events` when debugging. A failed event remains marked `failed` and Stripe can retry it; replaying the same event is safe because event IDs are unique.

## Admin-granted access

The Admin panel's **Account tiers** section manages the non-public `grandfathered` tier. Granting access gives the user full Plus entitlements without creating a Stripe customer or subscription. Revoking it removes only the admin grant; an active paid Stripe subscription can still provide Plus access.

Every grant and revocation is recorded in `admin_actions`. The `grandfathered_plus` column is independent of Stripe webhook updates, and the database creation-limit trigger honors it as well as paid Plus.

Never log card data, webhook signatures, or secret keys. Rotate Stripe secrets in the environment and webhook endpoint together when required.

## Apple annual Plus

The iOS product is `com.tryhomecooked.ios.plus.annual`, an annual auto-renewing subscription in the Home Cooked Plus group, with a US base price of $24.99. StoreKit displays the actual localized product price. Apple transactions are associated with the authenticated Home Cooked profile UUID through `appAccountToken`.

Complete and activate the Paid Apps Agreement, including required banking and tax details, before creating the subscription and testing. Configure the product metadata, pricing and availability in App Store Connect. Generate a dedicated In-App Purchase API key. Configure the following server-only environment variables in the corresponding deployment:

- `APPLE_IAP_APP_ID` (numeric App Store app ID), `APPLE_IAP_KEY_ID`, `APPLE_IAP_ISSUER_ID`, and `APPLE_IAP_PRIVATE_KEY` (the downloaded signing key).
- `APPLE_IAP_ROOT_CERTIFICATES` (JSON array of base64-encoded DER certificates from Apple's official certificate authority).
- `APPLE_IAP_ENVIRONMENT=Sandbox` on a staging-only deployment. Production defaults to Production verification. Sandbox mode is permitted only when the deployment points to the dedicated staging Supabase URL. For an isolated Vercel preview, scope both the Apple secret configuration and the three staging Supabase variables to the exact preview branch, then build a new preview. Never reuse staging service-role credentials in the production target.
- `APPLE_IAP_SANDBOX_USER_IDS` is an optional comma-separated list of dedicated production-backed internal sandbox test profile UUIDs. Keep it empty unless specifically provisioning isolated test accounts. Never enable sandbox access for ordinary production accounts.

Apply migration 053 before deploying the web readers and Apple routes. Configure App Store Server Notifications V2 for production and sandbox to their corresponding `/api/billing/apple/notifications` endpoint. The native endpoint refuses purchases unless its server configuration is available and the authenticated account is eligible. Signed transactions are verified against Apple roots and current subscription status is retrieved from Apple before recording an entitlement. Do not expose signed payloads or private keys in logs or client configuration.

Apple status 1 (active) or 4 (grace period) with a future expiration grants Plus. A refund or expiration removes Apple access without revoking Stripe or lifetime access. Restores must match the original signed account UUID. Test purchases, restore, renewal, billing retry, expiration, refund, wrong-account restore and duplicate checkout in Apple's sandbox before reviewing the release. TestFlight uses the sandbox. Actual purchase validation must be completed separately from synthetic database entitlement checks.
