"use server";

import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { importRecipePhotoForUser } from "@/lib/ai/recipePhotoImport";
import type { ImportedRecipe } from "@/lib/recipeImportSchema";
import type { ActionResult } from "@/lib/types";

export async function improveRecipeImportWithOpenAI(
  request: { bookId: string; pages: { dataUrl: string }[] }
): Promise<ActionResult<ImportedRecipe>> {
  const user = await requireUser();
  return importRecipePhotoForUser(request, user.id, await createClient());
}
