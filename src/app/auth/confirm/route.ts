import { type EmailOtpType } from "@supabase/supabase-js";
import { type NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getEmailDestination } from "@/lib/safeRedirect";
import { recordFirstSignIn } from "@/lib/analytics/recordFirstSignIn";

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const tokenHash = requestUrl.searchParams.get("token_hash");
  const type = requestUrl.searchParams.get("type") as EmailOtpType | null;
  const nextPath = getEmailDestination(
    requestUrl.searchParams.get("redirect_to") ?? requestUrl.searchParams.get("next"),
    requestUrl.origin
  );

  if (tokenHash && type) {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type,
    });

    if (!error) {
      await recordFirstSignIn(supabase);
      return NextResponse.redirect(new URL(nextPath, request.url));
    }
  }

  const retry = new URL("/sign-in", request.url);
  retry.searchParams.set("error", "email_link");
  retry.searchParams.set("next", nextPath);
  return NextResponse.redirect(retry);
}
