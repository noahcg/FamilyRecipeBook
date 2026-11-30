import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);
const source = await readFile(new URL("../src/components/recipe/RecipeForm.tsx", import.meta.url), "utf8");
// Exercise the real submit handler, following the existing importRecipePhoto tests.
const handler = source.slice(source.indexOf("  async function onSubmit("), source.indexOf("\n  return (\n    <form", source.indexOf("  async function onSubmit(")));
const compiled = ts.transpileModule(handler, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const validatorSource = await readFile(new URL("../src/lib/validators/recipe.ts", import.meta.url), "utf8");
const validators = {};
Function("exports", "require", ts.transpileModule(validatorSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(validators, require);

function form({ photo = false, edit = false, failure = "returned", optionalServicesFail = false, move = false, description = "", descriptionDirty = false } = {}) {
  const values = {
    title: "Family soup", story: "A family memory", description, source_name: "Family",
    servings: edit ? 4 : "", photo_url: photo ? "" : "https://example.invalid/existing.jpg",
    ingredients: [{ quantity: "2", unit: "cups", item: "Water", note: "Warm" }],
    instructions: [{ body: "Simmer.", group_label: "Soup" }],
  };
  const before = structuredClone(values);
  const writes = [], errors = [], navigations = [], moves = [];
  let uploads = 0, attempts = 0, preview;
  const save = async (...args) => {
    writes.push(args.at(-1));
    if (++attempts === 1) {
      if (failure === "network") throw new Error("Network stack details");
      return { success: false, error: "Please retry.", fieldErrors: failure === "validation" ? { title: "Check the title." } : undefined };
    }
    return { success: true, data: { id: "saved" } };
  };
  const deps = {
    initialPhotoFile: photo ? { name: "photo.jpg" } : null,
    userId: "keeper", unitSource: null, projectionMetric: false, recipeImportedViaUpload: false,
    setServerError: () => {}, showSaveFailure: result => errors.push(result),
    setValue: (path, value) => { values[path] = value; }, setPhotoPreview: value => { preview = value; },
    uploadRecipeImage: async () => { uploads++; return { url: "https://example.invalid/uploaded.jpg" }; },
    searchRecipeImages: async () => { if (optionalServicesFail) throw new Error("Photo service down"); return []; },
    dirtyFields: { description: descriptionDirty }, isEdit: edit, recipe: edit ? { id: "saved" } : undefined,
    resolvedSelectedBookId: move ? "target" : "book", bookId: "book", onSuccessRedirect: undefined,
    persistedBookId: { current: "book" },
    moveRecipeToBook: async (from, id, to) => { moves.push({ from, id, to }); return { success: true }; },
    createRecipe: save, updateRecipe: save,
    router: { push: path => navigations.push(path) },
  };
  const run = Function(...Object.keys(deps), `let photoFile = initialPhotoFile; function setPhotoFile(value) { photoFile = value; }\n${compiled}\nreturn onSubmit;`)(...Object.values(deps));
  return { values, before, writes, errors, navigations, moves, uploadCount: () => uploads, preview: () => preview, submit: () => run(validators.createRecipeSchema.parse(values)) };
}

for (const failure of ["returned", "validation", "network"]) {
  for (const edit of [false, true]) {
    test(`${edit ? "edit" : "create"} retains entered work and upload references after ${failure} failure, then retries`, async () => {
      const f = form({ photo: true, edit, failure });
      await f.submit();
      assert.deepEqual(f.navigations, []);
      assert.equal(f.errors.length, 1);
      if (failure === "network") {
        assert.match(f.errors[0].error, /changes are still here/);
        assert.doesNotMatch(f.errors[0].error, /stack/);
      }
      assert.deepEqual(f.values, { ...f.before, photo_url: "https://example.invalid/uploaded.jpg" });
      assert.equal(f.preview(), "https://example.invalid/uploaded.jpg");
      assert.equal(f.uploadCount(), 1);
      await f.submit();
      assert.equal(f.uploadCount(), 1, "retry reuses the completed upload");
      assert.deepEqual(f.writes[1], f.writes[0]);
      assert.equal(f.writes[1].servings, edit ? 4 : null);
      assert.deepEqual(f.navigations, ["/app/books/book/recipes/saved"]);
    });
  }
}

test("an unavailable optional photo service do not block the save boundary", async () => {
  const f = form({ optionalServicesFail: true });
  f.values.photo_url = "";
  f.values.description = "";
  await f.submit();
  assert.equal(f.writes.length, 1);
  assert.equal(f.writes[0].title, f.values.title);
  assert.equal(f.writes[0].photo_url, null);
});

test("retry after a confirmed cookbook move uses the recipe's current cookbook", async () => {
  const f = form({ edit: true, move: true });
  await f.submit();
  assert.equal(f.errors.length, 1);
  assert.deepEqual(f.navigations, []);
  await f.submit();
  assert.deepEqual(f.moves, [{ from: "book", id: "saved", to: "target" }]);
  assert.deepEqual(f.writes[1], f.writes[0]);
  assert.deepEqual(f.navigations, ["/app/books/target/recipes/saved"]);
});

test("description saves are driven only by the description field and preserve untouched text", async () => {
  for (const [edit, descriptionDirty, description, expected] of [
    [false, false, "", ""],
    [false, false, "   ", ""],
    [true, false, "My saved description", undefined],
    [true, true, "", ""],
    [true, true, "My edited draft", "My edited draft"],
  ]) {
    const f = form({ edit, descriptionDirty, description });
    await f.submit();
    assert.equal(f.writes.length, 1);
    assert.equal(f.writes[0].description, expected);
  }
});
