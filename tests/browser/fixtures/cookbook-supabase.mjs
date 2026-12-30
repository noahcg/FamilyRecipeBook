import { preview } from "./preview.mjs";
import { setupAdmin } from "./setup-admin.mjs";
import { createServer } from "node:http";
import { onboardingFixture, createPreviewBook } from "./onboarding.mjs";

const sharedId = "00000000-0000-4000-8000-000000000010";
const ownedId = "00000000-0000-4000-8000-000000000011";
const createdId = "00000000-0000-4000-8000-000000000012";

function json(response, value, status = 200) {
  response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
}

function cookbook(id, owner_id, title) {
  return { id, owner_id, title, icon: "bowl", cover_style: "#2F4F3F" };
}

const deletionUser = "00000000-0000-4000-8000-000000000008";
const deletionBooks = [
  cookbook("00000000-0000-4000-8000-000000000081", deletionUser, "Weeknight Cookbook"),
  cookbook("00000000-0000-4000-8000-000000000082", deletionUser, "Weekend Cookbook"),
];
const deletionSessions = new Map();

async function deletionFixture(request, response, url, token, scenario) {
  if (!deletionSessions.has(token)) {
    const recipes = deletionBooks.map((book, index) => ({
      id: `00000000-0000-4000-8000-00000000009${index}`,
      book_id: book.id,
      created_by: deletionUser,
      title: "Tomato Soup",
      photo_url: "/images/entry/add-first.jpg",
      story: "We made this soup on the first cool evening of every autumn.",
      category: null,
      servings: 4,
      cook_minutes: 20,
      created_at: "2026-01-01T00:00:00Z",
    }));
    recipes.push({
      ...recipes[0], id: "00000000-0000-4000-8000-000000000092",
      title: "Sunday Stew", cook_minutes: 90,
    });
    deletionSessions.set(token, { recipes, books: [...deletionBooks] });
  }
  const { recipes, books } = deletionSessions.get(token);
  const { pathname, searchParams } = url;
  const bookId = searchParams.get("book_id")?.slice(3);
  const rowId = searchParams.get("id")?.slice(3);
  const rows = (items) => request.headers.accept === "application/vnd.pgrst.object+json"
    ? (items.length === 1 ? json(response, items[0]) : json(response, { code: "PGRST116", message: "Expected one row" }, 406))
    : json(response, items);

  switch (pathname) {
    case "/auth/v1/user":
      return json(response, { id: deletionUser, email: "recipe-fixture@example.invalid", email_confirmed_at: "2026-01-01T00:00:00Z", aud: "authenticated", app_metadata: {}, user_metadata: {} });
    case "/rest/v1/profiles":
      return rows([{ full_name: "Recipe Fixture", requires_profile_name: false }]);
    case "/rest/v1/billing_accounts":
      return rows([{ plan: "free", status: "free" }]);
    case "/rest/v1/recipe_books":
      return rows(books.filter((book) => !rowId || book.id === rowId));
    case "/rest/v1/book_members":
      return rows(books.filter((book) => book.id === bookId).map(() => ({ role: "keeper" })));
    case "/rest/v1/recipes": {
      const matchingRecipes = recipes.filter((recipe) =>
        (!bookId || recipe.book_id === bookId) && (!rowId || recipe.id === rowId)
      );
      if (request.method !== "DELETE") return rows(matchingRecipes);
      if (!bookId || !rowId) return json(response, { message: "Delete must target one book and recipe." }, 400);
      if (scenario === "failure") return json(response, { message: "Fixture could not delete this recipe." }, 409);
      for (const recipe of matchingRecipes) recipes.splice(recipes.indexOf(recipe), 1);
      if (scenario === "revoked") books.splice(books.findIndex((book) => book.id === bookId), 1);
      return rows(matchingRecipes.map(({ id }) => ({ id })));
    }
    case "/rest/v1/rpc/get_book_recipe_allowance": {
      let body = "";
      for await (const chunk of request) body += chunk;
      const { target_book_id } = JSON.parse(body);
      const used = recipes.filter((recipe) => recipe.book_id === target_book_id).length;
      return rows([{ is_free: true, used, recipe_limit: 50, remaining: 50 - used }]);
    }
    default:
      return rows([]);
  }
}

createServer(async (request, response) => {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Headers", "authorization, apikey, x-client-info, accept-profile, content-profile, content-type, prefer, accept, range, x-supabase-api-version");
  response.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, HEAD, OPTIONS");
  const url = new URL(request.url, "http://127.0.0.1");
  const { pathname, searchParams } = url;
  if (request.method === "OPTIONS" || pathname === "/health") return response.writeHead(204).end();

  if (pathname === "/preview" && process.env.ONBOARDING_PREVIEW === "1") return preview(response, url);
  if (await onboardingFixture(request, response, url)) return;
  if (setupAdmin(request, response, url)) return;
  const authorization = request.headers.authorization ?? "";
  const deletion = /^Bearer (delete-(normal|failure|revoked)-[a-f0-9-]+)$/.exec(authorization);
  if (deletion) return deletionFixture(request, response, url, deletion[1], deletion[2]);
  const scenario = /^Bearer fixture-([1-7])$/.exec(authorization)?.[1];
  const id = scenario === "6" ? "2" : scenario;
  const insert = pathname === "/rest/v1/recipe_books" && request.method === "POST";
  if (insert && authorization === "Bearer smoke-server-key") {
    let body = "";
    for await (const chunk of request) body += chunk;
    const data = JSON.parse(body);
    const preview = createPreviewBook(data);
    if (preview) return json(response, preview, 201);
    const { owner_id: owner, title } = data;
    if (owner.endsWith("4")) return json(response, { code: "P0001", message: "COOKBOOK_LIMIT_REACHED" }, 400);
    if (owner.endsWith("7")) return json(response, { code: "42501", message: "Cookbook creation was denied." }, 403);
    if (owner.endsWith("1") || owner.endsWith("3")) return json(response, cookbook(createdId, owner, title), 201);
    return json(response, { message: "Unexpected insert" }, 500);
  }
  if (searchParams.has("creation_token") && authorization === "Bearer smoke-server-key") return json(response, []);
  if (!id) return json(response, { message: "Fixture session required" }, 401);
  const userId = `00000000-0000-4000-8000-00000000000${id}`;
  if (pathname === "/auth/v1/user") {
    return json(response, { id: userId, email: "fixture@example.invalid", email_confirmed_at: "2026-01-01T00:00:00Z", aud: "authenticated", app_metadata: {}, user_metadata: {} });
  }
  if (pathname === "/rest/v1/profiles") return json(response, [{ full_name: "Cookbook Fixture", requires_profile_name: false }]);
  if (pathname === "/rest/v1/billing_accounts") {
    const plus = id === "3" || scenario === "6";
    return json(response, [{ plan: plus ? "plus" : "free", status: plus ? "active" : "free" }]);
  }
  if (pathname === "/rest/v1/recipe_books") {
    const ownsBook = id === "2" || id === "3";
    if (request.method === "HEAD") {
      if (id === "5") return response.writeHead(403).end();
      return response.writeHead(200, { "Content-Range": ownsBook ? "0-0/1" : "*/0" }).end();
    }
    const shared = cookbook(sharedId, "another-owner", "Family Favorites");
    return json(response, ownsBook ? [cookbook(ownedId, userId, "The Family Table"), shared] : [shared]);
  }
  return json(response, []);
}).listen(3102, "127.0.0.1");
