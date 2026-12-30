// This launcher lives only in the loopback test server, outside the app.
import { randomUUID } from "node:crypto";
import { listPreviewAccounts } from "./onboarding.mjs";
const scenarios = {
  code: ["Email sign-in", "Use the prefilled test email and code 123456."],
  fresh: ["Start a cookbook", "Try a blank name, then a first name or nickname."],
  google: ["Provider name", "Edit a prefilled name before creating a book."],
  invited: ["Pending invitation", "Join the family book or start your own."],
  link: ["Shared link", "Preview and explicitly join a cookbook."],
  failure: ["Interrupted join", "The first join fails. Refresh and try again."],
  collection: ["Official collection", "Add a collection without creating a personal cookbook."],
  legacy: ["Returning member", "Repair a missing name and return to the book."],
  admin: ["Admin", "Inspect completed and incomplete accounts, including your tests."],
};

export function preview(response, url) {
  const scenario = url.searchParams.get("start");
  if (Object.hasOwn(scenarios, scenario)) {
    const id = randomUUID();
    if (scenario === "code") {
      response.writeHead(303, {
        "Cache-Control": "no-store",
        "Set-Cookie": "sb-127-auth-token=; Max-Age=0; Path=/; SameSite=Lax",
        Location: "http://127.0.0.1:3100/sign-in?email=cook-" + id.slice(0, 6) + "@example.invalid",
      }).end();
      return;
    }
    const path = scenario === "admin" ? "/app/admin"
      : scenario === "collection" ? "/collections/weeknight-suppers"
      : scenario === "link" ? "/invite/link/" + id.replaceAll("-", "").repeat(2)
      : "/app";
    const session = {
      access_token: scenario === "admin" ? "fixture-admin" : `setup-${scenario}-${id}`,
      refresh_token: "fixture-refresh", expires_at: Math.floor(Date.now() / 1000) + 3600,
    };
    response.writeHead(303, {
      "Cache-Control": "no-store",
      "Set-Cookie": `sb-127-auth-token=base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}; SameSite=Lax; Path=/; Max-Age=3600`,
      Location: "http://127.0.0.1:3100" + path,
    }).end();
    return;
  }
  const accounts = listPreviewAccounts();
  const complete = accounts.filter((row) => row.completed_at).length;
  response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  response.end(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Home Cooked · Onboarding preview</title>
  <style>
    body{font:16px/1.5 system-ui;background:#faf5ec;color:#234637;margin:5vh auto;max-width:740px;padding:0 18px}
    h1{font:700 2rem Georgia;margin:.3em 0}small{font-weight:bold;color:#9f512d}
    main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(285px,100%),1fr));gap:12px}
    a{color:inherit;text-decoration:none;border:1px solid #dcd4c3;background:#fffdf9;border-radius:12px;padding:18px}
    a:hover,a:focus-visible{outline:2px solid #234637}strong{display:block;font-size:18px;margin-bottom:6px}
    p,span{color:#625f56}span{font-size:15px}
  </style>
  <small>HOME COOKED · LOCAL PREVIEW</small><h1>Try onboarding</h1>
  <p>Choose a test account. Each option opens a new tab and switches this browser’s active account. Finish one scenario before starting another. Refresh the app to resume.</p>
  <p><strong>${complete} finished · ${accounts.length - complete} in progress</strong> <a style="padding:5px 10px" href="/preview">Refresh counts</a></p>
  <main>${Object.entries(scenarios).map(([id,[label,description]]) =>
    `<a target="_blank" rel="noopener" href="?start=${id}"><strong>${label} →</strong><span>${description}</span></a>`).join("")}</main>
  <p>These accounts simulate sign-in. No real emails, notifications or payments are sent. Use sample names only. Restarting the preview clears sample data.</p></html>`);
}
