import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { generateRecipeIdeaForUser } from "@/lib/ai/recipeIdeas";
import { buildIdeaTablePrompt, ideaMealTypes } from "@/lib/ideaTable";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const bodySchema = z.object({
  bookId: z.string().uuid(),
  prompt: z.string().max(2000),
  table: z.object({
    mealType: z.enum(ideaMealTypes),
    servings: z.enum(["1", "2", "3", "4", "5", "6", "8", "10", "12"]),
    budget: z.enum(["flexible", "budget"]),
    minutes: z.enum(["any", "15", "30", "45", "60"]),
    diets: z.array(z.enum(["Gluten free", "Dairy free", "Vegetarian", "Vegan"])).max(4),
    allergies: z.string().max(500),
    pantry: z.string().max(1500),
  }).strict(),
}).strict();

const respond = (body: unknown, status = 200) => NextResponse.json(body, {
  status, headers: { "Cache-Control": "no-store" },
});

export async function POST(request: NextRequest) {
  const match = request.headers.get("authorization")?.match(/^Bearer ([^\s]+)$/i);
  if (!match) return respond({ success: false, error: "Sign in again." }, 401);
  const token = match[1];
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) return respond({ success: false, error: "Sign in again." }, 401);
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return respond({ success: false, error: "Check your recipe request and try again." }, 400);
  const { bookId, prompt, table } = parsed.data;
  const { data: membership, error: membershipError } = await supabase.from("book_members").select("role")
    .eq("book_id", bookId).eq("user_id", user.id).maybeSingle();
  if (membershipError || !membership || !["keeper", "contributor"].includes(membership.role)) {
    return respond({ success: false, error: "You don't have permission to add recipes to this cookbook." }, 403);
  }
  try {
    return respond(await generateRecipeIdeaForUser(buildIdeaTablePrompt(prompt, table), bookId, user.id, supabase));
  } catch {
    return respond({ success: false, error: "We couldn’t generate an idea. Please try again." }, 500);
  }
}
