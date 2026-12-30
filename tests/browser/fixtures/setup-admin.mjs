// A read-only support console using only synthetic data in the local fixture.
import { listPreviewAccounts } from "./onboarding.mjs";

const started = "2026-01-01T00:00:00Z";
const verified = "2026-01-10T00:00:00Z";
const seeds = [
  ["admin", "Sam Cook", verified, "2026-01-10T00:15:00Z"],
  ["waiting", null, null, null],
  ["returning", null, verified, null],
  ["started", "Chris", verified, null],
].map(([handle, full_name, email_confirmed_at, completed_at], index) => ({
  id: `00000000-0000-4000-8000-00000000009${index}`, email: handle + "@example.invalid",
  full_name, email_confirmed_at, created_at: verified, completed_at,
}));

export function setupAdmin(request, response, { pathname, searchParams }) {
  const auth = request.headers.authorization;
  const signedIn = auth === "Bearer fixture-admin";
  if (!signedIn && (auth !== "Bearer smoke-server-key" || !["GET", "HEAD"].includes(request.method))) return false;
  const send = (data) => {
    response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(data));
    return true;
  };
  const rows = (list) => {
    if (request.method === "HEAD") {
      response.writeHead(200, { "Content-Range": `*/${list.length}` }).end();
      return true;
    }
    if (request.headers.accept === "application/vnd.pgrst.object+json") return send(list[0] ?? null);
    const offset = Number(searchParams.get("offset"));
    return send(list.slice(offset, offset + Number(searchParams.get("limit") ?? 1000)));
  };
  const users = [...listPreviewAccounts().reverse(), ...seeds];
  const admin = seeds[0];
  const id = signedIn ? admin.id : (searchParams.get("id") || searchParams.get("user_id"))?.slice(3);
  const selected = users.filter((u) => !id || u.id === id);
  if (pathname === "/auth/v1/user" && signedIn) return send({ ...admin, aud: "authenticated", user_metadata: {}, app_metadata: {} });
  if (pathname === "/auth/v1/admin/users") {
    const limit = Number(searchParams.get("per_page") ?? 1000);
    const page = Number(searchParams.get("page") ?? 1);
    return send({ users: users.slice((page - 1) * limit, page * limit) });
  }
  if (pathname.startsWith("/auth/v1/admin/users/")) return send(users.find((u) => pathname.endsWith(u.id)) ?? null);
  switch (pathname) {
    case "/rest/v1/profiles": return rows(selected);
    case "/rest/v1/signup_conversion_config":
    case "/rest/v1/onboarding_config": return rows([{ started_at: started }]);
    case "/rest/v1/signup_conversion_tracking":
      return rows(users.filter((u) => u.email_confirmed_at).map((u) => ({ user_id: u.id, completed_at: u.email_confirmed_at })));
    case "/rest/v1/onboarding_completions":
      // A repaired member has a completion record but no new signup date.
      return rows(selected.filter((u) => u.completed_at).map((u) => ({
        user_id: u.id, completed_at: u.historical ? null : u.completed_at,
      })));
    case "/rest/v1/billing_accounts":
      return rows(selected.map((u) => ({ user_id: u.id, status: "free", plan: "free", grandfathered_plus: u.id === seeds[2].id })));
    case "/rest/v1/recipe_books":
      return rows(signedIn ? [{ id: admin.id, title: "Preview", owner_id: admin.id }] : []);
    default: return rows([]);
  }
}
