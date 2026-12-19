"use server";

import { createRecipe } from "@/lib/actions/recipes";
import { selectRecipeImage } from "@/lib/actions/pexels";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult, Recipe } from "@/lib/types";
import { aiRecipeIdeaSchema, type AIRecipeIdea } from "@/lib/ai/recipeIdeaSchema";
import { generateRecipeIdeaForUser } from "@/lib/ai/recipeIdeas";

export type { AIRecipeIdea } from "@/lib/ai/recipeIdeaSchema";

export async function generateRecipeIdea(pantryPrompt: string, bookId: string): Promise<ActionResult<AIRecipeIdea>> {
  const user = await requireUser();
  return generateRecipeIdeaForUser(pantryPrompt, bookId, user.id, await createClient());
}

export async function saveRecipeIdea(
  bookId: string,
  idea: AIRecipeIdea,
  includeDescription = false
): Promise<ActionResult<Recipe>> {
  const parsed = aiRecipeIdeaSchema.safeParse(idea);
  if (!parsed.success) {
    return { success: false, error: "This recipe idea is not ready to save." };
  }

  const ingredientNames = parsed.data.ingredients.map((i) => i.item);
  const photo_url = await selectRecipeImage(parsed.data.title, ingredientNames) ?? undefined;

  return createRecipe(bookId, {
    ...parsed.data,
    description: includeDescription === true ? parsed.data.description : "",
    photo_url,
    source_name: parsed.data.source_name || "AI Recipe Idea",
    ingredients: parsed.data.ingredients.map((ingredient) => ({
      quantity: ingredient.quantity.slice(0, 20),
      unit: ingredient.unit.slice(0, 30),
      item: ingredient.item,
      note: ingredient.note.slice(0, 200),
    })),
    instructions: parsed.data.instructions,
  });
}
