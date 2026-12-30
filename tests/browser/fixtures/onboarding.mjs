import { randomUUID } from "node:crypto";

// Local Playwright accounts only. The session UUID keeps concurrent projects,
// retries and interactive previews completely independent of one another.
const sessions = new Map();
const codes = new Map();
const collection = {
  id: "00000000-0000-4000-8000-000000000070", slug: "weeknight-suppers",
  title: "Weeknight Suppers", description: "Simple meals for busy evenings.",
  published: true, recipe_count: 0, cover_style: "#2F4F3F",
};

function book(owner, title, role = "keeper") {
  return {
    id: owner.id, owner_id: role === "keeper" ? owner.id : "00000000-0000-4000-8000-000000000071",
    title, sharing_enabled: role !== "keeper", icon: "bowl", cover_style: "#2F4F3F",
    created_at: owner.created_at, members: [{ user_id: owner.id, role }],
  };
}

function account(id, scenario) {
  if (!sessions.has(id)) {
    const timestamp = scenario === "legacy" ? "2025-12-15T12:00:00Z" : new Date().toISOString();
    const row = {
      id, scenario, email: `cook-${id.slice(0, 8)}@example.invalid`, email_confirmed_at: timestamp,
      created_at: timestamp, completed_at: null, full_name: scenario === "google" ? "Alex Rivera" : null,
      token: id.replaceAll("-", "").repeat(2), book: null, attempts: 0,
    };
    if (scenario === "legacy") row.book = book(row, "Sunday Suppers");
    sessions.set(id, row);
  }
  return sessions.get(id);
}

export function listPreviewAccounts() {
  // Keep parallel Playwright sessions out of each other's admin results.
  if (process.env.ONBOARDING_PREVIEW !== "1") return [];
  return [...sessions.values()].map(({ id, email, email_confirmed_at, created_at, full_name, completed_at, scenario }) =>
    ({ id, email, email_confirmed_at, created_at, full_name, completed_at, historical: scenario === "legacy" }));
}

export function createPreviewBook({ owner_id, title, sharing_enabled, cover_style, creation_token }) {
  const row = sessions.get(owner_id);
  if (!row?.full_name) return null;
  if (!row.book) {
    row.book = { ...book(row, title), sharing_enabled, cover_style, creation_token };
    row.completed_at = new Date().toISOString();
  }
  return row.book;
}

async function body(request) {
  let data = "";
  for await (const chunk of request) data += chunk;
  return JSON.parse(data || "{}");
}

export async function onboardingFixture(request, response, { pathname, searchParams }) {
  const auth = request.headers.authorization;
  const match = /^Bearer setup-(fresh|google|invited|legacy|collection|link|failure)-([0-9a-f-]{36})$/.exec(auth);
  const field = (key) => searchParams.get(key)?.slice(3);
  const send = (value, status = 200) => {
    response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
    return true;
  };
  const rows = (list) => {
    if (request.method === "HEAD") {
      response.writeHead(200, { "Content-Range": list.length ? "0-0/1" : "*/0" }).end();
      return true;
    }
    if (request.headers.accept === "application/vnd.pgrst.object+json") {
      return list.length === 1 ? send(list[0]) : send({ code: "PGRST116", message: "Expected one row" }, 406);
    }
    return send(list);
  };

  // The test provider only accepts the reserved example.invalid domain.
  if (request.method === "POST" && ["/auth/v1/otp", "/auth/v1/verify"].includes(pathname)) {
    const { email, token } = await body(request);
    if (!/^[a-z0-9.+_-]+@example\.invalid$/i.test(email)) return send({ message: "Use the sample address." }, 400);
    if (pathname === "/auth/v1/otp") {
      let row = [...sessions.values()].find((item) => item.email === email);
      if (!row) {
        row = account(randomUUID(), "fresh");
        row.email = email;
        row.email_confirmed_at = null;
      }
      codes.set(email, row.id);
      return send({});
    }
    const row = sessions.get(codes.get(email));
    if (!row || token !== "123456") return send({ code: "otp_expired", message: "Invalid test code." }, 403);
    codes.delete(email);
    row.email_confirmed_at ??= new Date().toISOString();
    return send({
      access_token: `setup-fresh-${row.id}`, token_type: "bearer", refresh_token: "fixture-refresh", expires_in: 3600,
      user: { id: row.id, email, aud: "authenticated", app_metadata: {}, user_metadata: {}, email_confirmed_at: row.email_confirmed_at },
    });
  }

  if (!match && auth !== "Bearer smoke-server-key") return false;
  if (!match && (request.method === "POST" || ![
    "/rest/v1/recipe_books", "/rest/v1/book_members", "/rest/v1/billing_accounts",
    "/rest/v1/book_invitations", "/rest/v1/book_invitation_links", "/rest/v1/recipes",
  ].includes(pathname))) return false;
  const token = field("token");
  const invitationQuery = pathname === "/rest/v1/book_invitations" || pathname === "/rest/v1/book_invitation_links";
  if (!match && invitationQuery && token && /^[0-9a-f]{64}$/.test(token) && token.slice(0, 32) === token.slice(32)) {
    const id = token.slice(0, 32).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
    const row = account(id, pathname.endsWith("_links") ? "link" : "invited");
    return rows([invitation(row)]);
  }
  const requested = (field("email") && [...sessions.values()].find((u) => u.email === field("email"))?.id) ?? field("book_id") ?? field("id") ?? field("user_id") ?? field("owner_id");
  const row = match ? account(match[2], match[1]) : sessions.get(requested);
  if (!row) return false;
  const { id, email, email_confirmed_at, created_at } = row;
  const profile = () => ({ id, full_name: row.full_name, requires_profile_name: row.scenario !== "legacy" });

  switch (pathname) {
    case "/auth/v1/user":
      return send({ id, email, email_confirmed_at, created_at, aud: "authenticated", app_metadata: {}, user_metadata: {} });
    case "/auth/v1/logout":
      return send({});
    case "/rest/v1/profiles":
      if (request.method === "PATCH") {
        row.full_name = (await body(request)).full_name;
        if (row.book && row.full_name) row.completed_at ??= new Date().toISOString();
      }
      return rows([profile()]);
    case "/rest/v1/billing_accounts":
      return rows([{ user_id: id, plan: "free", status: "free" }]);
    case "/rest/v1/recipe_books":
      return rows(row.book && (!field("owner_id") || field("owner_id") === row.book.owner_id)
        ? [{ ...row.book, members: row.book.members.map(m => ({ ...m, profile: profile() })) }] : []);
    case "/rest/v1/book_members":
      return rows(row.book?.members.map(m => ({ ...m, book_id: row.book.id })) ?? []);
    case "/rest/v1/book_invitations":
      return rows(["invited", "failure"].includes(row.scenario) && !row.book ? [invitation(row)] : []);
    case "/rest/v1/rpc/accept_book_invitation":
    case "/rest/v1/rpc/accept_book_invitation_link":
      if (!row.full_name || (await body(request)).invitation_token !== row.token) return send({ message: "Invalid invitation." }, 400);
      if (row.scenario === "failure" && row.attempts++ === 0) return send({ message: "Could not join. Please try again." }, 409);
      row.book = book(row, "The Family Table", "family");
      row.completed_at ??= new Date().toISOString();
      return send(row.book.id);
    case "/rest/v1/rpc/get_book_recipe_allowance":
      return rows([{ is_free: true, used: 0, recipe_limit: 50, remaining: 50 }]);
    case "/rest/v1/rpc/can_invite_to_book":
      return send(row.book?.owner_id === id);
    case "/rest/v1/rpc/has_completed_onboarding":
      return send(Boolean(row.completed_at));
    case "/rest/v1/official_collection_readers":
      if (request.method === "DELETE") row.collection = false;
      return rows([]);
    case "/rest/v1/rpc/official_collection_preview":
      return rows([collection]);
    case "/rest/v1/rpc/official_collection_library":
      return rows(row.collection ? [collection] : []);
    case "/rest/v1/rpc/official_collection_recipes":
      return send({ recipes: [], total: 0 });
    case "/rest/v1/rpc/join_official_collection":
      if (!row.full_name) return send({ message: "Name required." }, 400);
      row.collection = true;
      row.completed_at ??= new Date().toISOString();
      return send(null);
    default:
      return rows([]);
  }
}

function invitation(row) {
  return {
    book_id: row.id, email: row.email, token: row.token, role: "family",
    expires_at: new Date(Date.now() + 86400000).toISOString(), accepted_at: row.book ? row.completed_at : null,
    cancelled_at: null, inviter: { full_name: "Anna" },
    recipe_books: { title: "The Family Table", sharing_enabled: true },
  };
}
