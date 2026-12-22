import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

async function load(file, imports = {}) {
  const source = await readFile(new URL("../src/lib/grocery/" + file + ".ts", import.meta.url), "utf8");
  let { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  });
  for (const [name, url] of Object.entries(imports)) {
    outputText = outputText.replaceAll(JSON.stringify(name), JSON.stringify(url));
  }
  return "data:text/javascript," + encodeURIComponent(outputText);
}

const packaging = await load("packaging");
const { formatStoreQuantity, groupGroceryRows } = await import(packaging);
const mock = "data:text/javascript," + encodeURIComponent(`
  export let requests = [];
  let response;
  export function configure(output) { requests = []; response = output; }
  export function consumeAiTaskThrottle() { return true; }
  export async function runCloudflareTask(task, options) {
    requests.push([task, JSON.parse(options.messages[1].content)]);
    return response;
  }
`);
const ai = await import(mock);
const planner = await load("planner", {
  "./packaging": packaging,
  "server-only": "data:text/javascript,export{}",
  "zod": import.meta.resolve("zod"),
  "@/lib/ai/cloudflare": mock,
  "@/lib/ai/throttle": mock,
});
const { planGroceries } = await import(planner);
const { addRecipeIngredientsForUser } = await import(await load("service", {
  "server-only": "data:text/javascript,export{}",
  "./packaging": packaging,
  "./planner": planner,
  "./category": await load("category"),
}));
const ing = (item, quantity = null, unit = null, recipe_id = "private") => ({ item, quantity, unit, recipe_id });
const plan = (...rows) => planGroceries(rows, "user");
const display = row => formatStoreQuantity({ ...row, recipe_id: "private" });

test("butter shows a stick, summing before rounding", async () => {
  const butter = ing("butter", "4", "tablespoons");
  const [row] = await plan(butter);
  assert.deepEqual(display(row), { name: "butter", quantity: "1", unit: "stick" });
  const [combined] = await plan(butter, ing("butter, melted", "¼", "cup", "second"));
  assert.equal(combined.quantity, "1");
  assert.equal(combined.recipeIds.size, 2);
  assert.equal(display(combined).quantity, "1");
});

test("reuse citrus within a recipe and keep bottled juice separate", async () => {
  const rows = await plan(ing("zest of an orange"), ing("juice of that orange"), ing("bottled orange juice", "1", "cup"));
  assert.equal(rows.length, 2);
  assert.equal(rows.find(row => row.name === "orange").quantity, "1");
  const [lemons] = await plan(ing("lemon zest", "1", "tbsp"), ing("juice of 2 lemons"), ing("lemon zest", "1", null, "second"));
  assert.equal(lemons.quantity, "3");
});

test("distinct groceries stay distinct and package size is visible", async () => {
  const rows = await plan(ing("peanut butter", "2", "tbsp"), ing("unsalted butter", "2", "tbsp"),
    ing("olive oil", "1", "cup"), ing("canola oil", "1", "cup"), ing("flour", "2", "cups"));
  assert.equal(rows.length, 5);
  assert.equal(display(rows[0]).unit, "jar");
  assert.equal(display(rows[4]).unit, "bag");
  assert.equal(display(rows[4]).size, "5 lb");
});

test("one AI call estimates yields without sending identifiers or quantities", async () => {
  ai.configure({ success: true, output: JSON.stringify({ estimates: [
    { id: 0, unit: "bulb", yield: 10 }, { id: 1, unit: "bunch", yield: 1.5 },
  ] }) });
  const rows = await plan(ing("garlic", "12", "cloves"), ing("chopped parsley", "½", "cup"), ing("butter", "1", "tbsp"));
  assert.deepEqual(ai.requests, [["groceryPlanning", [
    { id: 0, item: "garlic", measure: "clove", unit: "bulb" },
    { id: 1, item: "parsley", measure: "cup", unit: "bunch" },
  ]]]);
  assert.equal(display(rows[0]).quantity, "2");
  assert.equal(display(rows[1]).unit, "bunch");
});

test("unavailable, malformed and implausible estimates keep recipe amounts", async () => {
  for (const output of [null, "bad", { estimates: [{ id: 0, unit: "bulb", yield: 100 }] },
    { estimates: [{ id: 0, unit: "each", yield: 10 }] }]) {
    ai.configure(output && { success: true, output });
    const [row] = await plan(ing("garlic", "3", "cloves"));
    assert.equal(row.quantity, "3");
    assert.equal(row.unit, "clove");
  }
});

test("small butter amounts do not round up twice", async () => {
  const [row] = await plan(ing("butter", "1", "tbsp"), ing("butter", "7", "tbsp"));
  assert.equal(display(row).quantity, "1");
  assert.equal(display(row).unit, "stick");
});

test("measured juice pairs with zest only for the same recipe", async () => {
  const rows = await plan(ing("orange juice", "¼", "cup"), ing("orange zest", "1", "tbsp"), ing("orange juice", "1", "cup", "other"));
  assert.equal(rows.length, 2);
  assert.equal(rows.find(row => row.name === "orange").quantity, "1");
});

test("pantry purchases use store containers for new and previously saved lists", async () => {
  for (const [name, quantity, unit, pack, size] of [
    ["salt", "1/2", "tsp", "container"],
    ["granulated sugar", "0.33", "lb", "bag", "4 lb"],
    ["confectioners sugar", "0.59", "lb", "bag", "2 lb"],
    ["extra-virgin olive oil", "1/2", "cup", "bottle", "16 fl oz"],
    ["pure vanilla extract", "1", "tsp", "bottle", "2 fl oz"],
    ["all-purpose flour", "0.62", "lb", "bag", "5 lb"],
    ["baking soda", "1/2", "tsp", "box"],
    ["ground black pepper", "1/4", "teaspoon", "jar"],
  ]) {
    const [row] = await plan(ing(name, quantity, unit));
    const expected = { name, quantity: "1", unit: pack, ...(size ? { size } : {}) };
    assert.deepEqual(display(row), expected);
    assert.deepEqual(display({ name, quantity, unit }), expected);
  }
});

test("package size stays separate from count and manual entries keep their units", () => {
  const sugar = { name: "granulated sugar", quantity: "5", unit: "lb" };
  assert.deepEqual(display(sugar), { name: sugar.name, quantity: "2", unit: "bags", size: "4 lb each" });
  assert.deepEqual(formatStoreQuantity({ ...sugar, recipe_id: null }), sugar);
  assert.deepEqual(display({ name: "ground beef", quantity: ".33", unit: "lb" }),
    { name: "ground beef", quantity: "6", unit: "oz" });
});

function groceryFixture(recipes, items) {
  return {
    from(table) {
      let filters = {};
      let patch;
      const select = () => items.filter(row => Object.entries(filters).every(([k, v]) => row[k] === v));
      return {
        select() { return this; },
        eq(key, value) { filters[key] = value; return this; },
        single() { return { data: { household_id: "home" } }; },
        order() { return { data: recipes[filters.recipe_id] }; },
        insert(rows) {
          assert.equal(table, "grocery_items");
          for (const row of rows) items.push({ ...row, id: String(items.length), checked: false });
          return {};
        },
        update(values) { patch = values; return this; },
        then(resolve) {
          assert.equal(table, "grocery_items");
          assert.equal(filters.household_id, "home");
          assert.equal(filters.checked, false);
          const data = select();
          if (patch) for (const row of data) Object.assign(row, patch);
          resolve({ data });
        },
      };
    },
  };
}

test("separate recipe imports add raw counts before packaging and reuse pantry products", async () => {
  ai.configure(null);
  const items = [];
  const db = groceryFixture({
    first: [ing("eggs", "8"), ing("salt", "1/2", "tsp"), ing("pure vanilla extract", "1", "tsp")],
    second: [ing("egg", "4", "large"), ing("kosher salt", "2", "tsp"),
      ing("flaky sea salt for garnishing", "1", "tsp"), ing("vanilla extract", "1", "tbsp")],
    third: [ing("large eggs", "1"), ing("vanilla", "2", "fl oz")],
  }, items);
  for (const recipe of ["first", "second"]) {
    assert.equal((await addRecipeIngredientsForUser(db, "user", recipe)).success, true);
  }
  assert.equal(items.length, 3);
  assert.deepEqual(items.map(display), [
    { name: "eggs", quantity: "1", unit: "dozen" },
    { name: "salt", quantity: "1", unit: "container" },
    { name: "pure vanilla extract", quantity: "1", unit: "bottle", size: "2 fl oz" },
  ]);
  await addRecipeIngredientsForUser(db, "user", "third");
  assert.equal(items.length, 3);
  assert.equal(items[0].quantity, "13");
  assert.equal(display(items[0]).quantity, "2");
  assert.equal(display(items[2]).quantity, "2");
});

test("legacy grocery rows group without changing source records or merging checked or manual items", () => {
  const old = [
    ["eggs", "2", null], ["eggs", "4", "large"], ["kosher salt", "1", "tsp"],
    ["flaky sea salt for garnishing", "1", "tsp"], ["salt", "1/2", "tsp"],
    ["vanilla extract", "1", "tsp"], ["pure vanilla extract", "1", "tsp"],
    ["eggs", "12", null], ["eggs", "2", null],
  ].map(([name, quantity, unit], id) => ({
    id, name, quantity, unit, checked: id === 7, recipe_id: id === 8 ? null : "r",
    meal_days: [id % 2 ? "Tuesday" : "Monday"],
  }));
  const rows = groupGroceryRows(old);
  assert.deepEqual(rows.map(row => row.sourceIds), [[0, 1], [2, 3, 4], [5, 6], [7], [8]]);
  assert.equal(rows[0].quantity, "6");
  assert.deepEqual(rows[0].meal_days, ["Monday", "Tuesday"]);
  assert.equal(old[0].quantity, "2");
});

test("AI selects only offered pairs and never sees IDs, notes or manual items", async () => {
  const prior = [
    { name: "green onions", unit: "bunch", quantity: "1", recipe_id: "private", notes: "secret" },
    { name: "organic apples", unit: null, quantity: "2", recipe_id: null },
  ];
  ai.configure({ success: true, output: { matches: [0, 21] } });
  const rows = await planGroceries([ing("scallions", "1", "bunch"), ing("apple", "1")], "user", prior);
  assert.equal(rows[0].name, "green onion");
  assert.deepEqual(ai.requests, [["groceryPlanning", [{ id: 0, target: "green onion", incoming: "scallion" }]]]);
  ai.configure({ success: true, output: "invalid" });
  const fallback = await planGroceries([ing("scallion", "1", "bunch")], "user", prior);
  assert.equal(fallback[0].name, "scallion");
});

test("distinct ingredients remain separate even with an over-eager model", async () => {
  ai.configure({ success: true, output: { matches: [0, 1, 2] } });
  const rows = await plan(...["salt", "garlic salt", "vanilla extract", "vanilla bean paste",
    "eggs", "egg whites", "unsalted butter", "salted butter", "powdered sugar", "brown sugar"].map(name => ing(name, "1")));
  assert.equal(rows.length, 10);
  assert.equal(ai.requests.length, 0);
});
