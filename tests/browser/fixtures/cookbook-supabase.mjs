import { createServer } from "node:http";

const sharedId = "00000000-0000-4000-8000-000000000010";
const ownedId = "00000000-0000-4000-8000-000000000011";
const createdId = "00000000-0000-4000-8000-000000000012";

function json(response, value, status = 200) {
  response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
}

function cookbook(id, owner_id, title) {
  return { id, owner_id, title, icon: "bowl", cover_style: "#2F4F3F" };
}

createServer(async (request, response) => {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Headers", "*");
  const { pathname, searchParams } = new URL(request.url, "http://127.0.0.1");
  if (request.method === "OPTIONS" || pathname === "/health") return response.writeHead(204).end();

  const authorization = request.headers.authorization ?? "";
  const scenario = /^Bearer fixture-([1-7])$/.exec(authorization)?.[1];
  const id = scenario === "6" ? "2" : scenario;
  const insert = pathname === "/rest/v1/recipe_books" && request.method === "POST";
  if (insert && authorization === "Bearer smoke-server-key") {
    let body = "";
    for await (const chunk of request) body += chunk;
    const { owner_id: owner, title } = JSON.parse(body);
    if (owner.endsWith("4")) return json(response, { code: "P0001", message: "COOKBOOK_LIMIT_REACHED" }, 400);
    if (owner.endsWith("7")) return json(response, { code: "42501", message: "Cookbook creation was denied." }, 403);
    if (owner.endsWith("1") || owner.endsWith("3")) return json(response, cookbook(createdId, owner, title), 201);
    return json(response, { message: "Unexpected insert" }, 500);
  }
  if (searchParams.has("creation_token") && authorization === "Bearer smoke-server-key") return json(response, []);
  if (!id) return json(response, { message: "Fixture session required" }, 401);
  const userId = `00000000-0000-4000-8000-00000000000${id}`;
  if (pathname === "/auth/v1/user") {
    return json(response, { id: userId, email: "fixture@example.invalid", aud: "authenticated", app_metadata: {}, user_metadata: {} });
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
