import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getPublicSharedRecipe } from "@/lib/actions/recipeShares";
import { getBookRecipeAccess } from "@/lib/entitlements";
import { mediaUrl } from "@/lib/media";
import { createRecipeSchema } from "@/lib/validators/recipe";

export const dynamic = "force-dynamic";
const respond = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

type Context = { params: Promise<{ shareId: string }> };

export async function GET(_request: Request, context: Context) {
  const { shareId } = await context.params;
  const recipe = await getPublicSharedRecipe(shareId);
  if (!recipe) return respond({ error: "This shared recipe is no longer available." }, 404);
  const { ingredients, instructions, ...fields } = recipe;
  return respond({
    ...fields, id: shareId,
    photo_url: recipe.photo_url ? mediaUrl(recipe.photo_url, shareId) : null,
    recipe_ingredients: ingredients,
    recipe_instructions: instructions,
  });
}

export async function POST(request: Request, context: Context) {
  const token = request.headers.get("authorization")?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!token) return respond({ error: "Sign in again." }, 401);
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: { user }, error: authError } = await client.auth.getUser(token);
  if (authError || !user) return respond({ error: "Sign in again." }, 401);
  const { shareId } = await context.params;
  const recipe = await getPublicSharedRecipe(shareId);
  if (!recipe) return respond({ error: "This shared recipe is no longer available." }, 404);
  const { data: memberships, error: membershipError } = await client.from("book_members")
    .select("book_id, role").eq("user_id", user.id).order("created_at");
  if (membershipError) return respond({ error: "Could not check your cookbooks." }, 500);
  let bookId: string | undefined;
  let full = false;
  for (const membership of memberships ?? []) {
    if (!["keeper", "contributor"].includes(membership.role)) continue;
    const access = await getBookRecipeAccess(membership.book_id, user.id);
    if (access.allowed) { bookId = membership.book_id; break; }
    if (access.canContribute && access.limit !== null && access.used >= access.limit) full = true;
  }
  if (!bookId) return respond({ error: full ? "Your Free cookbook already has 50 recipes. Upgrade to Plus to keep saving." : "Create a cookbook before saving recipes." }, 403);
  const parsed = createRecipeSchema.safeParse({
    title: recipe.title, description: recipe.description ?? undefined, photo_url: recipe.photo_url,
    story: recipe.story ?? undefined, source_name: recipe.source_name ?? undefined,
    prep_minutes: recipe.prep_minutes ?? undefined, cook_minutes: recipe.cook_minutes ?? undefined,
    servings: recipe.servings ?? undefined,
    ingredients: recipe.ingredients.map(({ quantity, unit, item, note, group_label }) => ({ quantity: quantity ?? undefined, unit: unit ?? undefined, item, note: note ?? undefined, group_label })),
    instructions: recipe.instructions.map(({ body, group_label }) => ({ body, group_label })),
  });
  if (!parsed.success) return respond({ error: "This recipe could not be saved." }, 400);
  const { data: categories, error: categoryError } = await client.from("book_categories").select("id, name").eq("book_id", bookId);
  if (categoryError) return respond({ error: "Could not check cookbook chapters." }, 500);
  const categoryID = categories?.find(c => c.name.toLowerCase() === recipe.category?.name.toLowerCase())?.id
    ?? categories?.find(c => c.name.toLowerCase() === "family notes")?.id ?? categories?.[0]?.id ?? null;
  const { ingredients, instructions, ...fields } = parsed.data;
  const { data: saved, error } = await client.rpc("save_native_recipe_with_activity", {
    p_book_id: bookId, p_recipe_id: null, p_fields: { ...fields, category_id: categoryID }, p_ingredients: ingredients, p_instructions: instructions,
  });
  if (error || !saved) return respond({ error: "Could not save this recipe. Please try again." }, 400);
  return respond({ bookId, recipeId: saved.id });
}
