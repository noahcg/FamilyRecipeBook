import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const compile = source => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const adminSource = compile(await readFile(new URL("../src/lib/admin.ts", import.meta.url), "utf8"));
const routeSource = compile(await readFile(new URL("../src/app/api/native/admin-access/route.ts", import.meta.url), "utf8"));

function fixture({ user, error, allowlist = " admin@example.test " }) {
  const admin = {};
  new Function("require", "exports", "process", adminSource)(name => {
    if (name === "next/navigation" || name === "@/lib/auth") return {};
    throw new Error(name);
  }, admin, { env: { ADMIN_EMAILS: allowlist } });
  const route = {};
  const tokens = [];
  new Function("require", "exports", "process", routeSource)(name => {
    if (name === "next/server") return { NextResponse: { json: (body, options) => Response.json(body, options) } };
    if (name === "@/lib/admin") return admin;
    if (name === "@supabase/supabase-js") return {
      createClient: () => ({ auth: { async getUser(token) {
        tokens.push(token);
        return { data: { user }, error };
      } } }),
    };
    throw new Error(name);
  }, route, { env: {} });
  return { route, tokens };
}

test("native admin link permission is determined only from the authenticated user and server allowlist", async () => {
  for (const [user, error, auth, expectedStatus, expectedAdmin, allowlist] of [
    [{ email: "ADMIN@example.test" }, null, "Bearer verified", 200, true],
    [{ email: "family@example.test", user_metadata: { isAdmin: true } }, null, "Bearer verified", 200, false],
    [{ email: "admin@example.test" }, new Error("Invalid token"), "Bearer forged", 401, false],
    [null, null, "Bearer expired", 401, false],
    [{ email: "admin@example.test" }, null, "", 401, false],
    [{ email: "admin@example.test" }, null, "Bearer verified", 200, false, ""],
  ]) {
    const { route, tokens } = fixture({ user, error, allowlist });
    const response = await route.GET(new Request("https://example.test/api/native/admin-access?email=admin@example.test&isAdmin=true", {
      headers: auth ? { authorization: auth } : {},
    }));
    assert.equal(response.status, expectedStatus);
    assert.deepEqual(await response.json(), { isAdmin: expectedAdmin });
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(tokens.length, auth ? 1 : 0);
  }
});
