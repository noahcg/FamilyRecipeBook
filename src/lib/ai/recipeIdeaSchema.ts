import { z } from "zod";
import { isValidRecipeQuantity } from "@/lib/ai/recipeContract";

const aiIngredientSchema = z.object({
  quantity: z.string().max(20).refine(isValidRecipeQuantity),
  unit: z.string().max(30),
  item: z.string().min(1),
  note: z.string().max(200),
}).strict();

const aiInstructionSchema = z.object({
  body: z.string().min(1),
}).strict();

export const aiRecipeIdeaSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(500),
  source_name: z.string().max(100),
  story: z.string().max(2000),
  prep_minutes: z.number().int().min(0).max(10080),
  cook_minutes: z.number().int().min(0).max(10080),
  servings: z.number().int().min(1).max(100),
  // Free-form — the AI is told the user's actual list, but we validate downstream
  // by resolving the name to a book_categories row (case-insensitive) and falling
  // back to "Other" if no match exists.
  category: z.string().max(60),
  tags: z.array(z.string().max(30)).max(5),
  ingredients: z.array(aiIngredientSchema).min(4).max(8),
  instructions: z.array(aiInstructionSchema).min(3).max(6).superRefine((steps, context) => {
    const normalized = steps.map((step) =>
      step.body.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
    );
    if (new Set(normalized).size !== normalized.length) {
      context.addIssue({
        code: "custom",
        message: "Instruction steps must be distinct.",
      });
    }
  }),
}).strict();

export type AIRecipeIdea = z.infer<typeof aiRecipeIdeaSchema>;
