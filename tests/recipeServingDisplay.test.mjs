import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const require = createRequire(import.meta.url);
const root = new URL("../src/", import.meta.url).pathname;
const cache = new Map();
const empty = () => null;
const isolatedChildren = new Set(["./OfflineRecipeButton", "./RecipeShareDialog", "./RecipeOriginalsDrawer", "./HomeRecipeButton", "@/components/moderation/ReportContentButton"]);
function load(file) {
  if (cache.has(file)) return cache.get(file);
  const exports = {};
  cache.set(file, exports);
  const code = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  Function("exports", "require", code)(exports, name => {
    if (name === "next/navigation") return { useRouter: () => ({}) };
    if (name === "next/link") return { default: ({ children, ...props }) => React.createElement("a", props, children), __esModule: true };
    if (name === "@/lib/context/AccountContext") return { useAccount: () => ({ plan: "free", metricUnits: false }) };
    if (name.startsWith("@/lib/actions/")) return {};
    if (isolatedChildren.has(name)) return new Proxy({}, { get: () => empty });
    if (name === "@/components/ui") return {
      Button: load(path.join(root, "components/ui/Button.tsx")).Button,
      Textarea: load(path.join(root, "components/ui/Textarea.tsx")).Textarea,
      Dialog: empty,
    };
    if (name.startsWith("@/") || name.startsWith(".")) {
      const base = name.startsWith("@/") ? path.join(root, name.slice(2)) : path.resolve(path.dirname(file), name);
      const local = [base, base + ".ts", base + ".tsx"].find(candidate => existsSync(candidate));
      if (local) return load(local);
    }
    return require(name);
  });
  return exports;
}
const { RecipeDetail } = load(path.join(root, "components/recipe/RecipeDetail.tsx"));
const { PrintableRecipe } = load(path.join(root, "components/recipe/PrintableRecipe.tsx"));
const { CollectionRecipe } = load(path.join(root, "components/collections/CollectionRecipe.tsx"));
const recipe = servings => ({
  id: "recipe", title: "Family soup", servings, created_by: "keeper", created_at: "2026-11-29T12:00:00Z",
  ingredients: [{ id: "ingredient", position: 1, quantity: "2", unit: "cups", item: "Water", group_label: null }],
  instructions: [{ id: "instruction", position: 1, body: "Simmer.", group_label: null }],
});

for (const servings of [null, 4]) {
  test(`recipe details render ${servings === null ? "unknown" : "known"} servings without guessed counts`, () => {
    const html = renderToStaticMarkup(React.createElement(RecipeDetail, {
      recipe: recipe(servings), bookId: "book", userId: "keeper", userRole: "keeper",
      userReactions: { favorite: false }, ratingSummary: { average: 0, count: 0, userRating: 0 },
      homeRecipePinned: false, previousRecipe: null, nextRecipe: null,
    }));
    assert.doesNotMatch(html, /NaN|Serves null|Serves undefined/);
    if (servings === null) {
      assert.match(html, /Not specified/);
      assert.match(html, /Servings needed to scale/);
      assert.doesNotMatch(html, /aria-haspopup="listbox"/);
    } else {
      assert.match(html, /Servings<\/dt><dd[^>]*>4<\/dd>/);
      assert.match(html, /aria-haspopup="listbox"/);
    }
    const collectionHtml = renderToStaticMarkup(React.createElement(CollectionRecipe, { collection: { id: "collection" }, recipe: recipe(servings) }));
    assert.match(collectionHtml, servings === null ? /Not specified/ : /Servings<\/dt><dd[^>]*>4<\/dd>/);
  });
}

test("print output omits unknown servings and scales known servings and quantities", () => {
  const unknown = renderToStaticMarkup(React.createElement(PrintableRecipe, { recipe: recipe(null) }));
  assert.doesNotMatch(unknown, /Serves|NaN|undefined/);
  const known = renderToStaticMarkup(React.createElement(PrintableRecipe, { recipe: recipe(4), servingScale: 2 }));
  assert.match(known, /Serves 8/);
  assert.match(known, /4 cups Water/);
});

test("public recipe renders with no description and shows only saved text when present", () => {
  const { PublicSharedRecipe } = load(path.join(root, "components/recipe/PublicSharedRecipe.tsx"));
  const render = description => renderToStaticMarkup(React.createElement(PublicSharedRecipe, {
    recipe: { ...recipe(null), description }, shareId: "public-share", authenticated: false, metricUnits: null,
  }));
  for (const description of [null, ""]) {
    const html = render(description);
    assert.match(html, /Family soup<\/h1>/);
    assert.doesNotMatch(html, /max-w-2xl text-lg leading-8/);
  }
  assert.match(render("Author’s saved description"), /Author’s saved description/);
});
