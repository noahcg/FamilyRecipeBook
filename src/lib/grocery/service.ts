import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActionResult, GroceryItem, NearbyStore } from "@/lib/types";
import { mergePurchase, normalizeGroceryName, purchaseForRow } from "./packaging";
import { planGroceries } from "./planner";
import { inferCategory } from "./category";

export async function addRecipeIngredientsForUser(
  supabase: SupabaseClient,
  userId: string,
  recipeId: string,
  options: { force?: boolean } = {}
): Promise<ActionResult<{ added: number; updated: number; skipped: number; needsConfirmation?: boolean }>> {
  const { data: membership } = await supabase
    .from("household_members")
    .select("household_id")
    .eq("user_id", userId)
    .single();

  const householdId = membership?.household_id;
  if (!householdId) {
    return { success: false, error: "Create or join a household before using the grocery list." };
  }

  const { data: ingredients } = await supabase
    .from("recipe_ingredients")
    .select("item, quantity, unit")
    .eq("recipe_id", recipeId)
    .order("position", { ascending: true });

  if (!ingredients?.length) {
    return { success: false, error: "This recipe has no ingredients to add." };
  }

  const { data: existingItems, error: listError } = await supabase
    .from("grocery_items")
    .select("*")
    .eq("household_id", householdId)
    .eq("checked", false);

  if (listError) return { success: false, error: "Could not check the grocery list. Please try again." };
  const recipeAlreadyOnList = ((existingItems ?? []) as GroceryItem[]).some(
    (item) => item.recipe_id === recipeId
  );

  if (recipeAlreadyOnList && !options.force) {
    return {
      success: true,
      data: { added: 0, updated: 0, skipped: 0, needsConfirmation: true },
    };
  }

  const planned = await planGroceries(
    ingredients.map((ingredient) => ({ ...ingredient, recipe_id: recipeId })), userId, existingItems ?? []
  );
  let skipped = 0;
  let added = 0;
  let updated = 0;
  const toInsert: {
    household_id: string;
    name: string;
    quantity: string | null;
    unit: string | null;
    category: string;
    recipe_id: string;
    created_by: string;
  }[] = [];

  for (const item of planned) {
    const matches = ((existingItems ?? []) as GroceryItem[]).filter(
      row => normalizeGroceryName(row.name) === normalizeGroceryName(item.name)
    );
    const existing = matches.find(row => row.recipe_id && mergePurchase(purchaseForRow(row), item))
      ?? matches.find(row => !row.recipe_id);

    if (!existing) {
      toInsert.push({
        household_id: householdId,
        name: item.name,
        quantity: item.quantity,
        unit: item.unit,
        category: inferCategory(item.name),
        recipe_id: recipeId,
        created_by: userId,
      });
      continue;
    }

    const combined = mergePurchase(purchaseForRow(existing), item);
    if (existing.recipe_id && combined && (combined.quantity !== existing.quantity ||
        combined.unit !== existing.unit || combined.name !== existing.name)) {
      const { error } = await supabase
        .from("grocery_items")
        .update({ name: combined.name, quantity: combined.quantity, unit: combined.unit })
        .eq("id", existing.id)
        .eq("household_id", householdId)
        .eq("checked", false);

      if (error) return { success: false, error: error.message };
      updated += 1;
    } else {
      skipped += 1;
    }
  }

  if (toInsert.length) {
    const { error } = await supabase.from("grocery_items").insert(toInsert);
    if (error) return { success: false, error: error.message };
    added = toInsert.length;
  }

  return { success: true, data: { added, updated, skipped } };
}

// ─── Weekday helpers (meal-plan day labels) ───────────────────
// Date.getDay() is 0=Sunday..6=Saturday. We display/order weeks
// Monday-first, matching the meal plan calendar.

const WEEKDAY_NAMES = [
  "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday",
];

function weekdayName(dateStr: string): string {
  return WEEKDAY_NAMES[new Date(dateStr + "T00:00:00Z").getUTCDay()];
}

function weekdayOrder(name: string): number {
  const sundayIndex = WEEKDAY_NAMES.indexOf(name); // 0=Sun..6=Sat
  return (sundayIndex + 6) % 7; // 0=Mon..6=Sun
}

function sortWeekdays(names: Iterable<string>): string[] {
  return [...new Set(names)].sort((a, b) => weekdayOrder(a) - weekdayOrder(b));
}

export async function importMealPlanForUser(
  supabase: SupabaseClient,
  userId: string,
  householdId: string,
  weekStart: string,
): Promise<ActionResult<{ added: number; skipped: number }>> {
  const { data: membership } = await supabase
    .from("household_members")
    .select("household_id")
    .eq("user_id", userId)
    .eq("household_id", householdId)
    .maybeSingle();
  if (!membership) return { success: false, error: "Create or join a household before using the grocery list." };

  // Get this week's planned recipes
  const weekEnd = new Date(weekStart + "T00:00:00Z");
  weekEnd.setUTCDate(weekEnd.getUTCDate() + 6);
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
  const { data: labelSetting } = await supabase
    .from("user_settings")
    .select("grocery_meal_day_labels")
    .eq("user_id", userId)
    .maybeSingle();
  const labelsOn = labelSetting?.grocery_meal_day_labels ?? false;

  const planned = await planGroceries(ingredients, userId, existing ?? []);
  const toInsert = planned.flatMap(({ name, quantity, unit, recipeIds }) => {
    if (existingNames.has(normalizeGroceryName(name))) return [];
    const ids = [...recipeIds];
    const days = new Set(ids.flatMap(id => [...(recipeDays.get(id) ?? [])]));
    return [{
      household_id: householdId,
      name, quantity, unit,
      category: inferCategory(name),
      recipe_id: ids[0],
      created_by: userId,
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

interface PlacesApiPlace {
  id: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  location?: { latitude: number; longitude: number };
  rating?: number;
  userRatingCount?: number;
  regularOpeningHours?: { openNow?: boolean };
  googleMapsUri?: string;
}

function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export async function searchNearbyStoresForUser(input: {
  query?: string;
  latitude?: number;
  longitude?: number;
  dietary?: string[];
  openNow?: boolean;
}): Promise<ActionResult<NearbyStore[]>> {
  const apiKey = process.env.GOOGLE_PLACES_API_KEY;
  if (!apiKey) {
    return {
      success: false,
      error: "Grocery store search is not configured yet.",
    };
  }

  const hasCoords =
    typeof input.latitude === "number" && typeof input.longitude === "number";
  const trimmedQuery = input.query?.trim() ?? "";
  const hasQuery = trimmedQuery.length > 0;
  const dietaryTerms = (input.dietary ?? [])
    .filter((value) => ["gluten-free", "dairy-free", "vegetarian", "vegan"].includes(value))
    .map((value) => value.replace("-", " "));
  const hasDietaryFilter = dietaryTerms.length > 0;
  const hasOpenNowFilter = input.openNow === true;

  if (!hasCoords && !hasQuery) {
    return {
      success: false,
      error: "Enter an address or use your location to search.",
    };
  }

  const fieldMask = [
    "places.id",
    "places.displayName",
    "places.formattedAddress",
    "places.location",
    "places.rating",
    "places.userRatingCount",
    "places.regularOpeningHours.openNow",
    "places.googleMapsUri",
  ].join(",");

  let url: string;
  let body: Record<string, unknown>;

  if (hasCoords && !hasDietaryFilter) {
    url = "https://places.googleapis.com/v1/places:searchNearby";
    body = {
      includedTypes: ["supermarket", "grocery_store"],
      maxResultCount: 15,
      ...(hasOpenNowFilter ? { openNow: true } : {}),
      locationRestriction: {
        circle: {
          center: { latitude: input.latitude, longitude: input.longitude },
          radius: 8000,
        },
      },
    };
  } else {
    url = "https://places.googleapis.com/v1/places:searchText";
    const dietaryQuery = hasDietaryFilter
      ? `${dietaryTerms.join(" and ")} grocery stores`
      : "grocery stores";
    body = {
      textQuery: hasQuery ? `${dietaryQuery} near ${trimmedQuery}` : dietaryQuery,
      maxResultCount: 15,
      ...(hasOpenNowFilter ? { openNow: true } : {}),
      ...(hasCoords
        ? {
            locationBias: {
              circle: {
                center: { latitude: input.latitude, longitude: input.longitude },
                radius: 8000,
              },
            },
          }
        : {}),
    };
  }

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask": fieldMask,
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const text = await response.text();
      console.error(
        "[searchNearbyGroceryStores] Places API error:",
        response.status,
        text
      );
      return {
        success: false,
        error: "Could not load nearby grocery stores. Please try again.",
      };
    }

    const data = (await response.json()) as { places?: PlacesApiPlace[] };
    const places = data.places ?? [];

    const origin = hasCoords
      ? { lat: input.latitude!, lng: input.longitude! }
      : null;

    const stores: NearbyStore[] = places.map((p) => {
      const lat = p.location?.latitude ?? 0;
      const lng = p.location?.longitude ?? 0;
      return {
        id: p.id,
        name: p.displayName?.text ?? "Unnamed store",
        address: p.formattedAddress ?? "",
        latitude: lat,
        longitude: lng,
        rating: p.rating ?? null,
        ratingCount: p.userRatingCount ?? null,
        openNow: p.regularOpeningHours?.openNow ?? null,
        googleMapsUri: p.googleMapsUri ?? null,
        distanceMeters: origin
          ? haversineMeters(origin.lat, origin.lng, lat, lng)
          : null,
      };
    });

    // Sort by distance when we have an origin, otherwise leave Places order.
    if (origin) {
      stores.sort((a, b) => {
        const da = a.distanceMeters ?? Number.POSITIVE_INFINITY;
        const db = b.distanceMeters ?? Number.POSITIVE_INFINITY;
        return da - db;
      });
    }

    return { success: true, data: stores };
  } catch (error) {
    console.error("[searchNearbyGroceryStores] exception:", error);
    return {
      success: false,
      error: "Could not load nearby grocery stores. Please try again.",
    };
  }
}
