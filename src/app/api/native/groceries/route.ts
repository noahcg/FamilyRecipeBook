import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getEffectiveEntitlements } from "@/lib/entitlements";
import { addRecipeIngredientsForUser, importMealPlanForUser, searchNearbyStoresForUser } from "@/lib/grocery/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const schema = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("addRecipe"), recipeId: z.string().uuid(), force: z.boolean() }).strict(),
  z.object({ operation: z.literal("importMealPlan"), weekStart: z.iso.date() }).strict(),
  z.object({
    operation: z.literal("nearbyStores"), query: z.string().trim().max(250).optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    dietary: z.array(z.enum(["gluten-free", "dairy-free", "vegetarian", "vegan"])).max(4),
    openNow: z.boolean(),
  }).strict(),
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
  if (!parsed.success) return respond({ success: false, error: "Check your grocery request and try again." }, 400);
  try {
    const entitlements = await getEffectiveEntitlements(user.id, supabase);
    if (entitlements.plan !== "plus") return respond({ success: false, error: "Groceries are included with Plus." }, 403);
    const input = parsed.data;
    if (input.operation === "addRecipe") {
      return respond(await addRecipeIngredientsForUser(supabase, user.id, input.recipeId, { force: input.force }));
    }
    if (input.operation === "importMealPlan") {
      const { data: membership } = await supabase
        .from("household_members")
        .select("household_id")
        .eq("user_id", user.id)
        .single();
      if (!membership) return respond({ success: false, error: "Create or join a household before using the grocery list." }, 400);
      return respond(await importMealPlanForUser(supabase, user.id, membership.household_id, input.weekStart));
    }
    if ((input.latitude === undefined) !== (input.longitude === undefined)) {
      return respond({ success: false, error: "Enter an address or use your location to search." }, 400);
    }
    return respond(await searchNearbyStoresForUser(input));
  } catch {
    return respond({ success: false, error: "Could not complete the grocery request. Please try again." }, 500);
  }
}
