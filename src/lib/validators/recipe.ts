import { z } from "zod";

export const RECIPE_TITLE_MAX_LENGTH = 200;
export const RECIPE_TITLE_REQUIRED_MESSAGE = "Enter a recipe title.";
export const RECIPE_TITLE_LENGTH_MESSAGE = "Keep the title to 200 characters or fewer.";
export const RECIPE_SERVINGS_MESSAGE = "Enter a serving count of 1 or more, or leave it blank.";

// Match Zod's string limits, including non-BMP characters such as emoji.
export function recipeTitleLength(title: string) {
  return Array.from(title.trim()).length;
}

// Normalize only numeric form text. Other API values (booleans, arrays, etc.)
// must still fail validation. Undefined stays omitted for partial updates;
// an explicit blank or null clears a previously known count.
const servingsSchema = z.preprocess((value) => {
  if (typeof value !== "string") return value;
  const text = value.trim();
  if (!text) return null;
  return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text) ? Number(text) : value;
}, z.number({ error: RECIPE_SERVINGS_MESSAGE })
  .int("Enter a whole serving count, or leave it blank.")
  .min(1, RECIPE_SERVINGS_MESSAGE)
  .max(100, "Enter 100 servings or fewer, or leave it blank.")
  .nullable()
  .optional());

export const recipeNoteSchema = z.string().trim().min(1, "Note cannot be empty.").max(2000, "Note is too long.");

const ingredientSchema = z.object({
  quantity: z.string().max(20, "Keep the quantity to 20 characters or fewer.").optional(),
  unit: z.string().max(30, "Keep the unit to 30 characters or fewer.").optional(),
  item: z.string({ error: "Enter an ingredient name." }).min(1, "Ingredient name is required").max(200, "Keep the ingredient name to 200 characters or fewer."),
  note: z.string().max(200, "Keep the ingredient note to 200 characters or fewer.").optional(),
  // Optional sub-group label (e.g. "For the sauce"). Whitespace-only is
  // normalized to null so ungrouped ingredients stay ungrouped.
  group_label: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? null : value),
    z.string().max(100, "Keep the heading to 100 characters or fewer.").nullish()
  ),
});

const instructionSchema = z.object({
  group_label: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? null : value),
    z.string().max(100, "Keep the heading to 100 characters or fewer.").nullish()
  ),
  body: z.string({ error: "Enter an instruction." }).min(1, "Step cannot be empty").max(2000, "Keep each step to 2000 characters or fewer."),
});

export const createRecipeSchema = z.object({
  // Zod and the form counter both count trimmed Unicode code points.
  title: z.string({ error: RECIPE_TITLE_REQUIRED_MESSAGE }).trim()
    .min(1, RECIPE_TITLE_REQUIRED_MESSAGE).max(RECIPE_TITLE_MAX_LENGTH, RECIPE_TITLE_LENGTH_MESSAGE),
  description: z.string().max(500, "Keep the description to 500 characters or fewer.").optional(),
  photo_url: z.preprocess(
    (value) => value === "" ? null : value,
    z.string().url("Enter a valid image URL").nullable().optional()
  ),
  photo_source: z.string().max(50).nullable().optional(),
  photo_author: z.string().max(200).nullable().optional(),
  photo_author_url: z.preprocess(
    (value) => value === "" ? null : value,
    z.string().url("Enter a valid photo author URL").nullable().optional()
  ),
  photo_source_url: z.preprocess(
    (value) => value === "" ? null : value,
    z.string().url("Enter a valid photo source URL").nullable().optional()
  ),
  source_name: z.string().max(100, "Keep the source name to 100 characters or fewer.").optional(),
  story: z.string().max(2000, "Keep the story to 2000 characters or fewer.").optional(),
  prep_minutes: z.coerce.number({ error: "Enter a valid prep time in minutes." })
    .int("Enter a whole prep time in minutes.").min(0, "Prep time cannot be negative.").max(10080, "Prep time must be 10080 minutes or fewer.").optional(),
  cook_minutes: z.coerce.number({ error: "Enter a valid cook time in minutes." })
    .int("Enter a whole cook time in minutes.").min(0, "Cook time cannot be negative.").max(10080, "Cook time must be 10080 minutes or fewer.").optional(),
  servings: servingsSchema,
  category: z.string().max(50, "Keep the category to 50 characters or fewer.").optional(),
  tags: z.array(z.string().max(30, "Keep each tag to 30 characters or fewer.")).max(10, "Use 10 tags or fewer.").optional(),
  import_method: z.enum(["image_upload", "file_import"]).nullable().optional(),
  source_url: z.preprocess(
    (value) => value === "" ? null : value,
    z.string().url("Enter a valid source URL").nullable().optional()
  ),
  import_source: z.string().max(100).optional(),
  import_metadata: z.record(z.string(), z.unknown()).optional(),
  nutrition: z.record(z.string(), z.unknown()).optional(),
  ingredients: z.array(ingredientSchema).min(1, "Add at least one ingredient").max(200, "A recipe can have at most 200 ingredients"),
  instructions: z
    .array(instructionSchema)
    .min(1, "Add at least one step").max(200, "A recipe can have at most 200 steps"),
});

// Suggestions can use an incomplete editor draft, but still apply the recipe limits.
export const recipeDescriptionSourceSchema = createRecipeSchema.pick({
  title: true,
  story: true,
}).extend({
  ingredients: z.array(ingredientSchema.extend({ item: z.string().max(200) })).max(200),
  instructions: z.array(instructionSchema.extend({ body: z.string().max(2000) })).max(200),
});

export const updateRecipeSchema = createRecipeSchema.partial();

// Return field paths, never serialized schema errors or raw type/size messages.
export function recipeValidationFailure(error: z.ZodError) {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const path = issue.path.join(".");
    if (!path || fieldErrors[path]) continue;
    fieldErrors[path] = issue.path[0] === "title" || issue.path[0] === "servings"
      ? issue.message
      : "Check this field and try saving again.";
  }
  return {
    success: false as const,
    error: "Check the highlighted fields and try saving again.",
    fieldErrors,
  };
}

export type CreateRecipeInput = z.infer<typeof createRecipeSchema>;
export type UpdateRecipeInput = z.infer<typeof updateRecipeSchema>;
export type IngredientInput = z.infer<typeof ingredientSchema>;
export type InstructionInput = z.infer<typeof instructionSchema>;
