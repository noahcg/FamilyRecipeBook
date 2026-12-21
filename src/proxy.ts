import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";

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

  // Redirect unauthenticated users away from protected routes
  if (!user && (pathname.startsWith("/app") || pathname.startsWith("/onboarding"))) {
    const url = request.nextUrl.clone();
    url.pathname = "/sign-in";
    url.searchParams.set("next", `${pathname}${request.nextUrl.search}`);
    return NextResponse.redirect(url);
  }

  // Redirect authenticated users away from auth pages
  if (user && pathname === "/sign-in") {
    const url = request.nextUrl.clone();
    const nextPath = request.nextUrl.searchParams.get("next");
    url.pathname = nextPath?.startsWith("/") && !nextPath.startsWith("//") ? nextPath : "/app";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}

export const config = {
  matcher: ["/:path*"],
};
