import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import { getSafeRedirectPath } from "@/lib/safeRedirect";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (process.env.APPLE_IAP_ENVIRONMENT === "Sandbox") {
    // A temporary, public QA endpoint must never expose the full preview app,
    // and must fail closed if its isolated Supabase configuration changes.
    const staging = process.env.NEXT_PUBLIC_SUPABASE_URL === "https://okaxpzuypmlfnmzjvpfm.supabase.co";
    const appleEndpoint = pathname === "/api/native/apple-subscriptions" || pathname === "/api/billing/apple/notifications";
    return staging && appleEndpoint && request.method === "POST"
      ? NextResponse.next({ request })
      : new NextResponse(null, { status: 404 });
  }

  // Preserve the existing exclusions from the session-refresh matcher.
  if (/^\/(?:_next\/static|_next\/image|favicon\.ico|\.well-known\/apple-app-site-association)/.test(pathname)
      || /\.(?:svg|png|jpg|jpeg|gif|webp)$/.test(pathname)) return NextResponse.next({ request });

  // A layout has no pathname prop. Pass the actual protected destination to
  // the returning-user name prompt, overriding any caller-supplied value.
  const appRoute = pathname === "/app" || pathname.startsWith("/app/");
  const destination = pathname + request.nextUrl.search;
  const protectedPage = appRoute || pathname.startsWith("/onboarding") || pathname === "/complete-profile";
  const protectedAction = request.method === "POST" && request.headers.has("next-action")
    && (protectedPage || /^\/(?:invite|collections|r)\//.test(pathname));
  request.headers.delete("x-home-cooked-destination");
  if (appRoute || protectedAction) request.headers.set("x-home-cooked-destination", destination);
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Server Actions use requireUser's framework redirect. An HTTP redirect
  // here would return HTML to a client expecting a server action response.
  if (!user && protectedPage && !protectedAction) {
    const url = new URL("/sign-in", request.url);
    url.searchParams.set("next", destination);
    return NextResponse.redirect(url, request.method === "POST" ? 303 : 307);
  }

  // Redirect authenticated users away from auth pages
  if (user && pathname === "/sign-in") {
    const params = request.nextUrl.searchParams;
    const fallback = params.get("plan") === "plus" ? "/pricing?upgrade=1" : "/app";
    const url = new URL(getSafeRedirectPath(params.get("next"), fallback), request.url);
    if (url.pathname === "/sign-in") return NextResponse.redirect(new URL(fallback, request.url));
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}

export const config = {
  matcher: ["/:path*"],
};
