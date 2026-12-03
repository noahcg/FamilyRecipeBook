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
      RecipeStoryNote: load(path.join(root, "components/ui/RecipeStoryNote.tsx")).RecipeStoryNote,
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
const { PublicSharedRecipe } = load(path.join(root, "components/recipe/PublicSharedRecipe.tsx"));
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

for (const [view, render, target] of [
  ["cookbook", data => renderToStaticMarkup(React.createElement(RecipeDetail, {
    recipe: data, bookId: "book", userId: "keeper", userRole: "keeper",
    userReactions: { favorite: false }, ratingSummary: { average: 0, count: 0, userRating: 0 },
    homeRecipePinned: false, previousRecipe: null, nextRecipe: null,
  })), "instructions"],
  ["public share", data => renderToStaticMarkup(React.createElement(PublicSharedRecipe, {
    recipe: data, shareId: "public-share", authenticated: false, metricUnits: null,
  })), "ingredients"],
]) {
  test(`${view} renders a single authored story after the photo, title and credit`, () => {
    const story = "Abuela Inés cooked this every Sunday.\n\nShe said: «Buen provecho».\nThe end.";
    const html = render({
      ...recipe(null), story, description: "A short description", source_name: "Inés",
      photo_url: "/images/recipes/apple-pie.png",
    });
    assert.equal(html.split(story).length, 2);
    const markers = ["<img", "Family soup</h1>", "Inés", "The story behind the recipe", story, "A short description", "Ingredients</h2>"];
    if (view === "cookbook") markers.push("Rating");
    let previous = -1;
    for (const marker of markers) {
      const position = html.indexOf(marker);
      assert.ok(position > previous, `${marker} occurs in recipe reading order`);
      previous = position;
    }
    assert.doesNotMatch(html, /Jump to recipe/);
  });

  test(`${view} skips the story panel for empty values`, () => {
    for (const story of [undefined, null, "", " \n\t "]) {
      const html = render({ ...recipe(null), story });
      assert.doesNotMatch(html, /recipe-story-heading|Jump to recipe|<img/);
    }
  });

  test(`${view} links from above a long story to a focusable cooking heading`, () => {
    const story = "We always shared the first bowl. ".repeat(20);
    const html = render({ ...recipe(null), story });
    assert.match(html, new RegExp(`<a href="#${target}"[^>]*>Jump to recipe</a>`));
    assert.match(html, new RegExp(`<h2 id="${target}" tabindex="-1"`));
    assert.ok(html.indexOf("Jump to recipe") < html.indexOf(story));
  });
}
