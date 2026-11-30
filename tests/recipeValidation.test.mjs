import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);
async function load(path, dependencies = {}) {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  Function("exports", "require", compiled)(exports, name => dependencies[name] ?? require(name));
  return exports;
}
const validators = await load("../src/lib/validators/recipe.ts");
const { createRecipeSchema, updateRecipeSchema } = validators;
const valid = { title: "Family soup", ingredients: [{ item: "Water" }], instructions: [{ body: "Simmer." }] };

// These cases previously coerced to zero (or rejected null), despite being optional.
test("unknown servings and numeric form text use a consistent optional contract", () => {
  for (const servings of ["", " \t\n", null]) {
    assert.equal(createRecipeSchema.parse({ ...valid, servings }).servings, null);
    assert.equal(updateRecipeSchema.parse({ servings }).servings, null);
  }
  assert.equal(createRecipeSchema.parse(valid).servings, undefined);
  assert.deepEqual(updateRecipeSchema.parse({ story: "A memory" }), { story: "A memory" });
  assert.deepEqual(updateRecipeSchema.parse({ servings: undefined }), { servings: undefined });
  for (const servings of [1, 4, 100, "4", " 4 ", "4.0"]) {
    assert.equal(createRecipeSchema.parse({ ...valid, servings }).servings, Number(servings));
  }
});

test("malformed servings cannot pass create or partial-update validation", () => {
  for (const servings of [0, -1, 1.5, 101, NaN, Infinity, -Infinity, "0", "-1", "1.5", "101", "no", "4 people", "NaN", "Infinity", "0x4", "1e999", true, false, [], [4], {}]) {
    for (const result of [createRecipeSchema.safeParse({ ...valid, servings }), updateRecipeSchema.safeParse({ servings })]) {
      assert.equal(result.success, false, String(servings));
      assert.match(validators.recipeValidationFailure(result.error).fieldErrors.servings, /serving count|servings/);
    }
  }
});

test("trimmed title boundaries and non-ASCII length match the form counter", () => {
  for (const title of ["a".repeat(200), "é".repeat(200), "🍲".repeat(200), `  ${"a".repeat(200)}  `]) {
    assert.equal(createRecipeSchema.parse({ ...valid, title }).title, title.trim());
    assert.equal(validators.recipeTitleLength(title), 200);
  }
  for (const title of ["a".repeat(201), "é".repeat(201), "🍲".repeat(200) + "a"]) {
    assert.equal(validators.recipeTitleLength(title), 201);
    assert.equal(updateRecipeSchema.safeParse({ title }).success, false);
    const result = createRecipeSchema.safeParse({ ...valid, title });
    assert.equal(result.success, false);
    assert.equal(validators.recipeValidationFailure(result.error).fieldErrors.title, validators.RECIPE_TITLE_LENGTH_MESSAGE);
  }
  for (const title of ["", " \t\n", null, 123]) {
    const result = createRecipeSchema.safeParse({ ...valid, title });
    assert.equal(result.success, false);
    assert.equal(validators.recipeValidationFailure(result.error).fieldErrors.title, validators.RECIPE_TITLE_REQUIRED_MESSAGE);
  }
});

test("other visible manual-field constraints also give plain-language feedback", () => {
  for (const input of [
    { description: "x".repeat(501) }, { story: "x".repeat(2001) },
    { source_name: "x".repeat(101) }, { prep_minutes: -1 }, { cook_minutes: 1.5 },
    { ingredients: [{ item: "x".repeat(201) }] }, { instructions: [{ body: "x".repeat(2001) }] },
  ]) {
    const result = createRecipeSchema.safeParse({ ...valid, ...input });
    assert.equal(result.success, false);
    for (const issue of result.error.issues) assert.doesNotMatch(issue.message, /Too small|Too big|expected/);
  }
});

async function actions({ rpcError = null } = {}) {
  const writes = [];
  const client = {
    from(table) {
      return {
        select() { return this; }, eq() { return this; }, neq() { return this; }, in() { return this; },
        insert: async () => ({ error: null }),
        single: async () => ({ data: table === "book_members" ? { role: "keeper" } : { ...valid, created_by: "keeper", servings: 4 } }),
        then(resolve) { resolve({ data: [], error: null }); },
      };
    },
    rpc: async (name, args) => {
      writes.push({ name, ...args });
      return { data: rpcError ? null : { id: "saved", ...args.p_fields }, error: rpcError };
    },
  };
  const actionsModule = await load("../src/lib/actions/recipes.ts", {
    "@/lib/instructionGroupSave": await load("../src/lib/instructionGroupSave.ts"),
    "next/cache": { revalidatePath() {} },
    "@/lib/supabase/server": { createClient: async () => client },
    "@/lib/auth": { requireUser: async () => ({ id: "keeper" }) },
    "@/lib/actions/recipeOriginals": {},
    "@/lib/actions/categories": { resolveCategoryIdForBook: async () => null },
    "@/lib/permissions": await load("../src/lib/permissions.ts"),
    "@/lib/validators/recipe": validators,
    "@/lib/entitlements": { assertCanCreateRecipe: async () => {}, EntitlementError: class extends Error {} },
  });
  return { ...actionsModule, writes };
}

test("actual server actions reject bypassed validation with field errors before persistence", async () => {
  const { createRecipe, updateRecipe, writes } = await actions();
  for (const input of [{ servings: 0 }, { servings: "bad" }, { servings: true }, { servings: Infinity }, { title: "a".repeat(201) }, { title: "  " }]) {
    const field = Object.keys(input)[0];
    for (const result of [await createRecipe("book", { ...valid, ...input }), await updateRecipe("book", "saved", input)]) {
      assert.equal(result.success, false);
      assert.ok(result.fieldErrors[field]);
      assert.doesNotMatch(JSON.stringify(result), /Too small|Too big|expected|ZodError|stack/);
    }
  }
  assert.deepEqual(writes, []);
});

test("actual save boundary preserves omitted servings and sends explicit clears", async () => {
  const { createRecipe, updateRecipe, writes } = await actions();
  for (const servings of ["", null, "4"]) {
    assert.equal((await createRecipe("book", { ...valid, servings })).success, true);
    assert.equal(writes.at(-1).p_fields.servings, servings === "4" ? 4 : null);
  }
  assert.equal((await createRecipe("book", { ...valid, title: "é".repeat(200) })).success, true);
  assert.equal(writes.at(-1).p_fields.title.length, 200);
  assert.equal((await updateRecipe("book", "saved", { story: "Still four" })).success, true);
  assert.equal(Object.hasOwn(writes.at(-1).p_fields, "servings"), false);
  for (const servings of ["", "  ", null, 4]) {
    assert.equal((await updateRecipe("book", "saved", { servings })).success, true);
    assert.equal(writes.at(-1).p_fields.servings, servings === 4 ? 4 : null);
  }
});

test("unexpected database errors never expose raw messages to the recipe form", async () => {
  const { createRecipe, updateRecipe } = await actions({ rpcError: { code: "23514", message: "Private database internals" } });
  for (const result of [await createRecipe("book", valid), await updateRecipe("book", "saved", { story: "Keep me" })]) {
    assert.equal(result.success, false);
    assert.match(result.error, /try again/);
    assert.doesNotMatch(result.error, /Private database/);
  }
});
