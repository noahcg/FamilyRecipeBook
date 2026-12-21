import { NextResponse } from "next/server";
import { z } from "zod";
import { processAppleNotification } from "@/lib/apple-plus";

export const runtime = "nodejs";
const schema = z.object({ signedPayload: z.string().min(1).max(50000) }).strict();

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid notification" }, { status: 400 });
  try {
    await processAppleNotification(parsed.data.signedPayload);
    return NextResponse.json({ received: true });
  } catch {
    // Apple will retry failed deliveries. Never log signed transactions or credentials.
    return NextResponse.json({ error: "Notification could not be processed" }, { status: 503 });
  }
}
