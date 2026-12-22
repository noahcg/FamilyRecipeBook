import type { GroceryItem } from "@/lib/types";

const COMMON_INGREDIENT_PREFIXES = [
  "fresh",
  "large",
  "small",
  "medium",
  "ripe",
  "minced",
  "chopped",
  "sliced",
  "grated",
  "shredded",
];

const UNIT_ALIASES: Record<string, string> = {
  teaspoon: "tsp",
  teaspoons: "tsp",
  tablespoon: "tbsp",
  tablespoons: "tbsp",
  cup: "cup",
  cups: "cup",
  ounce: "oz",
  ounces: "oz",
  pound: "lb",
  pounds: "lb",
  lbs: "lb",
  gram: "g",
  grams: "g",
  kilogram: "kg",
  kilograms: "kg",
  milliliter: "ml",
  milliliters: "ml",
  liter: "l",
  liters: "l",
  stick: "stick",
  sticks: "stick",
  sprigs: "sprig",
  stalks: "stalk",
  clove: "clove",
  cloves: "clove",
  can: "can",
  cans: "can",
  jar: "jar",
  jars: "jar",
  package: "package",
  packages: "package",
  pkg: "package",
  bag: "bag",
  bags: "bag",
  bunch: "bunch",
  bunches: "bunch",
  dozen: "dozen",
};

const COUNT_UNITS = new Set([
  "",
  "count",
  "ct",
  "piece",
  "pieces",
  "whole",
  "clove",
  "can",
  "jar",
  "package",
  "bag",
  "bunch",
  "dozen",
]);

export interface NormalizedGroceryIngredient {
  name: string;
  quantity: string | null;
  unit: string | null;
}

interface StoreQuantity {
  size?: string;
  quantity: string | null;
  unit: string | null;
  name: string;
}

interface Rule {
  match: string[];
  conversions: Partial<Record<string, number>>;
  storageUnit: string;
  packageSize: number;
  packageUnit: string;
}

const liquidOunces = { tsp: 1 / 6, tbsp: 0.5, cup: 8, oz: 1, "fl oz": 1, ml: 1 / 29.57, l: 33.814 };

const PACKAGE_RULES: Rule[] = [
  {
    match: ["vanilla", "vanilla extract", "pure vanilla extract", "almond extract", "pure almond extract"],
    conversions: liquidOunces,
    storageUnit: "oz",
    packageSize: 2,
    packageUnit: "fl oz bottle",
  },
  {
    match: ["peanut butter", "almond butter", "cashew butter"],
    conversions: { tbsp: 0.56, tsp: 0.56 / 3, cup: 9, oz: 1, g: 1 / 28.35, lb: 16 },
    storageUnit: "oz",
    packageSize: 16,
    packageUnit: "oz jar",
  },
  {
    match: ["egg"],
    conversions: { "": 1, dozen: 12 },
    storageUnit: "count",
    packageSize: 12,
    packageUnit: "dozen",
  },
  {
    match: ["butter", "unsalted butter", "salted butter"],
    conversions: { stick: 1, tbsp: 1 / 8, tsp: 1 / 24, cup: 2, oz: 1 / 4, lb: 4, g: 1 / 113 },
    storageUnit: "stick",
    packageSize: 1,
    packageUnit: "stick",
  },
  {
    match: ["flour", "all-purpose flour", "all purpose flour", "bread flour"],
    conversions: { cup: 0.265, oz: 1 / 16, lb: 1, g: 1 / 454, kg: 2.205 },
    storageUnit: "lb",
    packageSize: 5,
    packageUnit: "lb bag",
  },
  {
    match: ["sugar", "granulated sugar"],
    conversions: { cup: 0.44, oz: 1 / 16, lb: 1, g: 1 / 454, kg: 2.205 },
    storageUnit: "lb",
    packageSize: 4,
    packageUnit: "lb bag",
  },
  {
    match: ["brown sugar", "powdered sugar", "confectioners sugar"],
    conversions: { cup: 0.47, oz: 1 / 16, lb: 1, g: 1 / 454, kg: 2.205 },
    storageUnit: "lb",
    packageSize: 2,
    packageUnit: "lb bag",
  },
  {
    match: ["rice", "white rice", "brown rice"],
    conversions: { cup: 0.41, oz: 1 / 16, lb: 1, g: 1 / 454, kg: 2.205 },
    storageUnit: "lb",
    packageSize: 2,
    packageUnit: "lb bag",
  },
  {
    match: ["oats", "rolled oats"],
    conversions: { cup: 0.2, oz: 1 / 16, lb: 1, g: 1 / 454 },
    storageUnit: "lb",
    packageSize: 1,
    packageUnit: "lb container",
  },
  {
    match: ["pasta", "spaghetti", "penne", "linguine", "fettuccine", "macaroni"],
    conversions: { oz: 1, lb: 16, g: 1 / 28.35 },
    storageUnit: "oz",
    packageSize: 16,
    packageUnit: "oz box",
  },
  {
    match: ["cheese", "cheddar", "mozzarella", "parmesan", "monterey jack", "swiss cheese", "cream cheese"],
    conversions: { cup: 4, oz: 1, lb: 16, g: 1 / 28.35 },
    storageUnit: "oz",
    packageSize: 8,
    packageUnit: "oz package",
  },
  {
    match: ["chocolate chips"],
    conversions: { cup: 6, oz: 1, lb: 16, g: 1 / 28.35 },
    storageUnit: "oz",
    packageSize: 12,
    packageUnit: "oz bag",
  },
  {
    match: ["broth", "stock", "chicken broth", "vegetable broth", "beef broth"],
    conversions: { cup: 8, oz: 1, pint: 16, quart: 32, ml: 1 / 29.57, l: 33.814 },
    storageUnit: "oz",
    packageSize: 32,
    packageUnit: "oz carton",
  },
  {
    match: ["milk", "whole milk", "cream", "heavy cream", "half-and-half", "buttermilk"],
    conversions: { cup: 8, oz: 1, pint: 16, quart: 32, gallon: 128, ml: 1 / 29.57, l: 33.814 },
    storageUnit: "oz",
    packageSize: 32,
    packageUnit: "oz carton",
  },
  {
    match: ["olive oil", "extra-virgin olive oil", "extra virgin olive oil", "vegetable oil", "canola oil", "avocado oil", "oil"],
    conversions: liquidOunces,
    storageUnit: "oz",
    packageSize: 16,
    packageUnit: "fl oz bottle",
  },
  {
    match: ["vinegar", "soy sauce", "hot sauce", "fish sauce"],
    conversions: liquidOunces,
    storageUnit: "oz",
    packageSize: 10,
    packageUnit: "fl oz bottle",
  },
  {
    match: ["tomato paste"],
    conversions: { tbsp: 0.5, cup: 8, oz: 1, can: 6 },
    storageUnit: "oz",
    packageSize: 6,
    packageUnit: "oz can",
  },
  {
    match: ["diced tomatoes", "tomato sauce", "crushed tomatoes", "coconut milk", "beans", "black beans", "chickpeas"],
    conversions: { cup: 8, oz: 1, can: 15 },
    storageUnit: "oz",
    packageSize: 15,
    packageUnit: "oz can",
  },
];

export function normalizeGroceryName(name: string): string {
  let normalized = name
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9\s&-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  for (const prefix of COMMON_INGREDIENT_PREFIXES) {
    normalized = normalized.replace(new RegExp(`^${prefix}\\s+`), "");
  }

  normalized = normalized.replace(/\s+for (?:garnishing|garnish|serving|finishing)$/, "").replace(/\s+to taste$/, "");
  if (/^(?:(?:fine|coarse|flaky|kosher|sea|table|iodized|pink|himalayan|flaked) )*salt(?: flakes)?$/.test(normalized)) return "salt";
  if (/^(?:pure |natural )?vanilla(?: extract)?$/.test(normalized)) return "vanilla extract";
  if (/^(?:(?:extra[- ]large|jumbo|large|medium|small|whole) )*eggs?$/.test(normalized)) return "egg";
  if (normalized === "extra virgin olive oil") return "extra-virgin olive oil";

  return normalized
    .replace(/\bcloves?\s+of\s+/g, "")
    .replace(/\bcans?\s+of\s+/g, "")
    .replace(/\bjars?\s+of\s+/g, "")
    .replace(/\bpackages?\s+of\s+/g, "")
    .replace(/\bbags?\s+of\s+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(tomato|potato)es$/, "$1")
    .replace(/ies$/, "y")
    .replace(/([^s])s$/, "$1");
}

export function formatGroceryName(name: string): string {
  const normalized = normalizeGroceryName(name);
  if (!normalized) return name.trim();

  if (normalized === "vanilla extract" && /^pure vanilla extract$/i.test(name.trim())) return "pure vanilla extract";
  if (normalized === "egg") return "eggs";
  if (normalized === "berry") return "berries";

  return normalized;
}

export function parseQuantity(value: string | null | undefined): number | null {
  if (!value) return null;
  const fractions: Record<string, string> = { "¼": "1/4", "½": "1/2", "¾": "3/4", "⅓": "1/3", "⅔": "2/3", "⅛": "1/8" };
  const trimmed = value.replace(/[¼½¾⅓⅔⅛]/g, (f) => " " + fractions[f]).trim();
  if (!trimmed) return null;

  if (/^(?:\d+|\d*\.\d+)$/.test(trimmed)) return Number(trimmed);
  if (/^\d+\/\d+$/.test(trimmed)) {
    const [numerator, denominator] = trimmed.split("/").map(Number);
    return denominator ? numerator / denominator : null;
  }

  const mixed = trimmed.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (mixed) {
    const whole = Number(mixed[1]);
    const numerator = Number(mixed[2]);
    const denominator = Number(mixed[3]);
    return denominator ? whole + numerator / denominator : null;
  }

  return null;
}

export function formatQuantity(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(6)));
}

function normalizeUnit(unit?: string | null) {
  const normalized = unit?.toLowerCase().trim().replace(/\.$/, "") ?? "";
  return UNIT_ALIASES[normalized] ?? normalized;
}

function findRule(name: string) {
  const normalized = normalizeGroceryName(name);
  return PACKAGE_RULES.find((rule) =>
    rule.match.some((match) => normalized === normalizeGroceryName(match))
  );
}

function convertByRule(quantity: number, unit: string, rule: Rule) {
  const cups = rule.conversions.cup;
  const conversion = rule.conversions[unit] ?? (cups && (unit === "tbsp" || unit === "tsp")
    ? cups / (unit === "tbsp" ? 16 : 48)
    : null);
  if (conversion == null) return null;
  return quantity * conversion;
}

export function normalizeRecipeIngredientForGrocery(ingredient: {
  item: string;
  quantity: string | null;
  unit: string | null;
}): NormalizedGroceryIngredient {
  let unit = normalizeUnit(ingredient.unit);
  const quantity = parseQuantity(ingredient.quantity);
  const item = ingredient.item
    .replace(/^(?:diced|whole) (?!tomato|milk|wheat|grain)/i, "")
    .replace(/,\s*(?:finely )?(?:chopped|diced|minced|sliced)$/i, "")
    .replace(/,?\s+(?:softened|melted|divided|at room temperature)$/i, "");
  const name = normalizeGroceryName(item);
  if (name === "egg" && /^(?:extra[- ]large|jumbo|large|medium|small|each|whole|count|ct|pieces?)(?: eggs?)?$/.test(unit)) unit = "";
  if (name === "salt") {
    // Ordinary cooking and finishing salts share one shopping reminder.
    return { name, quantity: "1", unit: "container" };
  }
  const rule = findRule(item);

  if (quantity != null && rule) {
    const converted = convertByRule(quantity, unit, rule);
    if (converted != null) {
      return {
        name: formatGroceryName(item),
        quantity: formatQuantity(converted),
        unit: rule.storageUnit === "count" ? null : rule.storageUnit,
      };
    }
  }

  if (unit === "dozen" && quantity != null) {
    return { name: formatGroceryName(item), quantity: formatQuantity(quantity * 12), unit: null };
  }

  if (quantity != null && COUNT_UNITS.has(unit)) {
    return {
      name: formatGroceryName(item),
      quantity: formatQuantity(quantity),
      unit: unit && unit !== "count" && unit !== "ct" && unit !== "whole" ? unit : null,
    };
  }

  return { name: formatGroceryName(item), quantity: ingredient.quantity || null, unit: unit || null };
}

// Reinterpret legacy recipe rows before comparing them with a new import.
export function purchaseForRow(row: Pick<GroceryItem, "name" | "quantity" | "unit" | "recipe_id">): NormalizedGroceryIngredient {
  const { name, quantity, unit } = row;
  if (!row.recipe_id) return { name, quantity, unit };
  return normalizeRecipeIngredientForGrocery({ item: name, quantity, unit });
}

export function mergePurchase(a: NormalizedGroceryIngredient, b: NormalizedGroceryIngredient) {
  if (normalizeGroceryName(a.name) !== normalizeGroceryName(b.name)) return;
  if (a.name === "salt" && a.unit === "container") return a;
  if (!a.quantity) return b;
  if (!b.quantity) return a;
  if (a.unit !== b.unit) return;
  const left = parseQuantity(a.quantity);
  const right = parseQuantity(b.quantity);
  if (left == null || right == null) return a.quantity === b.quantity ? a : undefined;
  const name = b.name === "pure vanilla extract" ? b.name : a.name;
  return { name, unit: a.unit, quantity: formatQuantity(left + right) };
}

// Older lists can already contain several records for one purchase. Keep their
// IDs so checking or removing the visible row acts on every source, even offline.
export function groupGroceryRows(items: GroceryItem[]) {
  const rows: (GroceryItem & { sourceIds: string[] })[] = [];
  const byName = new Map<string, typeof rows>();
  for (const item of items) {
    const purchase = purchaseForRow(item);
    if (!item.recipe_id) {
      rows.push({ ...item, sourceIds: [item.id] });
      continue;
    }
    const key = JSON.stringify([normalizeGroceryName(purchase.name), item.checked]);
    const group = byName.get(key) ?? [];
    const prior = group.find(row => mergePurchase(row, purchase));
    if (prior) {
      Object.assign(prior, mergePurchase(prior, purchase));
      prior.sourceIds.push(item.id);
      prior.meal_days = [...new Set([...(prior.meal_days ?? []), ...(item.meal_days ?? [])])];
      prior.notes = [...new Set([prior.notes, item.notes].filter(Boolean))].join(" · ") || null;
      continue;
    }
    const entry = { ...item, ...purchase, sourceIds: [item.id] };
    rows.push(entry);
    group.push(entry);
    byName.set(key, group);
  }
  return rows;
}

// For small pantry amounts, the container is more useful than a guessed weight.
function pantryContainer(name: string) {
  if (/\bsalt$/.test(name)) return "container";
  if (name === "baking soda" || name === "cornstarch") return "box";
  if (name === "baking powder" || name === "cocoa powder") return "can";
  if (/\b(pepper|paprika|cinnamon|nutmeg|cumin|turmeric|coriander|oregano|garlic powder|onion powder|chili powder|cayenne|seasoning|spice|pepper flake)$/.test(name)
      && !/\b(bell|sweet|poblano|jalapeno) pepper$/.test(name)) return "jar";
  if (/\b(extract|vinegar|syrup|honey|sauce|oil)$/.test(name)) return "bottle";
}

function purchase(name: string, count: number, unit: string | null, size?: string): StoreQuantity {
  const plural = unit === "bunch" ? "bunches" : unit === "box" ? "boxes" : unit + "s";
  return {
    name,
    quantity: String(count),
    unit: count > 1 && unit && unit !== "dozen" ? plural : unit,
    ...(size ? { size: count > 1 ? size + " each" : size } : {}),
  };
}

export function formatStoreQuantity(item: GroceryItem): StoreQuantity {
  const { name, quantity, unit } = item;
  const raw = { name, quantity, unit };
  if (!item.recipe_id) return raw;

  const amount = parseQuantity(quantity);
  const measure = normalizeUnit(unit);
  const container = pantryContainer(normalizeGroceryName(name));
  if (amount == null || amount <= 0) {
    return container && !measure ? purchase(name, 1, container) : raw;
  }

  // Older lists may still have cups or teaspoons stored in the row.
  const rule = findRule(name);
  if (rule) {
    const total = measure === rule.storageUnit ? amount : convertByRule(amount, measure, rule);
    if (total != null) {
      const count = Math.max(1, Math.ceil(total / rule.packageSize - 0.00001));
      const parts = rule.packageUnit.split(" ");
      const pack = parts.pop()!;
      return purchase(name, count, pack, parts.length ? rule.packageSize + " " + parts.join(" ") : undefined);
    }
  }

  if (container && ["tsp", "tbsp", "pinch", "dash", "cup", "to taste"].includes(measure)) {
    return purchase(name, 1, container);
  }
  if (measure === "lb" && !Number.isInteger(amount)) {
    return { name, quantity: String(Math.ceil(amount * 16)), unit: "oz" };
  }
  if (["oz", "g", "ml"].includes(measure)) {
    return { name, quantity: String(Math.ceil(amount)), unit: measure };
  }
  if (["", "each", "bunch", "head", "bulb", "can", "jar", "bag", "package", "bottle", "box", "container"].includes(measure)) {
    return purchase(name, Math.ceil(amount), measure === "each" ? null : measure || null);
  }
  return raw;
}
