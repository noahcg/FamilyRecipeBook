import { timingSafeEqual } from "node:crypto";
import { drainOnboardingPushes } from "@/lib/push/onboarding";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const secret = process.env.ONBOARDING_WORKER_SECRET;
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (!secret || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return new Response(null, { status: 401 });
  }
  try {
    return Response.json(await drainOnboardingPushes());
  } catch {
    console.error("[onboarding] Could not process queued alerts.");
    return new Response(null, { status: 503 });
  }
}
