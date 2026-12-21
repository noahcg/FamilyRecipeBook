import "server-only";
import { AppStoreServerAPIClient, Environment, SignedDataVerifier, Status } from "@apple/app-store-server-library";
import { createServiceClient } from "@/lib/supabase/service";

export const APPLE_PLUS_PRODUCT = "com.tryhomecooked.ios.plus.annual";
const bundleId = "com.tryhomecooked.ios";

export function appleBillingConfigured(): boolean {
  return Boolean(process.env.APPLE_IAP_ROOT_CERTIFICATES && process.env.APPLE_IAP_PRIVATE_KEY
    && process.env.APPLE_IAP_KEY_ID && process.env.APPLE_IAP_ISSUER_ID
    && (process.env.APPLE_IAP_ENVIRONMENT === "Sandbox" || Number(process.env.APPLE_IAP_APP_ID) > 0));
}

export function allowedEnvironment(environment: Environment, userId?: string) {
  if (process.env.APPLE_IAP_ENVIRONMENT === "Sandbox") {
    // The staging project is isolated from production accounts. A preview must
    // never accept arbitrary sandbox transactions against production Supabase.
    return process.env.NEXT_PUBLIC_SUPABASE_URL === "https://okaxpzuypmlfnmzjvpfm.supabase.co"
      && environment === Environment.SANDBOX;
  }
  if (environment === Environment.PRODUCTION) return true;
  return environment === Environment.SANDBOX && Boolean(userId &&
    (process.env.APPLE_IAP_SANDBOX_USER_IDS ?? "").split(",").map(id => id.trim().toLowerCase()).includes(userId.toLowerCase()));
}

function environmentFromJws(jws: string): Environment {
  // The untrusted payload only selects the verifier. No entitlement is based on it.
  const payload = JSON.parse(Buffer.from(jws.split(".")[1] ?? "", "base64url").toString());
  const environment = payload.environment ?? payload.data?.environment;
  if (environment === Environment.SANDBOX || environment === Environment.PRODUCTION) return environment;
  throw new Error("Unknown Apple environment");
}

function appleServices(environment: Environment) {
  if (!appleBillingConfigured()) throw new Error("Apple billing unavailable");
  const roots = JSON.parse(process.env.APPLE_IAP_ROOT_CERTIFICATES!) as string[];
  const verifier = new SignedDataVerifier(roots.map(root => Buffer.from(root, "base64")), true, environment,
    bundleId, Number(process.env.APPLE_IAP_APP_ID) || undefined);
  const client = new AppStoreServerAPIClient(process.env.APPLE_IAP_PRIVATE_KEY!.replace(/\\n/g, "\n"),
    process.env.APPLE_IAP_KEY_ID!, process.env.APPLE_IAP_ISSUER_ID!, bundleId, environment);
  return { verifier, client };
}

export async function reconcileAppleTransaction(jws: string, requestingUser?: string) {
  const environment = environmentFromJws(jws);
  const { verifier, client } = appleServices(environment);
  const transaction = await verifier.verifyAndDecodeTransaction(jws);
  const original = transaction.originalTransactionId;
  if (!original || transaction.productId !== APPLE_PLUS_PRODUCT) throw new Error("Apple subscription product mismatch");

  const admin = createServiceClient();
  const { data: binding, error: bindingError } = await admin.from("apple_plus_subscriptions")
    .select("user_id").eq("environment", environment).eq("original_transaction_id", original).maybeSingle();
  if (bindingError) throw bindingError;
  const signedUser = transaction.appAccountToken?.toLowerCase();
  const boundUser = binding?.user_id?.toLowerCase();
  if (signedUser && boundUser && signedUser !== boundUser) throw new Error("Apple subscription account mismatch");
  const userId = signedUser ?? boundUser;
  // Renewals may omit appAccountToken. Only an existing verified original
  // transaction can resolve those events to a Home Cooked account.
  if (!userId || !allowedEnvironment(environment, userId)) {
    if (requestingUser) throw new Error("Apple subscription account or environment mismatch");
    return;
  }
  if (requestingUser && userId !== requestingUser.toLowerCase()) throw new Error("Apple subscription account mismatch");

  const observed = new Date().toISOString();
  const statuses = await client.getAllSubscriptionStatuses(original);
  const entry = statuses.data?.flatMap(group => group.lastTransactions ?? [])
    .find(item => item.originalTransactionId === original);
  if (!entry?.signedTransactionInfo || !entry.signedRenewalInfo || !entry.status) throw new Error("Apple subscription status unavailable");
  const current = await verifier.verifyAndDecodeTransaction(entry.signedTransactionInfo);
  const renewal = await verifier.verifyAndDecodeRenewalInfo(entry.signedRenewalInfo);
  if (current.originalTransactionId !== original || current.productId !== APPLE_PLUS_PRODUCT ||
    renewal.originalTransactionId !== original || (current.appAccountToken && current.appAccountToken.toLowerCase() !== userId)
    || !current.transactionId) throw new Error("Apple subscription verification mismatch");

  const expires = entry.status === Status.BILLING_GRACE_PERIOD
    ? renewal.gracePeriodExpiresDate : current.expiresDate;
  const status = current.revocationDate ? Status.REVOKED : entry.status;
  // Deleted accounts cannot be recreated by a notification.
  const { data: account, error: accountError } = await admin.from("billing_accounts").select("user_id")
    .eq("user_id", userId).maybeSingle();
  if (accountError) throw accountError;
  if (!account) {
    if (requestingUser) throw new Error("Billing account unavailable");
    return;
  }
  const { error } = await admin.rpc("record_apple_plus", {
    p_environment: environment, p_original: original, p_user: userId, p_transaction: current.transactionId,
    p_expires: expires ? new Date(expires).toISOString() : null,
    p_status: status, p_auto_renew: renewal.autoRenewStatus === 1, p_observed: observed,
  });
  if (error) throw error;
}

export async function processAppleNotification(jws: string) {
  const environment = environmentFromJws(jws);
  const { verifier } = appleServices(environment);
  const notification = await verifier.verifyAndDecodeNotification(jws);
  if (notification.data?.signedTransactionInfo) {
    // A production endpoint must not grant ordinary accounts sandbox Plus.
    const transaction = await verifier.verifyAndDecodeTransaction(notification.data.signedTransactionInfo);
    if (transaction.productId !== APPLE_PLUS_PRODUCT) return;
    await reconcileAppleTransaction(notification.data.signedTransactionInfo);
  }
}
