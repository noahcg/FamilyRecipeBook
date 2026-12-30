import { NextResponse, type NextRequest } from "next/server";
import { Webhook } from "standardwebhooks";
import { createSignupWelcomeEmail } from "@/lib/email/signupWelcomeTemplate";
import {
  createAuthActionEmail,
  type AuthActionType,
} from "@/lib/email/authActionTemplate";
import {
  getAppBaseUrl,
  getDefaultLogoUrl,
  sendEmail,
} from "@/lib/email/sendEmail";
import { notifyAdminOfError } from "@/lib/admin-error";
import { isValidDisplayName } from "@/lib/validators/profile";
import { getEmailDestination } from "@/lib/safeRedirect";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface SupabaseSendEmailPayload {
  user: {
    id: string;
    email: string;
    user_metadata?: { full_name?: string };
  };
  email_data: {
    token: string;
    token_hash: string;
    redirect_to: string;
    email_action_type: string;
    site_url: string;
    token_new?: string;
    token_hash_new?: string;
  };
}

function buildConfirmationUrl(
  siteUrl: string,
  tokenHash: string,
  type: string,
  redirectTo: string
) {
  const nativeCallback = "com.tryhomecooked.ios://auth/callback";
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (redirectTo === nativeCallback && supabaseUrl && (type === "signup" || type === "magiclink")) {
    const verification = new URL("/auth/v1/verify", supabaseUrl);
    verification.search = new URLSearchParams({
      token: tokenHash,
      type,
      redirect_to: nativeCallback,
    }).toString();
    return verification.toString();
  }

  const params = new URLSearchParams({ token_hash: tokenHash, type });
  if (redirectTo) params.set("redirect_to", getEmailDestination(redirectTo, new URL(siteUrl).origin));
  return `${siteUrl.replace(/\/$/, "")}/auth/confirm?${params.toString()}`;
}

function fail(stage: string, status = 500) {
  // Provider errors can include recipient addresses or confirmation links.
  notifyAdminOfError(`send-email-hook:${stage}`, new Error("Authentication email could not be sent."));
  return NextResponse.json({ error: `${stage} failed` }, { status });
}

export async function POST(request: NextRequest) {
  const rawSecret = process.env.SEND_EMAIL_HOOK_SECRET;
  if (!rawSecret) {
    return fail("hook-config");
  }
  if (!process.env.RESEND_API_KEY) {
    return fail("provider-config");
  }
  if (!process.env.EMAIL_FROM) {
    return fail("sender-config");
  }

  // Supabase issues secrets prefixed with `v1,whsec_<base64>`.
  // standardwebhooks already handles the `whsec_` prefix; strip the `v1,` part.
  const secret = rawSecret.trim().replace(/^v1,/, "");

  const headers = {
    "webhook-id": request.headers.get("webhook-id") ?? "",
    "webhook-timestamp": request.headers.get("webhook-timestamp") ?? "",
    "webhook-signature": request.headers.get("webhook-signature") ?? "",
  };

  if (!headers["webhook-id"] || !headers["webhook-signature"]) {
    return fail("verify", 400);
  }

  const rawBody = await request.text();

  let payload: SupabaseSendEmailPayload;
  try {
    const wh = new Webhook(secret);
    payload = wh.verify(rawBody, headers) as SupabaseSendEmailPayload;
  } catch {
    return fail("verify", 401);
  }

  const { user, email_data } = payload;
  if (!user?.email) return fail("payload", 400);
  if (!email_data?.email_action_type) {
    return fail("payload", 400);
  }

  // Always use our app base URL — `email_data.site_url` is whatever is set in
  // Supabase's URL Configuration and can default to the Supabase project URL,
  // which would produce broken confirmation links.
  let siteUrl: string;
  try {
    siteUrl = getAppBaseUrl();
  } catch {
    return fail("site-config");
  }
  let logoUrl: string | undefined;
  try {
    logoUrl = getDefaultLogoUrl();
  } catch {
    logoUrl = undefined; // template falls back to text wordmark
  }
  const suppliedName = user.user_metadata?.full_name;
  const fullName = isValidDisplayName(suppliedName) ? suppliedName.trim() : null;
  const actionType = email_data.email_action_type;

  try {
    if (actionType === "signup") {
      const confirmationUrl = buildConfirmationUrl(
        siteUrl,
        email_data.token_hash,
        "signup",
        email_data.redirect_to
      );
      const { subject, html, text } = createSignupWelcomeEmail({
        confirmationUrl,
        code: email_data.token,
        fullName,
        email: user.email,
        logoUrl,
      });
      await sendEmail({ to: user.email, subject, html, text });
      return NextResponse.json({ ok: true });
    }

    const useNewToken = actionType === "email_change_new";
    const tokenHash = useNewToken
      ? email_data.token_hash_new ?? email_data.token_hash
      : email_data.token_hash;
    const actionUrl = buildConfirmationUrl(
      siteUrl,
      tokenHash,
      actionType,
      email_data.redirect_to
    );

    const { subject, html, text } = createAuthActionEmail({
      actionType: actionType as AuthActionType,
      actionUrl,
      // `email_change_new` verifies the new address, so it carries its own token.
      code: useNewToken ? email_data.token_new ?? email_data.token : email_data.token,
      email: user.email,
      logoUrl,
    });
    await sendEmail({ to: user.email, subject, html, text });
    return NextResponse.json({ ok: true });
  } catch {
    return fail(`send(${actionType})`);
  }
}
