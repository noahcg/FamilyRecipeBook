"use server";

import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth";
import { planGroceries } from "@/lib/grocery/planner";
import { normalizeGroceryName } from "@/lib/grocery/packaging";
import { inferCategory } from "@/lib/grocery/category";
import { addRecipeIngredientsForUser, searchNearbyStoresForUser } from "@/lib/grocery/service";
import type { ActionResult, GroceryItem, NearbyStore } from "@/lib/types";
import { assertFeatureAccess, EntitlementError } from "@/lib/entitlements";

// ─── Category inference ───────────────────────────────────────
// Isolated so it can be swapped for an AI call later without
// touching any other logic. Matches standardized store-section
// names used in the GroceryItem.category field.

// ─── Weekday helpers (meal-plan day labels) ───────────────────
// Date.getDay() is 0=Sunday..6=Saturday. We display/order weeks
// Monday-first, matching the meal plan calendar.

const WEEKDAY_NAMES = [
  "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday",
];

function weekdayName(dateStr: string): string {
  return WEEKDAY_NAMES[new Date(dateStr + "T00:00:00").getDay()];
}

function weekdayOrder(name: string): number {
  const sundayIndex = WEEKDAY_NAMES.indexOf(name); // 0=Sun..6=Sat
  return (sundayIndex + 6) % 7; // 0=Mon..6=Sun
}

function sortWeekdays(names: Iterable<string>): string[] {
  return [...new Set(names)].sort((a, b) => weekdayOrder(a) - weekdayOrder(b));
}

// ─── Per-user grocery preferences ─────────────────────────────

export async function getGroceryDayLabelPref(): Promise<boolean> {
  const user = await requireUser();
  await assertFeatureAccess(user.id, "grocery");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("user_settings")
    .select("grocery_meal_day_labels")
    .eq("user_id", user.id)
    .maybeSingle();
  // Column absent (migration 015 not applied) or no row → default off.
  if (error) return false;
  return data?.grocery_meal_day_labels ?? false;
}

export async function setGroceryDayLabelPref(
  enabled: boolean
): Promise<ActionResult> {
  const user = await requireUser();
  try { await assertFeatureAccess(user.id, "grocery"); } catch (error) { if (error instanceof EntitlementError) return { success: false, error: error.message }; throw error; }
  const supabase = await createClient();
  const { error } = await supabase
    .from("user_settings")
    .upsert(
      { user_id: user.id, grocery_meal_day_labels: enabled },
      { onConflict: "user_id" }
    );
  if (error) return { success: false, error: error.message };
  return { success: true, data: undefined };
}

// ─── Queries ─────────────────────────────────────────────────

export async function getGroceryItems(householdId: string): Promise<GroceryItem[]> {
  const user = await requireUser();
  await assertFeatureAccess(user.id, "grocery");
  const supabase = await createClient();

  const { data } = await supabase
    .from("grocery_items")
    .select("*")
    .eq("household_id", householdId)
    .order("checked", { ascending: true })
    .order("category", { ascending: true })
    .order("sort_order", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: true });

  return (data ?? []) as GroceryItem[];
}

// ─── Mutations ───────────────────────────────────────────────

export async function addGroceryItem(
  householdId: string,
  item: { name: string; quantity?: string; unit?: string; notes?: string; category?: string }
): Promise<ActionResult<GroceryItem>> {
  const user = await requireUser();
  try { await assertFeatureAccess(user.id, "grocery"); } catch (error) { if (error instanceof EntitlementError) return { success: false, error: error.message }; throw error; }
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("grocery_items")
    .insert({
      household_id: householdId,
      name: item.name.trim(),
      quantity: item.quantity?.trim() || null,
      unit: item.unit?.trim() || null,
      notes: item.notes?.trim() || null,
      category: item.category ?? inferCategory(item.name),
      created_by: user.id,
    })
    .select()
    .single();

  if (error || !data) {
    return { success: false, error: error?.message ?? "Could not add item." };
  }

  return { success: true, data: data as GroceryItem };
}

export async function toggleGroceryItem(
  householdId: string,
  itemId: string | string[],
  checked: boolean
): Promise<ActionResult> {
  const user = await requireUser();
  try { await assertFeatureAccess(user.id, "grocery"); } catch (error) { if (error instanceof EntitlementError) return { success: false, error: error.message }; throw error; }
  const supabase = await createClient();

  const { error } = await supabase
    .from("grocery_items")
    .update({
      checked,
      checked_by: checked ? user.id : null,
      checked_at: checked ? new Date().toISOString() : null,
    })
    .in("id", Array.isArray(itemId) ? itemId : [itemId])
    .eq("household_id", householdId);

  if (error) return { success: false, error: error.message };
  return { success: true, data: undefined };
}

export async function deleteGroceryItem(
  householdId: string,
  itemId: string | string[]
): Promise<ActionResult> {
  const user = await requireUser();
  try { await assertFeatureAccess(user.id, "grocery"); } catch (error) { if (error instanceof EntitlementError) return { success: false, error: error.message }; throw error; }
  const supabase = await createClient();

  const { error } = await supabase
    .from("grocery_items")
    .delete()
    .in("id", Array.isArray(itemId) ? itemId : [itemId])
    .eq("household_id", householdId);

  if (error) return { success: false, error: error.message };
  return { success: true, data: undefined };
}

export async function clearCheckedItems(householdId: string): Promise<ActionResult> {
  const user = await requireUser();
  try { await assertFeatureAccess(user.id, "grocery"); } catch (error) { if (error instanceof EntitlementError) return { success: false, error: error.message }; throw error; }
  const supabase = await createClient();

  const { error } = await supabase
    .from("grocery_items")
    .delete()
    .eq("household_id", householdId)
    .eq("checked", true);

  if (error) return { success: false, error: error.message };
  return { success: true, data: undefined };
}

export async function clearAllItems(householdId: string): Promise<ActionResult> {
  const user = await requireUser();
  try { await assertFeatureAccess(user.id, "grocery"); } catch (error) { if (error instanceof EntitlementError) return { success: false, error: error.message }; throw error; }
  const supabase = await createClient();

  const { error } = await supabase
    .from("grocery_items")
    .delete()
    .eq("household_id", householdId);

  if (error) return { success: false, error: error.message };
  return { success: true, data: undefined };
}

export async function addRecipeIngredientsToGrocery(
  recipeId: string,
  options: { force?: boolean } = {}
): Promise<ActionResult<{ added: number; updated: number; skipped: number; needsConfirmation?: boolean }>> {
  const user = await requireUser();
  try { await assertFeatureAccess(user.id, "grocery"); } catch (error) { if (error instanceof EntitlementError) return { success: false, error: error.message }; throw error; }
  const supabase = await createClient();

  return addRecipeIngredientsForUser(supabase, user.id, recipeId, options);
}

// ─── Import from meal plan ────────────────────────────────────

export async function importFromMealPlan(
  householdId: string,
  weekStart: string
): Promise<ActionResult<{ added: number; skipped: number }>> {
  const user = await requireUser();
  try { await assertFeatureAccess(user.id, "grocery"); } catch (error) { if (error instanceof EntitlementError) return { success: false, error: error.message }; throw error; }
  const supabase = await createClient();

  // Get this week's planned recipes
  const weekEnd = new Date(weekStart + "T00:00:00");
  weekEnd.setDate(weekEnd.getDate() + 6);
  const weekEndStr = weekEnd.toISOString().slice(0, 10);

  const { data: plans } = await supabase
    .from("meal_plans")
    .select("recipe_id, planned_date")
    .eq("household_id", householdId)
    .gte("planned_date", weekStart)
    .lte("planned_date", weekEndStr)
    .not("recipe_id", "is", null);

  if (!plans?.length) {
    return { success: false, error: "No recipes are planned for this week." };
  }

  // Map each recipe to the weekday(s) it's planned on this week. A recipe can
  // appear on several days/slots, so collect them all.
  const recipeDays = new Map<string, Set<string>>();
  for (const p of plans) {
    const rid = p.recipe_id as string;
    if (!recipeDays.has(rid)) recipeDays.set(rid, new Set());
    recipeDays.get(rid)!.add(weekdayName(p.planned_date as string));
  }

  const recipeIds = [...recipeDays.keys()];

  // Fetch all ingredients for those recipes
  const { data: ingredients } = await supabase
    .from("recipe_ingredients")
    .select("item, quantity, unit, recipe_id")
    .in("recipe_id", recipeIds)
    .order("position", { ascending: true });

  if (!ingredients?.length) {
    return { success: false, error: "The planned recipes have no ingredients listed." };
  }

  // Get existing unchecked items to avoid duplicates
  const { data: existing, error: listError } = await supabase
    .from("grocery_items")
    .select("name, quantity, unit, recipe_id")
    .eq("household_id", householdId)
    .eq("checked", false);

  if (listError) return { success: false, error: "Could not check the grocery list. Please try again." };
  const existingNames = new Set(
    (existing ?? []).map((e) => normalizeGroceryName(e.name))
  );

  // Only attach day labels if the importing user has opted in. When off we omit
  // the column entirely so imports still work on DBs without migration 015.
  const labelsOn = await getGroceryDayLabelPref();

  const planned = await planGroceries(ingredients, user.id, existing ?? []);
  const toInsert = planned.flatMap(({ name, quantity, unit, recipeIds }) => {
    if (existingNames.has(normalizeGroceryName(name))) return [];
    const ids = [...recipeIds];
    const days = new Set(ids.flatMap(id => [...(recipeDays.get(id) ?? [])]));
    return [{
      household_id: householdId,
      name, quantity, unit,
      category: inferCategory(name),
      recipe_id: ids[0],
      created_by: user.id,
      ...(labelsOn ? { meal_days: days.size > 0 ? sortWeekdays(days) : null } : {}),
    }];
  });

  const skipped = ingredients.length - toInsert.length;

  if (!toInsert.length) {
    return {
      success: true,
      data: { added: 0, skipped },
    };
  }

  const { error } = await supabase.from("grocery_items").insert(toInsert);
  if (error) return { success: false, error: error.message };

  return { success: true, data: { added: toInsert.length, skipped } };
}

// ─── Nearby grocery store search (Google Places API New) ──────

export async function searchNearbyGroceryStores(input: Parameters<typeof searchNearbyStoresForUser>[0]): Promise<ActionResult<NearbyStore[]>> {
  await requireUser();
  return searchNearbyStoresForUser(input);
}
