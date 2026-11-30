"use server";

import { z } from "zod";
import { runCloudflareTask } from "@/lib/ai/cloudflare";
import { buildRecipeDescriptionMessages, recipeDescriptionOptions, selectRecipeDescriptionOption } from "@/lib/ai/prompts";
import { consumeAiTaskThrottle } from "@/lib/ai/throttle";
import { requireUser } from "@/lib/auth";
import { canContribute, canEditRecipe } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { recipeDescriptionSourceSchema } from "@/lib/validators/recipe";

const suggestionRequest = z.object({
  bookId: z.uuid(),
  recipeId: z.uuid().optional(),
  source: recipeDescriptionSourceSchema,
});

export async function generateRecipeDescription(input: unknown) {
  const user = await requireUser();
  const parsed = suggestionRequest.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: "Check the recipe title, ingredients, steps and story before trying again." };
  }

  const { bookId, recipeId, source } = parsed.data;
  const supabase = await createClient();
  const { data: member } = await supabase.from("book_members").select("role")
    .eq("book_id", bookId).eq("user_id", user.id).maybeSingle();
  if (recipeId) {
    const { data: recipe } = await supabase.from("recipes").select("created_by")
      .eq("book_id", bookId).eq("id", recipeId).maybeSingle();
    if (!recipe || !canEditRecipe(member?.role ?? null, recipe.created_by === user.id)) {
      return { success: false as const, error: "You don’t have permission to edit this recipe." };
    }
  } else if (!canContribute(member?.role ?? null)) {
    return { success: false as const, error: "You don’t have permission to add recipes to this cookbook." };
  }

  const options = recipeDescriptionOptions(
    source.ingredients.map(({ item }) => item),
    source.instructions.map(({ body }) => body),
    source.story,
  );
  if (!options.length) {
    return { success: false as const, error: "Add a few ingredient names before asking for a description." };
  }
  if (!consumeAiTaskThrottle(user.id, "recipeDescription")) {
    return { success: false as const, error: "Too many suggestions requested. Try again in a moment." };
  }

  const result = await runCloudflareTask("recipeDescription", {
    messages: buildRecipeDescriptionMessages(source.title, options),
  });
  if (!result) {
    return { success: false as const, error: "Suggestions are unavailable. You can still write a description or leave it blank." };
  }

  const choice = result.success ? result.output : undefined;
  if (choice === 0 || (typeof choice === "string" && choice.trim() === "0")) {
    return { success: false as const, error: "Add more recipe detail before asking for another suggestion." };
  }
  // The provider selects text. Only the server's source-derived options can be returned.
  const description = selectRecipeDescriptionOption(options, choice);
  if (!description) {
    return { success: false as const, error: "We couldn’t make a suggestion. Try again or write your own description." };
  }
  return { success: true as const, description };
}
