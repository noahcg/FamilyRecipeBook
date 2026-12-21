import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { importRecipePhotoForUser } from "@/lib/ai/recipePhotoImport";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const respond = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: NextRequest) {
  const token = request.headers.get("authorization")?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!token) return respond({ success: false, error: "Sign in again." }, 401);
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: { user }, error } = await client.auth.getUser(token);
  if (error || !user) return respond({ success: false, error: "Sign in again." }, 401);
  const maxBodyBytes = 3_850_000;
  const size = Number(request.headers.get("content-length"));
  if (size > maxBodyBytes) return respond({ success: false, error: "Choose smaller recipe pages." }, 413);
  const text = await request.text();
  if (Buffer.byteLength(text) > maxBodyBytes) return respond({ success: false, error: "Choose smaller recipe pages." }, 413);
  let body: unknown;
  try { body = JSON.parse(text); } catch { return respond({ success: false, error: "Check your recipe pages." }, 400); }
  try {
    return respond(await importRecipePhotoForUser(body, user.id, client));
  } catch {
    return respond({ success: false, error: "OpenAI could not read these pages right now. Try again or use free on-device reading." }, 500);
  }
}
