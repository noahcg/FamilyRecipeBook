import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import type { ActionResult } from "@/lib/types";

export type PlanKey = "free" | "plus";
export type BillingTier = "free" | "plus" | "grandfathered";
export type FeatureKey =
  | "recipe.create"
  | "cookbook.create"
  | "recipe.share"
  | "cookbook.share"
  | "recipe.import"
  | "recipe.autoOrganize"
  | "recipe.pdfExport"
  | "mealPlanner"
  | "grocery"
  | "ai.recipeIdeas";

export const PLAN_DEFINITIONS = {
  free: {
    maxCookbooks: 1,
    maxRecipes: 50,
    maxAiIdeasPerPeriod: 5,
    features: {
      "recipe.create": true, "cookbook.create": true, "recipe.share": true,
      "cookbook.share": true, "recipe.import": false, "recipe.autoOrganize": false,
      "recipe.pdfExport": false, mealPlanner: false, grocery: false, "ai.recipeIdeas": true,
    },
  },
  plus: {
    maxCookbooks: null,
    maxRecipes: null,
    maxAiIdeasPerPeriod: 50,
    features: {
      "recipe.create": true, "cookbook.create": true, "recipe.share": true,
      "cookbook.share": true, "recipe.import": true, "recipe.autoOrganize": true,
      "recipe.pdfExport": true, mealPlanner: true, grocery: true, "ai.recipeIdeas": true,
    },
  },
} as const satisfies Record<PlanKey, { maxCookbooks: number | null; maxRecipes: number | null; maxAiIdeasPerPeriod: number; features: Record<FeatureKey, boolean> }>;

export type BillingStatus = {
  plan: PlanKey;
  tier: BillingTier;
  status: string;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  stripe_customer_id: string | null;
  grandfathered_at: string | null;
  refunded_at: string | null;
  provider?: "apple" | "stripe" | null;
  apple_subscription_managed?: boolean;
};
export class EntitlementError extends Error {
  constructor(public readonly code: "FEATURE_REQUIRES_PLUS" | "RECIPE_LIMIT_REACHED" | "COOKBOOK_LIMIT_REACHED" | "AI_ALLOWANCE_EXHAUSTED", message: string) { super(message); }
}

export function planForStatus(status: string | null | undefined): PlanKey {
  return status === "active" || status === "trialing" ? "plus" : "free";
}

type BillingRecord = {
  status: string | null;
  plan: string | null;
  grandfathered_plus: boolean | null;
  stripe_subscription_id: string | null;
  refunded_subscription_id: string | null;
  cancel_at_period_end: boolean | null;
  current_period_end: string | null;
  apple_plus_status?: number | null;
  apple_plus_expires_at?: string | null;
  apple_plus_auto_renew?: boolean | null;
};

export function applePlusActive(data: BillingRecord | null): boolean {
  return Boolean(data && [1, 4].includes(data.apple_plus_status ?? 0) && data.apple_plus_expires_at && new Date(data.apple_plus_expires_at).getTime() > Date.now());
}

export function appleSubscriptionManaged(data: BillingRecord | null): boolean {
  return Boolean(applePlusActive(data) || (data?.apple_plus_auto_renew && [1, 3, 4].includes(data.apple_plus_status ?? 0)));
}

export function tierForBillingRecord(data: BillingRecord | null): BillingTier {
  if (!data) return "free";
  if (data.grandfathered_plus) return "grandfathered";
  if (applePlusActive(data)) return "plus";
  if (data.refunded_subscription_id && data.refunded_subscription_id === data.stripe_subscription_id) return "free";
  if (data.cancel_at_period_end && data.current_period_end && new Date(data.current_period_end).getTime() <= Date.now()) return "free";
  return planForStatus(data.status ?? data.plan);
}

export function billingAccessSources(data: BillingRecord | null): string[] {
  if (!data) return [];
  const sources: string[] = [];
  if (data.grandfathered_plus) sources.push("Lifetime Plus");
  if (applePlusActive(data)) sources.push("Apple App Store");
  if (tierForBillingRecord({ ...data, grandfathered_plus: false, apple_plus_status: null }) === "plus") {
    sources.push("Stripe");
  }
  return sources;
}

export async function getEffectiveEntitlements(userId: string, client?: SupabaseClient): Promise<BillingStatus & { maxCookbooks: number | null; maxRecipes: number | null; maxAiIdeasPerPeriod: number }> {
  const supabase = client ?? await createClient();
  const { data } = await supabase.from("billing_accounts").select("plan,status,current_period_end,cancel_at_period_end,stripe_customer_id,stripe_subscription_id,refunded_subscription_id,refunded_at,grandfathered_plus,grandfathered_at,apple_plus_status,apple_plus_expires_at,apple_plus_auto_renew").eq("user_id", userId).maybeSingle();
  if (!data) throw new Error("Billing state could not be loaded.");
  const refunded = Boolean(data.refunded_subscription_id && data.refunded_subscription_id === data.stripe_subscription_id);
  const tier = tierForBillingRecord(data);
  const plan: PlanKey = tier === "free" ? "free" : "plus";
  const definition = PLAN_DEFINITIONS[plan];
  const apple = tier === "plus" && applePlusActive(data) && tierForBillingRecord({ ...data, apple_plus_status: null }) === "free";
  return { plan, tier, status: apple ? "active" : data?.status ?? "free", provider: apple ? "apple" : tier === "plus" ? "stripe" : null, apple_subscription_managed: appleSubscriptionManaged(data), current_period_end: apple ? data.apple_plus_expires_at : data?.current_period_end ?? null, cancel_at_period_end: apple ? !data.apple_plus_auto_renew : data?.cancel_at_period_end ?? false, stripe_customer_id: data?.stripe_customer_id ?? null, grandfathered_at: data?.grandfathered_at ?? null, refunded_at: refunded && !apple ? data.refunded_at : null, maxCookbooks: definition.maxCookbooks, maxRecipes: definition.maxRecipes, maxAiIdeasPerPeriod: definition.maxAiIdeasPerPeriod };
}

export async function canUseFeature(userId: string, feature: FeatureKey) {
  const entitlements = await getEffectiveEntitlements(userId);
  return PLAN_DEFINITIONS[entitlements.plan].features[feature];
}

export async function assertFeatureAccess(userId: string, feature: FeatureKey) {
  if (!(await canUseFeature(userId, feature))) throw new EntitlementError("FEATURE_REQUIRES_PLUS", "This feature is included with Plus.");
}

export const COOKBOOK_LIMIT_MESSAGE = "Free accounts include one cookbook. Upgrade to Plus for unlimited cookbooks.";

export async function assertCanCreateCookbook(userId: string) {
  const entitlements = await getEffectiveEntitlements(userId);
  if (entitlements.maxCookbooks === null) return;
  const supabase = await createClient();
  const { count, error } = await supabase.from("recipe_books").select("id", { count: "exact", head: true }).eq("owner_id", userId);
  if (error || count === null) throw new Error("Cookbook count could not be loaded.");
  if (count >= entitlements.maxCookbooks) throw new EntitlementError("COOKBOOK_LIMIT_REACHED", COOKBOOK_LIMIT_MESSAGE);
}

function loadCookbookOwnerBilling(admin: ReturnType<typeof createServiceClient>, ownerId: string) {
  return admin.from("billing_accounts")
    .select("status,plan,grandfathered_plus,stripe_subscription_id,refunded_subscription_id,cancel_at_period_end,current_period_end,apple_plus_status,apple_plus_expires_at,apple_plus_auto_renew")
    .eq("user_id", ownerId).maybeSingle();
}

// Call only after validating the invitation token. Keep billing details on the server.
export async function getInvitationOwnerHasPlus(ownerId: string): Promise<boolean | null> {
  const { data, error } = await loadCookbookOwnerBilling(createServiceClient(), ownerId);
  return error ? null : tierForBillingRecord(data) !== "free";
}

export type BookRecipeAccess = {
  allowed: boolean;
  canContribute: boolean;
  hasRecipeRole: boolean;
  ownerHasPlus: boolean;
  isOwner: boolean;
  isEligibleFreeBook: boolean;
  used: number;
  limit: number | null;
};

export async function getBookRecipeAccess(bookId: string, userId: string): Promise<BookRecipeAccess> {
  const admin = createServiceClient();
  const [{ data: book }, { data: membership }] = await Promise.all([
    admin.from("recipe_books").select("owner_id").eq("id", bookId).maybeSingle(),
    admin.from("book_members").select("role").eq("book_id", bookId).eq("user_id", userId).maybeSingle(),
  ]);
  if (!book || !membership) {
    return { allowed: false, canContribute: false, hasRecipeRole: false, ownerHasPlus: false, isOwner: false, isEligibleFreeBook: false, used: 0, limit: null };
  }

  const [{ data: billing }, { data: oldestBook }, { count }] = await Promise.all([
    loadCookbookOwnerBilling(admin, book.owner_id),
    admin.from("recipe_books").select("id").eq("owner_id", book.owner_id).order("created_at", { ascending: true }).order("id", { ascending: true }).limit(1).maybeSingle(),
    admin.from("recipes").select("id", { count: "exact", head: true }).eq("book_id", bookId),
  ]);
  const ownerHasPlus = tierForBillingRecord(billing) !== "free";
  const isOwner = book.owner_id === userId;
  const hasRecipeRole = membership.role === "keeper" || membership.role === "contributor";
  const isEligibleFreeBook = oldestBook?.id === bookId;
  const used = count ?? 0;
  const limit = ownerHasPlus ? null : 50;
  const canContribute = hasRecipeRole && (ownerHasPlus || (isOwner && isEligibleFreeBook));
  const allowed = canContribute && (limit === null || used < limit);

  return { allowed, canContribute, hasRecipeRole, ownerHasPlus, isOwner, isEligibleFreeBook, used, limit };
}

export async function assertCanCreateRecipe(userId: string, bookId: string) {
  const access = await getBookRecipeAccess(bookId, userId);
  if (access.allowed) return;
  if (!access.hasRecipeRole) {
    throw new EntitlementError("FEATURE_REQUIRES_PLUS", "You don't have permission to add recipes to this cookbook.");
  }
  if (!access.ownerHasPlus && !access.isOwner) {
    throw new EntitlementError("FEATURE_REQUIRES_PLUS", "The cookbook owner needs Plus before Contributors can add recipes.");
  }
  if (!access.ownerHasPlus && !access.isEligibleFreeBook) {
    throw new EntitlementError("FEATURE_REQUIRES_PLUS", "Free recipe saving is available in your oldest cookbook. Upgrade to Plus to add recipes to this one.");
  }
  if (access.limit !== null && access.used >= access.limit) {
    throw new EntitlementError("RECIPE_LIMIT_REACHED", "This Free cookbook already has 50 recipes. Upgrade to Plus to keep saving.");
  }
  throw new EntitlementError("FEATURE_REQUIRES_PLUS", "You don't have permission to add recipes to this cookbook.");
}

function currentPeriodStart() { const now = new Date(); return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10); }
export async function getAiAllowance(userId: string) {
  const entitlements = await getEffectiveEntitlements(userId);
  const supabase = await createClient();
  const { data } = await supabase.from("ai_allowance_usage").select("quantity_used").eq("user_id", userId).eq("feature", "ai.recipeIdeas").eq("period_start", currentPeriodStart()).maybeSingle();
  return { limit: entitlements.maxAiIdeasPerPeriod, used: data?.quantity_used ?? 0, remaining: Math.max(entitlements.maxAiIdeasPerPeriod - (data?.quantity_used ?? 0), 0) };
}

export async function consumeAiAllowance(userId: string, quantity = 1, client?: SupabaseClient) {
  const entitlements = await getEffectiveEntitlements(userId, client);
  // The allowance limit is trusted server configuration, never a client RPC argument.
  const supabase = createServiceClient();
  const { data, error } = await supabase.rpc("consume_ai_allowance", { target_user_id: userId, target_period_start: currentPeriodStart(), allowance_limit: entitlements.maxAiIdeasPerPeriod, amount: quantity }).single();
  const result = data as { allowed?: boolean; remaining?: number } | null;
  if (error || !result?.allowed) throw new EntitlementError("AI_ALLOWANCE_EXHAUSTED", "You’ve used your AI recipe ideas for this allowance period. Upgrade to Plus for a higher allowance.");
  return result.remaining ?? 0;
}

export function entitlementFailure(error: unknown): ActionResult<never> {
  if (error instanceof EntitlementError) return { success: false, error: error.message };
  throw error;
}

export type BookSharingAllowance = {
  isFree: boolean;
  canShare: boolean;
  used: number;
  limit: number | null;
  remaining: number | null;
};

// The RPC checks invitation access and returns only sharing limits, never the
// owner's private billing account. Missing migrations/errors fail closed.
export async function getBookSharingAllowance(bookId: string): Promise<BookSharingAllowance> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_book_sharing_allowance", { target_book_id: bookId }).single();
  if (error || !data) throw new Error("Could not load cookbook sharing limits. Please try again.");
  const allowance = data as { can_share: boolean; is_free: boolean; used: number; seat_limit: number | null; remaining: number | null };
  return { isFree: allowance.is_free, canShare: allowance.can_share, used: allowance.used, limit: allowance.seat_limit, remaining: allowance.remaining };
}
