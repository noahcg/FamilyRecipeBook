"use client";

import { instructionNumbers } from "@/lib/instructionNumbering";
import { mediaUrl } from "@/lib/media";
import { Fragment, useEffect, useMemo, useState, useRef, type RefObject } from "react";
import { useForm, useFieldArray, useWatch, type FieldPath, type Resolver, type UseFormRegisterReturn } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowDown, ArrowUp, Camera, CheckCircle2, ChevronDown, ClipboardPaste, FileUp, GripVertical, ImagePlus, Plus, Search, Trash2, WandSparkles, X } from "lucide-react";
import { clsx } from "clsx";
import { Button, Input, Select, Textarea } from "@/components/ui";
import { improveRecipeImportWithOpenAI } from "@/lib/actions/recipeImageImport";
import { createRecipeSchema, recipeTitleLength, RECIPE_TITLE_MAX_LENGTH, RECIPE_TITLE_LENGTH_MESSAGE, type CreateRecipeInput } from "@/lib/validators/recipe";
import {
  createRecipe,
  createRecipesBatch,
  moveRecipeToBook,
  updateRecipe,
  type RecipeAssignmentOption,
} from "@/lib/actions/recipes";
import { uploadRecipeImage } from "@/lib/upload";
import {
  importRecipesWithLocalOcr,
  prepareRecipeImportImage,
  type ImportedRecipe,
} from "@/lib/imageImport";
import { searchRecipeImages } from "@/lib/actions/pexels";
import { generateRecipeDescription } from "@/lib/actions/recipeDescription";
import { formatDuration } from "@/lib/formatDuration";
import { parsePastedRecipe } from "@/lib/recipeTextImport";
import { importRecipeFiles, type NormalizedImportedRecipe } from "@/lib/recipeFileImport";
import { useUser } from "@/lib/hooks/useUser";
import { useAccount } from "@/lib/context/AccountContext";
import { hasUnitAdjustment, projectRecipeUnits, restoreUneditedSource } from "@/lib/recipeUnitProjection";
import type { BookCategory } from "@/lib/actions/categories";
import type { RecipeWithRelations } from "@/lib/types";
import type { RecipeImageCandidate } from "@/lib/pexelsSearch";

function getArrayErrorMessage(error: unknown) {
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    return typeof message === "string" ? message : null;
  }
  return null;
}

function RecipeTitleField({
  registration,
  length,
  error,
  hint,
}: {
  registration: UseFormRegisterReturn<"title">;
  length: number;
  error?: string;
  hint?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Input
        id="recipe-title"
        label="Recipe title"
        required
        placeholder="e.g. Grandma's Apple Pie"
        className={error ? "border-danger focus:border-danger" : undefined}
        aria-invalid={error ? "true" : undefined}
        aria-describedby={`recipe-title-count${error ? " recipe-title-error" : hint ? " recipe-title-hint" : ""}`}
        {...registration}
      />
      <div className="flex items-start gap-3 text-xs">
        <div className="min-w-0 flex-1">
          {error ? (
            <p id="recipe-title-error" role="alert" className="font-medium text-danger">{error}</p>
          ) : hint ? (
            <p id="recipe-title-hint" className="text-ink-soft">{hint}</p>
          ) : null}
        </div>
        <p id="recipe-title-count" className={clsx("shrink-0 whitespace-nowrap", length > RECIPE_TITLE_MAX_LENGTH ? "text-danger" : "text-ink-soft")}>
          {length} / {RECIPE_TITLE_MAX_LENGTH}
        </p>
      </div>
    </div>
  );
}

type DescriptionSource = Pick<CreateRecipeInput, "title" | "story" | "ingredients" | "instructions">;

function descriptionSourceFingerprint({ title, story, ingredients, instructions }: DescriptionSource) {
  return JSON.stringify([
    title,
    story ?? "",
    ingredients.map(({ item, quantity, unit, note, group_label }) =>
      [item, quantity ?? "", unit ?? "", note ?? "", group_label ?? ""]),
    instructions.map(({ body, group_label }) => [body, group_label ?? ""]),
  ]);
}

interface RecipeFormProps {
  bookId: string;
  categories: BookCategory[];
  bookOptions?: RecipeAssignmentOption[];
  recipe?: RecipeWithRelations;
  onSuccessRedirect?: string;
  hasOpenAIKey?: boolean;
  enablePasteEntry?: boolean;
}

type PasteDetails = {
  title?: string;
  prep_minutes?: number;
  cook_minutes?: number;
  servings?: number;
};

type IngredientKeypadField = "quantity" | "unit";

type IngredientKeypadTarget = {
  index: number;
  field: IngredientKeypadField;
};

const INGREDIENT_KEYPAD_UNITS = {
  imperial: ["tsp", "Tbsp", "oz", "lb", "can", "cup"],
  metric: ["mL", "L", "g", "kg", "can", "each"],
} as const;
const entryGridClassName = "grid min-w-0 grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[repeat(2,minmax(0,1fr))] lg:gap-12";
const entryCardClassName = "rounded-xl border border-line bg-card p-5 shadow-xs";
// Manual editor sections: one centered column of distinct cards.
const sectionCardClassName = "rounded-xl border border-line bg-card p-5 shadow-xs sm:p-6";
const sectionHeadingClassName = "text-sm font-semibold text-ink mb-3";
const entryCardHeaderClassName = "flex items-start gap-3";
const entryCardIconClassName =
  "mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-green-pale text-green-deep";

function duplicateImportKeys(recipes: NormalizedImportedRecipe[]) {
  const counts = new Map<string, number>();
  for (const recipe of recipes) {
    const key = `${recipe.title.toLowerCase().trim()}|${recipe.source_url?.toLowerCase().trim() ?? ""}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

function truncateImportValue(value: string | undefined, max: number) {
  if (!value) return undefined;
  return value.length > max ? value.slice(0, max).trim() : value;
}

function recipeChoiceLabel(title: string, index: number) {
  const withoutCaption = title.replace(/\s*\([^)]*\).*/, "").trim();
  return withoutCaption || `Recipe ${index + 1}`;
}

function validImportUrl(value: string | undefined) {
  if (!value) return undefined;
  try {
    return new URL(value).toString();
  } catch {
    return undefined;
  }
}

function importedRecipeToInput(recipe: NormalizedImportedRecipe, photoUrl?: string): CreateRecipeInput {
  return {
    title: truncateImportValue(recipe.title, 200) ?? "Imported recipe",
    description: truncateImportValue(recipe.description, 500),
    photo_url: photoUrl ?? null,
    source_name: truncateImportValue(recipe.source_name, 100),
    story: truncateImportValue(recipe.story || recipe.notes, 2000),
    prep_minutes: recipe.prep_minutes,
    cook_minutes: recipe.cook_minutes,
    servings: recipe.servings,
    category: truncateImportValue(recipe.category, 50),
    tags: recipe.tags.map((tag) => truncateImportValue(tag, 30)).filter((tag): tag is string => Boolean(tag)).slice(0, 10),
    import_method: "file_import",
    source_url: validImportUrl(recipe.source_url),
    import_source: truncateImportValue(recipe.import_source, 100),
    import_metadata: {
      ...recipe.import_metadata,
      unit_source_v1: { ingredients: recipe.ingredients, instructions: recipe.instructions },
    },
    nutrition: recipe.nutrition,
    ingredients: recipe.ingredients.length
      ? recipe.ingredients.map((ingredient) => ({
          quantity: truncateImportValue(ingredient.quantity, 20) ?? "",
          unit: truncateImportValue(ingredient.unit, 30) ?? "",
          item: truncateImportValue(ingredient.item, 200) ?? "Imported ingredient",
          note: truncateImportValue(ingredient.note, 200) ?? "",
          group_label: truncateImportValue(ingredient.group_label ?? undefined, 100) ?? null,
        }))
      : [{ quantity: "", unit: "", item: "Imported recipe", note: "", group_label: null }],
    instructions: recipe.instructions.length
      ? recipe.instructions.map((instruction) => ({
          body: truncateImportValue(instruction.body, 2000) ?? "Review imported instructions.",
          group_label: truncateImportValue(instruction.group_label ?? undefined, 100) ?? null,
        }))
      : [{ body: "Review imported instructions." }],
  };
}

function hasFieldValue(value: unknown) {
  return value !== undefined && value !== null && String(value).trim() !== "";
}


function ingredientKeypadTargetKey(target: IngredientKeypadTarget | null) {
  return target ? `${target.index}-${target.field}` : "";
}

function IngredientKeypad({
  containerRef,
  target,
  metricUnits,
  onInsert,
  onInsertUnit,
  onBackspace,
  onNext,
  onClose,
}: {
  containerRef: RefObject<HTMLDivElement | null>;
  target: IngredientKeypadTarget;
  metricUnits: boolean;
  onInsert: (text: string) => void;
  onInsertUnit: (unit: string) => void;
  onBackspace: () => void;
  onNext: () => void;
  onClose: () => void;
}) {
  const numberRows = [
    ["7", "8", "9"],
    ["4", "5", "6"],
    ["1", "2", "3"],
    metricUnits ? ["0", ".", "space"] : ["0", "space", "/"],
  ];
  const units = metricUnits ? INGREDIENT_KEYPAD_UNITS.metric : INGREDIENT_KEYPAD_UNITS.imperial;
  const unitRows = [
    units.slice(0, 2),
    units.slice(2, 4),
    units.slice(4, 6),
    ["Backspace", "Next"],
  ];
  const activeLabel = target.field === "quantity" ? "quantity" : "unit";

  return (
    <div ref={containerRef} className="absolute left-0 right-0 top-full z-40 mt-2 max-w-[25rem] rounded-md border border-line bg-card/95 p-2.5 shadow-[0_16px_38px_rgba(57,45,25,0.16)] backdrop-blur-xl sm:left-auto sm:right-7 sm:w-[24rem]">
      <div>
        <div className="mb-2.5 flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.08em] text-accent-cinnamon">
              Ingredient {target.index + 1}
            </p>
            <p className="mt-0.5 text-xs font-bold text-ink-muted">
              Editing {activeLabel}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close recipe keypad"
              className="grid size-7 place-items-center rounded-sm text-sm font-black text-ink-soft transition hover:bg-card-muted hover:text-ink"
            >
              ×
            </button>
          </div>
        </div>

        <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-1.5">
          <div className="grid grid-cols-3 gap-1.5">
            {numberRows.flat().map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => onInsert(key === "space" ? " " : key)}
                className="h-9 rounded-sm border border-line-soft bg-white-soft text-base font-bold text-ink shadow-xs transition hover:border-green-sage hover:bg-green-pale active:translate-y-px"
              >
                {key}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {unitRows.flat().map((key) => {
              const isCommand = key === "Backspace" || key === "Next";
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    if (key === "Backspace") onBackspace();
                    else if (key === "Next") onNext();
                    else onInsertUnit(key);
                  }}
                  className={clsx(
                    "h-9 whitespace-nowrap rounded-sm border px-1 text-xs font-extrabold shadow-xs transition active:translate-y-px",
                    isCommand
                      ? "border-green-deep bg-green-deep text-[11px] text-ink-inverse hover:bg-green-forest-dark"
                      : "border-line-soft bg-paper-warm text-green-deep hover:border-green-sage hover:bg-green-pale"
                  )}
                >
                  {key}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

export function RecipeForm({
  bookId,
  categories,
  bookOptions,
  recipe,
  onSuccessRedirect,
  hasOpenAIKey = false,
  enablePasteEntry = false,
}: RecipeFormProps) {
  const router = useRouter();
  const { metricUnits } = useAccount();
  const { userId } = useUser();
  const formRef = useRef<HTMLFormElement>(null);
  const saveErrorRef = useRef<HTMLParagraphElement>(null);
  const persistedBookId = useRef(bookId);
  const fileRef = useRef<HTMLInputElement>(null);
  const importFileRef = useRef<HTMLInputElement>(null);
  const ingredientKeypadRef = useRef<HTMLDivElement>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(recipe?.photo_url ?? null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [importFileName, setImportFileName] = useState<string | null>(null);
  const [importedRecipes, setImportedRecipes] = useState<ImportedRecipe[]>([]);
  const [activeImportedRecipeIndex, setActiveImportedRecipeIndex] = useState(0);
  const [confirmImportReplace, setConfirmImportReplace] = useState(false);
  const [photoImportReviewNotice, setPhotoImportReviewNotice] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importFiles, setImportFiles] = useState<File[]>([]);
  const [photoImportMode, setPhotoImportMode] = useState<"local" | "openai">("local");
  const photoImportBusy = useRef(false);
  const [importProgress, setImportProgress] = useState(0);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [isImportDragging, setIsImportDragging] = useState(false);
  const [importSource, setImportSource] = useState<"local" | "openai" | null>(null);
  const [recipeImportedViaUpload, setRecipeImportedViaUpload] = useState(
    recipe?.import_method === "image_upload"
  );
  const [serverError, setServerError] = useState<string | null>(null);
  const [photoCandidates, setPhotoCandidates] = useState<RecipeImageCandidate[]>([]);
  const [selectedPhotoCandidate, setSelectedPhotoCandidate] = useState<RecipeImageCandidate | null>(null);
  const [photoSearchError, setPhotoSearchError] = useState<string | null>(null);
  const [isSearchingPhotos, setIsSearchingPhotos] = useState(false);
  const isEdit = !!recipe;
  const showPasteEntry = enablePasteEntry && !isEdit;
  const [entryMode, setEntryMode] = useState<"manual" | "paste" | "import">("manual");
  const [pastedRecipe, setPastedRecipe] = useState("");
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [pasteSummary, setPasteSummary] = useState<string | null>(null);
  const [pasteDetails, setPasteDetails] = useState<PasteDetails>({});
  const fileImportRef = useRef<HTMLInputElement>(null);
  const fileImportResultsRef = useRef<HTMLElement>(null);
  const showFileImportResultsRef = useRef(false);
  const [fileImportRecipes, setFileImportRecipes] = useState<NormalizedImportedRecipe[]>([]);
  const [selectedImportIds, setSelectedImportIds] = useState<Set<string>>(new Set());
  const [expandedImportId, setExpandedImportId] = useState<string | null>(null);
  const [fileImportWarnings, setFileImportWarnings] = useState<string[]>([]);
  const [skippedImportFiles, setSkippedImportFiles] = useState<{ fileName: string; reason: string }[]>([]);
  const [fileImportError, setFileImportError] = useState<string | null>(null);
  const [isFileParsing, setIsFileParsing] = useState(false);
  const [isSavingImport, setIsSavingImport] = useState(false);
  useEffect(() => {
    if (!showFileImportResultsRef.current) return;
    showFileImportResultsRef.current = false;
    if (fileImportRecipes.length && window.matchMedia("(max-width: 1023px)").matches) {
      fileImportResultsRef.current?.focus({ preventScroll: true });
      fileImportResultsRef.current?.scrollIntoView({ block: "start" });
    }
  }, [fileImportRecipes]);
  const [activeIngredientKeypad, setActiveIngredientKeypad] = useState<IngredientKeypadTarget | null>(null);
  const [draggingIngredientIndex, setDraggingIngredientIndex] = useState<number | null>(null);
  const [dragOverIngredientIndex, setDragOverIngredientIndex] = useState<number | null>(null);
  const importedRecipe = importedRecipes[activeImportedRecipeIndex] ?? null;
  const initialUnitSource = useMemo(() => recipe ? {
    ingredients: recipe.ingredients.map((ingredient) => ({
      quantity: ingredient.quantity ?? "", unit: ingredient.unit ?? "", item: ingredient.item,
      note: ingredient.note ?? "", group_label: ingredient.group_label ?? null,
    })),
    instructions: recipe.instructions.map((instruction) => ({ body: instruction.body, group_label: instruction.group_label })),
  } : null, [recipe]);
  const [unitSource, setUnitSource] = useState<Pick<CreateRecipeInput, "ingredients" | "instructions"> | null>(initialUnitSource);
  const [projectionMetric, setProjectionMetric] = useState(metricUnits);
  const assignmentOptions = useMemo<RecipeAssignmentOption[]>(
    () =>
      bookOptions?.length
        ? bookOptions
        : [{ id: bookId, title: "This cookbook", role: "keeper", categories }],
    [bookId, bookOptions, categories]
  );
  const initialBookId = assignmentOptions.some((book) => book.id === bookId)
    ? bookId
    : assignmentOptions[0]?.id ?? bookId;
  const [selectedBookId, setSelectedBookId] = useState(initialBookId);
  const resolvedSelectedBookId = assignmentOptions.some((book) => book.id === selectedBookId)
    ? selectedBookId
    : initialBookId;
  const activeBook = assignmentOptions.find((book) => book.id === resolvedSelectedBookId) ?? assignmentOptions[0];
  const activeCategories = activeBook?.categories.length ? activeBook.categories : categories;
  const showCookbookPicker = assignmentOptions.length > 1;

  const {
    register,
    control,
    setValue,
    getValues,
    subscribe,
    handleSubmit,
    setError,
    formState: { dirtyFields, errors, isSubmitting },
  } = useForm<CreateRecipeInput>({
    resolver: zodResolver(createRecipeSchema) as Resolver<CreateRecipeInput>,
    mode: "onTouched",
    shouldFocusError: false,
    defaultValues: recipe
      ? {
          title: recipe.title,
          description: recipe.description ?? "",
          photo_url: recipe.photo_url ?? "",
          photo_source: recipe.photo_source ?? null,
          photo_author: recipe.photo_author ?? null,
          photo_author_url: recipe.photo_author_url ?? null,
          photo_source_url: recipe.photo_source_url ?? null,
          source_name: recipe.source_name ?? "",
          story: recipe.story ?? "",
          prep_minutes: recipe.prep_minutes ?? undefined,
          cook_minutes: recipe.cook_minutes ?? undefined,
          servings: recipe.servings,
          category: recipe.category?.name ?? "",
          tags: recipe.tags ?? [],
          import_method: recipe.import_method,
          source_url: recipe.source_url ?? "",
          import_source: recipe.import_source ?? "",
          import_metadata: recipe.import_metadata ?? {},
          nutrition: recipe.nutrition ?? {},
          ingredients: initialUnitSource?.ingredients.length
            ? projectRecipeUnits(initialUnitSource, metricUnits).ingredients
            : [{ quantity: "", unit: "", item: "", note: "", group_label: null }],
          instructions: initialUnitSource?.instructions.length
            ? projectRecipeUnits(initialUnitSource, metricUnits).instructions
            : [{ body: "" }],
        }
      : {
          title: "",
          description: "",
          photo_url: "",
          photo_source: null,
          photo_author: null,
          photo_author_url: null,
          photo_source_url: null,
          source_name: "",
          story: "",
          servings: null,
          tags: [],
          import_method: undefined,
          source_url: "",
          import_source: "",
          import_metadata: {},
          nutrition: {},
          ingredients: [{ quantity: "", unit: "", item: "", note: "", group_label: null }],
          instructions: [{ body: "" }],
        },
  });

  const {
    fields: ingredients,
    append: addIngredient,
    insert: insertIngredient,
    remove: removeIngredient,
    move: moveIngredient,
    replace: replaceIngredients,
  } = useFieldArray({ control, name: "ingredients" });

  const {
    fields: instructions,
    append: addInstruction,
    remove: removeInstruction,
    move: moveInstruction,
    replace: replaceInstructions,
  } = useFieldArray({ control, name: "instructions" });
  const [stepAnnouncement, setStepAnnouncement] = useState("");

  function updateInstructionOrder(from: number, to: number) {
    moveInstruction(from, to);
    setUnitSource((source) => {
      if (!source) return source;
      const steps = Array.from({ length: instructions.length }, (_, index) =>
        source.instructions[index] ?? { body: "" }
      );
      const [step] = steps.splice(from, 1);
      steps.splice(to, 0, step);
      return { ...source, instructions: steps };
    });
    setStepAnnouncement(`Step moved to position ${to + 1} of ${instructions.length} in the recipe.`);
  }

  function deleteInstruction(index: number) {
    removeInstruction(index);
    setUnitSource((source) => {
      if (!source) return source;
      const steps = Array.from({ length: instructions.length }, (_, stepIndex) =>
        source.instructions[stepIndex] ?? { body: "" }
      );
      steps.splice(index, 1);
      return { ...source, instructions: steps };
    });
  }

  const selectedCategory = useWatch({ control, name: "category" });
  const watchedTitle = useWatch({ control, name: "title" });
  const titleLength = recipeTitleLength(watchedTitle ?? "");
  const titleError = errors.title?.message ?? (titleLength > RECIPE_TITLE_MAX_LENGTH ? RECIPE_TITLE_LENGTH_MESSAGE : undefined);
  const watchedIngredients = useWatch({ control, name: "ingredients" });
  const watchedInstructions = useWatch({ control, name: "instructions" });
  const watchedStory = useWatch({ control, name: "story" });
  const [descriptionDraft, setDescriptionDraft] = useState<{ text: string; sourceKey: string | null } | null>(null);
  const [descriptionStatus, setDescriptionStatus] = useState("");
  const [descriptionRequestStale, setDescriptionRequestStale] = useState(false);
  const [descriptionError, setDescriptionError] = useState("");
  const [isSuggestingDescription, setIsSuggestingDescription] = useState(false);
  const descriptionRequestBusy = useRef(false);
  const descriptionSourceKey = descriptionSourceFingerprint({
    title: watchedTitle,
    story: watchedStory,
    ingredients: watchedIngredients,
    instructions: watchedInstructions,
  });
  const descriptionIsStale = descriptionDraft !== null && descriptionDraft.sourceKey !== descriptionSourceKey;
  const showDescriptionStaleMessage = !isSuggestingDescription && (descriptionIsStale || descriptionRequestStale);
  if (descriptionIsStale && descriptionDraft.sourceKey !== null && descriptionDraft.sourceKey !== getDescriptionSourceKey()) {
    // Field-array watches can briefly lag an import. Invalidate only once
    // the current values disagree, even if the author later reverts them.
    setDescriptionDraft({ ...descriptionDraft, sourceKey: null });
  }

  function getDescriptionSource(): DescriptionSource {
    const [title, story, ingredients, instructions] = getValues(["title", "story", "ingredients", "instructions"]);
    return { title, story, ingredients, instructions };
  }

  function getDescriptionSourceKey() {
    return descriptionSourceFingerprint(getDescriptionSource());
  }

  async function suggestDescription() {
    if (descriptionRequestBusy.current || isSubmitting) return;
    const source = getDescriptionSource();
    const sourceKey = descriptionSourceFingerprint(source);
    descriptionRequestBusy.current = true;
    setIsSuggestingDescription(true);
    setDescriptionRequestStale(false);
    setDescriptionError("");
    setDescriptionStatus("Preparing a suggestion…");

    let sourceChanged = false;
    const unsubscribe = subscribe({
      name: ["title", "story", "ingredients", "instructions"],
      formState: { values: true },
      callback: () => { sourceChanged ||= getDescriptionSourceKey() !== sourceKey; },
    });
    try {
      const result = await generateRecipeDescription({
        bookId: recipe ? persistedBookId.current : resolvedSelectedBookId,
        recipeId: recipe?.id,
        source,
      });
      if (sourceChanged || getDescriptionSourceKey() !== sourceKey) {
        setDescriptionStatus("");
        setDescriptionRequestStale(true);
        return;
      }
      if (!result.success) {
        setDescriptionError(result.error);
        setDescriptionStatus("");
        return;
      }
      setDescriptionDraft({ text: result.description, sourceKey });
      setDescriptionStatus("Suggestion ready to review.");
    } catch {
      setDescriptionError("We couldn’t make a suggestion. Try again or write your own description.");
      setDescriptionStatus("");
    } finally {
      unsubscribe();
      descriptionRequestBusy.current = false;
      setIsSuggestingDescription(false);
    }
  }

  function finishDescriptionReview(useDraft: boolean) {
    if (!descriptionDraft || descriptionRequestBusy.current || isSubmitting) return;
    if (useDraft) {
      const text = descriptionDraft.text.trim();
      if (!text || text.length > 500 || getDescriptionSourceKey() !== descriptionDraft.sourceKey) return;
      setValue("description", text, { shouldDirty: true, shouldValidate: true });
    }
    setDescriptionDraft(null);
    setDescriptionRequestStale(false);
    setDescriptionError("");
    setDescriptionStatus(useDraft ? "Description added. Save the recipe to keep it." : "Suggestion discarded.");
    document.getElementById(useDraft ? "recipe-description" : "suggest-recipe-description")?.focus();
  }

  const stepNumbers = instructionNumbers(watchedInstructions ?? []);

  function setInstructionHeadingRun(start: number, label: string | null) {
    const steps = getValues("instructions");
    const previous = steps[start]?.group_label ?? null;
    for (let i = start; i < steps.length && (steps[i].group_label ?? null) === previous; i++) {
      setValue(`instructions.${i}.group_label`, label, { shouldDirty: true });
    }
  }
  const ingredientNamesForPhotoSearch = useMemo(
    () => (watchedIngredients ?? []).map((ingredient) => ingredient.item).filter(Boolean),
    [watchedIngredients]
  );
  const canSearchPhotos = Boolean(watchedTitle?.trim() && ingredientNamesForPhotoSearch.length);

  // Ingredient headings are derived from each ingredient's group_label: a
  // contiguous run sharing a label sits under one heading. Editing a heading
  // rewrites that whole run.
  function setIngredientHeadingRun(startIndex: number, nextLabel: string | null) {
    const list = getValues("ingredients") ?? [];
    const previousLabel = list[startIndex]?.group_label ?? null;
    for (let index = startIndex; index < list.length; index += 1) {
      if ((list[index]?.group_label ?? null) !== previousLabel) break;
      setValue(`ingredients.${index}.group_label`, nextLabel, { shouldDirty: true });
    }
  }

  function addIngredientHeading() {
    setActiveIngredientKeypad(null);
    const newIndex = getValues("ingredients")?.length ?? 0;
    addIngredient({ quantity: "", unit: "", item: "", note: "", group_label: "" });
    window.setTimeout(() => {
      document.getElementById(`ingredient-heading-${newIndex}`)?.focus();
    }, 0);
  }

  // Add an ingredient to a specific section: insert right after the section's
  // last row, carrying that section's heading so it joins the right group.
  function addIngredientToSection(afterIndex: number, label: string | null) {
    setActiveIngredientKeypad(null);
    insertIngredient(afterIndex + 1, { quantity: "", unit: "", item: "", note: "", group_label: label });
    window.setTimeout(() => {
      document.getElementById(`ingredient-${afterIndex + 1}-item`)?.focus();
    }, 0);
  }

  // Drag-to-reorder: the GripVertical handle starts the drag. On drop we move the
  // row to its new index and have it adopt the section (group_label) it lands in,
  // so heading runs stay contiguous.
  function handleIngredientDragStart(index: number) {
    setActiveIngredientKeypad(null);
    setDraggingIngredientIndex(index);
  }

  function handleIngredientDragEnter(index: number) {
    if (draggingIngredientIndex === null || draggingIngredientIndex === index) return;
    setDragOverIngredientIndex(index);
  }

  function handleIngredientDrop(targetIndex: number) {
    const from = draggingIngredientIndex;
    setDraggingIngredientIndex(null);
    setDragOverIngredientIndex(null);
    if (from === null || from === targetIndex) return;
    moveIngredient(from, targetIndex);
    // After the move the row sits at targetIndex; join the section above it.
    const adoptedLabel =
      targetIndex === 0 ? null : getValues(`ingredients.${targetIndex - 1}.group_label`) ?? null;
    setValue(`ingredients.${targetIndex}.group_label`, adoptedLabel, { shouldDirty: true });
  }

  function handleIngredientDragEnd() {
    setDraggingIngredientIndex(null);
    setDragOverIngredientIndex(null);
  }

  useEffect(() => {
    if (!resolvedSelectedBookId || activeCategories.length === 0) return;
    const currentCategory = getValues("category");
    if (currentCategory && activeCategories.some((category) => category.name === currentCategory)) return;
    setValue("category", activeCategories.find((category) => category.is_default)?.name ?? activeCategories[0]?.name ?? "", {
      shouldDirty: true,
      shouldValidate: true,
    });
  }, [activeCategories, getValues, resolvedSelectedBookId, setValue]);

  useEffect(() => {
    if (!activeIngredientKeypad) return;
    const keypadTarget = activeIngredientKeypad;

    function handlePointerDown(event: MouseEvent | TouchEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;

      const keypadElement = ingredientKeypadRef.current;
      const activeFieldElement = document.getElementById(
        `ingredient-${keypadTarget.index}-${keypadTarget.field}`
      );

      if (keypadElement?.contains(target) || activeFieldElement?.contains(target)) return;

      setActiveIngredientKeypad(null);
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
    };
  }, [activeIngredientKeypad]);

  function focusIngredientField(index: number, field: IngredientKeypadField | "item") {
    window.setTimeout(() => {
      document.getElementById(`ingredient-${index}-${field}`)?.focus();
    }, 0);
  }

  function activateIngredientKeypad(index: number, field: IngredientKeypadField) {
    const target = { index, field };
    setActiveIngredientKeypad(target);
  }

  function ingredientKeypadFieldName(target: IngredientKeypadTarget) {
    return `ingredients.${target.index}.${target.field}` as `ingredients.${number}.${IngredientKeypadField}`;
  }

  function updateIngredientKeypadValue(target: IngredientKeypadTarget, value: string) {
    setValue(ingredientKeypadFieldName(target), value, {
      shouldDirty: true,
      shouldValidate: true,
    });
  }

  function handleIngredientKeypadInsert(text: string) {
    if (!activeIngredientKeypad) return;
    const fieldName = ingredientKeypadFieldName(activeIngredientKeypad);
    const currentValue = String(getValues(fieldName) ?? "");
    const nextValue = text === " " && (!currentValue || currentValue.endsWith(" "))
      ? currentValue
      : `${currentValue}${text}`;
    updateIngredientKeypadValue(activeIngredientKeypad, nextValue);
    focusIngredientField(activeIngredientKeypad.index, activeIngredientKeypad.field);
  }

  function handleIngredientKeypadUnit(unit: string) {
    if (!activeIngredientKeypad) return;
    updateIngredientKeypadValue({ index: activeIngredientKeypad.index, field: "unit" }, unit);

    if (activeIngredientKeypad.field === "quantity") {
      setActiveIngredientKeypad(null);
      focusIngredientField(activeIngredientKeypad.index, "item");
      return;
    }

    focusIngredientField(activeIngredientKeypad.index, "unit");
  }

  function handleIngredientKeypadBackspace() {
    if (!activeIngredientKeypad) return;
    const fieldName = ingredientKeypadFieldName(activeIngredientKeypad);
    const currentValue = String(getValues(fieldName) ?? "");
    updateIngredientKeypadValue(activeIngredientKeypad, currentValue.slice(0, -1));
    focusIngredientField(activeIngredientKeypad.index, activeIngredientKeypad.field);
  }

  function handleIngredientKeypadNext() {
    if (!activeIngredientKeypad) return;

    if (activeIngredientKeypad.field === "quantity") {
      const nextTarget = { index: activeIngredientKeypad.index, field: "unit" as const };
      setActiveIngredientKeypad(nextTarget);
      focusIngredientField(activeIngredientKeypad.index, "unit");
      return;
    }

    setActiveIngredientKeypad(null);
    focusIngredientField(activeIngredientKeypad.index, "item");
  }

  function handlePhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoFile(file);
    setSelectedPhotoCandidate(null);
    setValue("photo_url", "", { shouldDirty: true });
    setValue("photo_source", null, { shouldDirty: true });
    setValue("photo_author", null, { shouldDirty: true });
    setValue("photo_author_url", null, { shouldDirty: true });
    setValue("photo_source_url", null, { shouldDirty: true });
    setPhotoPreview(URL.createObjectURL(file));
  }

  function handlePhotoUrlChange(e: React.ChangeEvent<HTMLInputElement>) {
    const value = e.target.value.trim();
    setPhotoFile(null);
    setSelectedPhotoCandidate(null);
    setValue("photo_source", null, { shouldDirty: true });
    setValue("photo_author", null, { shouldDirty: true });
    setValue("photo_author_url", null, { shouldDirty: true });
    setValue("photo_source_url", null, { shouldDirty: true });
    setPhotoPreview(value || null);
  }

  async function handleSearchRecipePhotos() {
    const title = getValues("title")?.trim();
    const ingredientNames = (getValues("ingredients") ?? [])
      .map((ingredient) => ingredient.item)
      .filter(Boolean);

    if (!title || ingredientNames.length === 0) {
      setPhotoSearchError("Add a title and at least one ingredient first.");
      return;
    }

    setPhotoSearchError(null);
    setIsSearchingPhotos(true);
    try {
      const candidates = await searchRecipeImages(title, ingredientNames);
      setPhotoCandidates(candidates);
      if (!candidates.length) {
        setPhotoSearchError("No matching photos found. You can still save without one.");
      }
    } catch {
      setPhotoCandidates([]);
      setPhotoSearchError("Photo search is unavailable right now. You can still save without one.");
    } finally {
      setIsSearchingPhotos(false);
    }
  }

  function selectPhotoCandidate(candidate: RecipeImageCandidate) {
    setPhotoFile(null);
    setSelectedPhotoCandidate(candidate);
    setPhotoPreview(candidate.image_url);
    setValue("photo_url", candidate.image_url, { shouldDirty: true, shouldValidate: true });
    setValue("photo_source", "Pexels", { shouldDirty: true });
    setValue("photo_author", candidate.photographer, { shouldDirty: true });
    setValue("photo_author_url", candidate.photographer_url, { shouldDirty: true });
    setValue("photo_source_url", candidate.source_url, { shouldDirty: true });
  }

  async function importRecipePhotos(files: File[], mode = photoImportMode, preserveResult = false) {
    if (!files.length || photoImportBusy.current) return;
    photoImportBusy.current = true;

    setImportFileName(files.map((file) => file.name).join(", "));
    if (!preserveResult) {
      setImportedRecipes([]);
      setImportSource(null);
    }
    setActiveImportedRecipeIndex(0);
    setConfirmImportReplace(false);
    setPhotoImportReviewNotice(null);
    setImportError(null);
    setImportFiles(files);
    setImportProgress(0);
    setImportStatus("Preparing photo");
    setIsImporting(true);

    try {
      const imageDataUrls: string[] = [];
      for (const file of files) imageDataUrls.push(await prepareRecipeImportImage(file, mode, files.length));
      if (mode === "openai") {
        setImportStatus("OpenAI is reading your recipe pages");
        setImportProgress(35);
        // Page objects break up large arrays for React's Server Action decoder.
        const result = await improveRecipeImportWithOpenAI({ bookId, pages: imageDataUrls.map((dataUrl) => ({ dataUrl })) });
        if (!result.success) throw new Error(result.error);
        setImportedRecipes([result.data]);
      } else {
        const result = await importRecipesWithLocalOcr(imageDataUrls, (progress) => {
          setImportStatus(progress.status);
          setImportProgress(progress.progress);
        });
        if (!result.some((recipe) => recipe.ingredients.some((ingredient) => ingredient.item.trim()) && recipe.instructions.some((step) => step.body.trim()))) {
          throw new Error("We could not read both ingredients and steps. Try a closer, brighter photo or read it with OpenAI.");
        }
        setImportedRecipes(result);
      }
      setImportSource(mode);
    } catch (error) {
      setImportError(error instanceof Error ? error.message : "Could not import that recipe photo.");
    } finally {
      photoImportBusy.current = false;
      setIsImporting(false);
      setImportStatus(null);
      if (importFileRef.current) importFileRef.current.value = "";
    }
  }

  async function handleImportImageChange(e: React.ChangeEvent<HTMLInputElement>) {
    const selectedFiles = Array.from(e.target.files ?? []);
    if (selectedFiles.length > 4) {
      setImportError("Choose no more than four recipe pages at a time.");
      if (importFileRef.current) importFileRef.current.value = "";
      return;
    }
    const files = selectedFiles;
    if (files.length) await importRecipePhotos(files);
  }

  async function handleImportDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsImportDragging(false);
    if (isImporting) return;

    const files = Array.from(e.dataTransfer.files).filter((candidate) =>
      candidate.type.startsWith("image/")
    );
    if (!files.length) {
      setImportError("Drop a JPEG, PNG, or WebP image of the recipe.");
      return;
    }
    if (files.length > 4) {
      setImportError("Drop no more than four recipe pages at a time.");
      return;
    }

    await importRecipePhotos(files);
  }

  async function handleImproveImport() {
    await importRecipePhotos(importFiles, "openai", true);
  }

  function formHasContent() {
    const values = getValues();
    const defaultCategory = activeCategories.find((category) => category.is_default)?.name ?? activeCategories[0]?.name ?? "";
    return Boolean(
      values.title?.trim() ||
        values.description?.trim() ||
        values.source_name?.trim() ||
        values.story?.trim() ||
        (values.category?.trim() && values.category !== defaultCategory) ||
        values.prep_minutes ||
        values.cook_minutes ||
        values.servings ||
        values.ingredients?.some((ingredient) =>
          [ingredient.quantity, ingredient.unit, ingredient.item, ingredient.note].some((value) =>
            value?.trim()
          )
        ) ||
        values.instructions?.some((instruction) => instruction.body?.trim())
    );
  }

  function applyImportedRecipe(force = false) {
    if (!importedRecipe) return;

    if (formHasContent() && !force) {
      setConfirmImportReplace(true);
      return;
    }

    setValue("title", importedRecipe.title, { shouldDirty: true, shouldValidate: true });
    if (importSource !== "openai") {
      setValue("description", importedRecipe.description, { shouldDirty: true });
    }
    setValue("source_name", importedRecipe.source_name, { shouldDirty: true });
    setValue("story", importedRecipe.story, { shouldDirty: true });
    setValue("prep_minutes", importedRecipe.prep_minutes || undefined, { shouldDirty: true });
    setValue("cook_minutes", importedRecipe.cook_minutes || undefined, { shouldDirty: true });
    setValue("servings", importedRecipe.servings || undefined, { shouldDirty: true });
    setValue("category", importedRecipe.category, { shouldDirty: true });
    setValue("tags", importedRecipe.tags, { shouldDirty: true });
    const source = { ingredients: importedRecipe.ingredients, instructions: importedRecipe.instructions };
    setUnitSource(source);
    setProjectionMetric(metricUnits);
    setValue("import_metadata", { ...getValues("import_metadata"), unit_source_v1: source }, { shouldDirty: true });
    const projected = projectRecipeUnits(source, metricUnits);
    replaceIngredients(projected.ingredients);
    replaceInstructions(projected.instructions);
    setDescriptionDraft(importSource === "openai" && importedRecipe.description.trim()
      ? {
          text: importedRecipe.description,
          sourceKey: descriptionSourceFingerprint({
            title: importedRecipe.title,
            story: importedRecipe.story,
            ...projected,
          }),
        }
      : null);
    setDescriptionStatus("");
    setDescriptionRequestStale(false);
    setDescriptionError("");
    setRecipeImportedViaUpload(true);
    setConfirmImportReplace(false);
    setPhotoImportReviewNotice(
      `We added ${importedRecipe.ingredients.length} ingredient${importedRecipe.ingredients.length === 1 ? "" : "s"} and ${importedRecipe.instructions.length} step${importedRecipe.instructions.length === 1 ? "" : "s"} from your photo.${hasUnitAdjustment(source, metricUnits) ? ` Measurements appear in your ${metricUnits ? "metric" : "imperial"} preference.` : ""} Review the details, choose a category, then save when you’re ready.`
    );
    setEntryMode("manual");
    window.scrollTo(0, 0);
  }

  function handleParsePastedRecipe() {
    const parsedRecipe = parsePastedRecipe(pastedRecipe);

    setPasteError(null);
    setPasteSummary(null);
    setPasteDetails({});

    if (
      parsedRecipe.confidence === "low" ||
      !parsedRecipe.ingredients.length ||
      !parsedRecipe.instructions.length
    ) {
      setPasteError(
        "We could not confidently separate ingredients from steps. Add Ingredients and Instructions headings and try again."
      );
      return;
    }

    const currentValues = getValues();
    if (parsedRecipe.title && !currentValues.title?.trim()) {
      setValue("title", parsedRecipe.title, { shouldDirty: true, shouldValidate: true });
    }
    if (parsedRecipe.prep_minutes && !hasFieldValue(currentValues.prep_minutes)) {
      setValue("prep_minutes", parsedRecipe.prep_minutes, { shouldDirty: true, shouldValidate: true });
    }
    if (parsedRecipe.cook_minutes && !hasFieldValue(currentValues.cook_minutes)) {
      setValue("cook_minutes", parsedRecipe.cook_minutes, { shouldDirty: true, shouldValidate: true });
    }
    if (parsedRecipe.servings && !hasFieldValue(currentValues.servings)) {
      setValue("servings", parsedRecipe.servings, { shouldDirty: true, shouldValidate: true });
    }

    const source = { ingredients: parsedRecipe.ingredients, instructions: parsedRecipe.instructions };
    setUnitSource(source);
    setProjectionMetric(metricUnits);
    setValue("import_metadata", { ...getValues("import_metadata"), unit_source_v1: source }, { shouldDirty: true });
    const projected = projectRecipeUnits(source, metricUnits);
    replaceIngredients(projected.ingredients);
    replaceInstructions(projected.instructions);
    setValue("import_source", "pasted_text", { shouldDirty: true });
    setRecipeImportedViaUpload(false);
    const parsedDetails = {
      title: parsedRecipe.title,
      prep_minutes: parsedRecipe.prep_minutes,
      cook_minutes: parsedRecipe.cook_minutes,
      servings: parsedRecipe.servings,
    };
    const hasParsedDetails = Object.values(parsedDetails).some(Boolean);
    setPasteDetails(parsedDetails);
    setPasteSummary(
      (hasParsedDetails
        ? `Parsed recipe details, ${parsedRecipe.ingredients.length} ingredient${parsedRecipe.ingredients.length === 1 ? "" : "s"}, and ${parsedRecipe.instructions.length} step${parsedRecipe.instructions.length === 1 ? "" : "s"}.`
        : `Parsed ${parsedRecipe.ingredients.length} ingredient${parsedRecipe.ingredients.length === 1 ? "" : "s"} and ${parsedRecipe.instructions.length} step${parsedRecipe.instructions.length === 1 ? "" : "s"}.`) +
      (hasUnitAdjustment(source, metricUnits) ? ` Measurements appear in your ${metricUnits ? "metric" : "imperial"} preference.` : "")
    );
  }

  async function parseRecipeFiles(files: File[]) {
    if (!files.length) return;
    setFileImportError(null);
    setIsFileParsing(true);

    try {
      const result = await importRecipeFiles(files);
      showFileImportResultsRef.current = result.recipes.length > 0;
      setFileImportRecipes(result.recipes);
      setSelectedImportIds(new Set(result.recipes.map((recipe) => recipe.id)));
      setSkippedImportFiles(result.skippedFiles);
      setFileImportWarnings(result.warnings);
      setExpandedImportId(result.recipes[0]?.id ?? null);
      if (!result.recipes.length) {
        setFileImportError("No recipes were found in those files.");
      }
    } catch (error) {
      setFileImportError(error instanceof Error ? error.message : "Could not import those files.");
    } finally {
      setIsFileParsing(false);
      if (fileImportRef.current) fileImportRef.current.value = "";
    }
  }

  async function handleSaveImportedRecipes() {
    const selectedRecipes = fileImportRecipes.filter((recipe) => selectedImportIds.has(recipe.id));
    if (!selectedRecipes.length) {
      setFileImportError("Select at least one recipe to save.");
      return;
    }

    setFileImportError(null);
    setIsSavingImport(true);

    const payload: CreateRecipeInput[] = [];
    for (const recipe of selectedRecipes) {
      let photoUrl: string | undefined;
      if (recipe.image && userId) {
        const uploaded = await uploadRecipeImage(recipe.image.file, userId);
        if ("error" in uploaded) {
          setFileImportError(`${recipe.title}: ${uploaded.error}`);
          setIsSavingImport(false);
          return;
        }
        photoUrl = uploaded.url;
      }
      const input = importedRecipeToInput(recipe, photoUrl);
      if (!input.photo_url) {
        try {
          const candidates = await searchRecipeImages(
            input.title,
            input.ingredients.map((ingredient) => ingredient.item).filter(Boolean)
          );
          const auto = candidates[0];
          if (auto) {
            input.photo_url = auto.image_url;
            input.photo_source = "Pexels";
            input.photo_author = auto.photographer;
            input.photo_author_url = auto.photographer_url;
            input.photo_source_url = auto.source_url;
          }
        } catch {
          // An unavailable photo search must not prevent saving the recipe.
        }
      }
      payload.push(input);
    }

    const targetBookId = resolvedSelectedBookId || bookId;
    const result = await createRecipesBatch(targetBookId, payload);
    setIsSavingImport(false);

    if (!result.success) {
      setFileImportError(result.error);
      return;
    }

    const firstId = result.data.ids[0];
    router.push(
      result.data.ids.length === 1
        ? `/app/books/${targetBookId}/recipes/${firstId}`
        : `/app/books/${targetBookId}/recipes`
    );
  }

  function focusSaveError() {
    requestAnimationFrame(() => {
      const invalidField = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
      (invalidField ?? saveErrorRef.current)?.focus();
    });
  }

  function showSaveFailure(result: { error: string; fieldErrors?: Record<string, string> }) {
    setServerError(result.error);
    for (const [path, message] of Object.entries(result.fieldErrors ?? {})) {
      setError(path as FieldPath<CreateRecipeInput>, { type: "server", message });
    }
    if (result.fieldErrors && entryMode !== "manual") setEntryMode("manual");
    focusSaveError();
  }

  async function onSubmit(data: CreateRecipeInput) {
    setServerError(null);
    try {
      const savedFields = unitSource
        ? restoreUneditedSource(data, unitSource, projectionMetric)
        : { ingredients: data.ingredients, instructions: data.instructions };

      let photoUrl = data.photo_url ?? null;

      if (photoFile && userId) {
        const uploaded = await uploadRecipeImage(photoFile, userId);
        if ("error" in uploaded) {
          showSaveFailure({ error: uploaded.error });
          return;
        }
        photoUrl = uploaded.url;
        // Keep the successful upload for retries if a later save fails.
        setValue("photo_url", photoUrl, { shouldDirty: true });
        setPhotoPreview(photoUrl);
        setPhotoFile(null);
      }

      // New recipes may get a stock photo when the author has not picked one.
      const photoAttribution: Pick<
        CreateRecipeInput,
        "photo_source" | "photo_author" | "photo_author_url" | "photo_source_url"
      > = {
        photo_source: data.photo_source,
        photo_author: data.photo_author,
        photo_author_url: data.photo_author_url,
        photo_source_url: data.photo_source_url,
      };
      const ingredientNames = data.ingredients.map((i) => i.item).filter(Boolean);

      if (!photoUrl && !isEdit) {
        try {
          const candidates = await searchRecipeImages(data.title, ingredientNames);
          const auto = candidates[0];
          if (auto) {
            photoUrl = auto.image_url;
            photoAttribution.photo_source = "Pexels";
            photoAttribution.photo_author = auto.photographer;
            photoAttribution.photo_author_url = auto.photographer_url;
            photoAttribution.photo_source_url = auto.source_url;
            setValue("photo_url", photoUrl, { shouldDirty: true });
            setValue("photo_source", "Pexels");
            setValue("photo_author", auto.photographer);
            setValue("photo_author_url", auto.photographer_url);
            setValue("photo_source_url", auto.source_url);
          }
        } catch {
          // Optional photo search must not prevent saving the entered recipe.
        }
      }

      const description = isEdit && !dirtyFields.description
        ? undefined
        : data.description?.trim() ? data.description : "";
      const payload = {
        ...data,
        ...savedFields,
        ...photoAttribution,
        description,
        photo_url: photoUrl,
        import_method: recipeImportedViaUpload ? "image_upload" : data.import_method,
      } satisfies CreateRecipeInput;

      const targetBookId = resolvedSelectedBookId || bookId;

      if (isEdit && recipe) {
        if (targetBookId !== persistedBookId.current) {
          const moveResult = await moveRecipeToBook(persistedBookId.current, recipe.id, targetBookId);
          if (!moveResult.success) {
            showSaveFailure(moveResult);
            return;
          }
          persistedBookId.current = targetBookId;
        }

        const result = await updateRecipe(targetBookId, recipe.id, payload);
        if (!result.success) {
          showSaveFailure(result);
          return;
        }
        router.push(
          onSuccessRedirect ?? `/app/books/${targetBookId}/recipes/${recipe.id}`
        );
      } else {
        const result = await createRecipe(targetBookId, payload as CreateRecipeInput);
        if (!result.success) {
          showSaveFailure(result);
          return;
        }
        router.push(
          onSuccessRedirect ?? `/app/books/${targetBookId}/recipes/${result.data.id}`
        );
      }
    } catch {
      showSaveFailure({ error: "We couldn't save your recipe. Your changes are still here. Check your connection and try again." });
    }
  }

  return (
    <form ref={formRef} noValidate onSubmit={(event) => {
      void handleSubmit(onSubmit, () => {
        if (entryMode !== "manual") setEntryMode("manual");
        focusSaveError();
      })(event);
    }} className="pb-10">
      {showPasteEntry && (
        <div className="mb-6 flex w-full rounded-full border border-line bg-paper-soft p-1 shadow-xs sm:inline-flex sm:w-auto">
          {[
            ["manual", "Manual entry"],
            ["paste", "Copy/paste"],
            ["import", "Import"],
          ].map(([mode, label]) => {
            const selected = entryMode === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  setEntryMode(mode as "manual" | "paste" | "import");
                  setValue("import_source", mode === "paste" ? "pasted_text" : "", { shouldDirty: true });
                  if (mode === "manual") {
                    setValue("import_method", undefined, { shouldDirty: true });
                    setValue("import_metadata", {}, { shouldDirty: true });
                  }
                  if (mode !== "manual") setPhotoImportReviewNotice(null);
                }}
                className={clsx(
                  "min-h-11 min-w-0 flex-1 whitespace-nowrap rounded-full px-2 py-2 text-xs font-extrabold transition-colors sm:flex-none sm:px-4 sm:text-sm",
                  selected
                    ? "bg-green-deep text-ink-inverse shadow-xs"
                    : "text-green-deep hover:bg-green-pale"
                )}
                aria-pressed={selected}
              >
                {label}
              </button>
            );
          })}
        </div>
      )}

      {showCookbookPicker && showPasteEntry && (
        <div className="mb-6 rounded-xl border border-line-soft bg-card p-4 shadow-xs">
          <Select
            id="recipe-book"
            label="Save to cookbook"
            hint="Choose where this recipe should live."
            value={resolvedSelectedBookId}
            onChange={(event) => setSelectedBookId(event.target.value)}
            className="h-12 text-sm"
          >
            {assignmentOptions.map((book) => (
              <option key={book.id} value={book.id}>
                {book.title}
              </option>
            ))}
          </Select>
        </div>
      )}
      {!showCookbookPicker && showPasteEntry && activeBook && (
        <div className="mb-6 rounded-xl border border-line-soft bg-card p-4 shadow-xs">
          <p className="text-xs font-bold uppercase tracking-[0.08em] text-ink-soft">Saving to</p>
          <p className="mt-1 text-sm font-extrabold text-green-deep">{activeBook.title}</p>
        </div>
      )}

      {(!showPasteEntry || entryMode === "manual") ? (
      <div className="space-y-6">
        {photoImportReviewNotice && (
          <div className="flex gap-3 rounded-xl border border-green-sage/30 bg-green-pale/70 p-4">
            <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-green-deep" strokeWidth={1.8} />
            <div>
              <p className="text-sm font-bold text-green-deep">Photo import ready to review</p>
              <p className="mt-1 text-sm leading-5 text-ink-muted">{photoImportReviewNotice}</p>
              <p className="mt-1 text-xs font-semibold text-ink-soft">Nothing has been saved yet.</p>
            </div>
          </div>
        )}
        <div className="grid gap-6 lg:grid-cols-[3fr_2fr] lg:items-start">

        {/* ── Right column (40%): photo + details ── */}
        <div className="space-y-6 lg:order-2">

        {/* ── Save to cookbook ── */}
        {!showPasteEntry && showCookbookPicker && (
          <section className={sectionCardClassName}>
            <Select
              id="recipe-book"
              label="Save to cookbook"
              value={resolvedSelectedBookId}
              onChange={(event) => setSelectedBookId(event.target.value)}
              className="h-11 text-sm"
            >
              {assignmentOptions.map((book) => (
                <option key={book.id} value={book.id}>
                  {book.title}
                </option>
              ))}
            </Select>
          </section>
        )}
        {!showPasteEntry && !showCookbookPicker && activeBook && (
          <section className={sectionCardClassName}>
            <p className="text-xs font-bold uppercase tracking-[0.08em] text-ink-soft">Saving to</p>
            <p className="mt-1 text-sm font-extrabold text-green-deep">{activeBook.title}</p>
          </section>
        )}

        {/* ── Photo ── */}
        <section className={sectionCardClassName}>
          <p className={sectionHeadingClassName}>Photo</p>
          {/* Photo upload */}
          <div>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className={clsx(
                "w-full rounded-xl border-2 border-dashed",
                "flex flex-col items-center justify-center gap-2",
                "transition-colors hover:border-green-sage",
                photoPreview
                  ? "border-transparent p-0 overflow-hidden"
                  : "border-line text-ink-soft",
                "aspect-[4/3] sm:aspect-[3/2] sm:max-w-sm"
              )}
              style={{ background: photoPreview ? undefined : "var(--color-paper-warm)" }}
            >
              {photoPreview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={mediaUrl(photoPreview)}
                  alt="Recipe photo preview"
                  className="recipe-image w-full h-full"
                />
              ) : (
                <>
                  <ImagePlus size={28} strokeWidth={1.5} />
                  <span className="text-sm font-medium">Add a photo</span>
                  <span className="text-xs opacity-60">JPEG, PNG, or WebP · max 8 MB</span>
                </>
              )}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handlePhotoChange}
              className="sr-only"
            />
            {photoPreview && (
              <button
                type="button"
                onClick={() => {
                  setPhotoPreview(null);
                  setPhotoFile(null);
                  setSelectedPhotoCandidate(null);
                  setValue("photo_url", "", { shouldDirty: true });
                  setValue("photo_source", null, { shouldDirty: true });
                  setValue("photo_author", null, { shouldDirty: true });
                  setValue("photo_author_url", null, { shouldDirty: true });
                  setValue("photo_source_url", null, { shouldDirty: true });
                  if (fileRef.current) fileRef.current.value = "";
                }}
                className="text-xs text-ink-soft underline mt-1"
              >
                Remove photo
              </button>
            )}
            {selectedPhotoCandidate && (
              <p className="mt-2 text-xs leading-relaxed text-ink-muted">
                Photo by{" "}
                <a
                  href={selectedPhotoCandidate.photographer_url}
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-green-deep underline"
                >
                  {selectedPhotoCandidate.photographer}
                </a>{" "}
                on{" "}
                <a
                  href={selectedPhotoCandidate.source_url}
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-green-deep underline"
                >
                  Pexels
                </a>
                .
              </p>
            )}
            <div className="mt-3">
              <Input
                label="Photo URL"
                type="url"
                placeholder="https://images.pexels.com/photos/..."
                hint="Paste an image URL to replace the current photo."
                error={errors.photo_url?.message}
                {...register("photo_url", {
                  onChange: handlePhotoUrlChange,
                })}
              />
            </div>
            <div className="mt-4 border-t border-line-soft pt-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-ink">Choose photo</p>
                  <p className="text-xs leading-relaxed text-ink-muted">
                    Search free Pexels photos from the title and ingredients.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={handleSearchRecipePhotos}
                  loading={isSearchingPhotos}
                  disabled={!canSearchPhotos}
                >
                  <Search size={16} aria-hidden="true" />
                  Search photos
                </Button>
              </div>
              {photoSearchError && (
                <p className="mt-2 text-xs text-danger">{photoSearchError}</p>
              )}
              {photoCandidates.length > 0 && (
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {photoCandidates.map((candidate) => {
                    const selected = candidate.image_url === getValues("photo_url");
                    return (
                      <button
                        key={`${candidate.source_url}-${candidate.image_url}`}
                        type="button"
                        onClick={() => selectPhotoCandidate(candidate)}
                        className={clsx(
                          "group overflow-hidden rounded-md border bg-paper-soft text-left transition-colors",
                          selected
                            ? "border-green-deep ring-2 ring-green-deep/30"
                            : "border-line hover:border-green-sage"
                        )}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={candidate.image_url}
                          alt={candidate.alt}
                          className="aspect-[4/3] w-full object-cover"
                        />
                        <span className="block truncate px-2 py-1.5 text-[11px] font-semibold text-ink-muted">
                          {candidate.photographer}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* ── Details ── */}
        <section className={sectionCardClassName}>
          {/* Timing + servings + category */}
          <div className="@container">
            <p className="text-sm font-semibold text-ink mb-3">Details</p>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 @xs:grid-cols-3">
              <label htmlFor="recipe-prep-minutes" className="col-start-1 row-start-1 self-end text-sm font-semibold text-ink">Prep (min)</label>
              <div className="col-start-1 row-start-2 min-w-0">
                <Input
                  id="recipe-prep-minutes"
                  type="number"
                  min={0}
                  placeholder="15"
                  error={errors.prep_minutes?.message}
                  {...register("prep_minutes")}
                />
              </div>
              <label htmlFor="recipe-cook-minutes" className="col-start-2 row-start-1 self-end text-sm font-semibold text-ink">Cook (min)</label>
              <div className="col-start-2 row-start-2 min-w-0">
                <Input
                  id="recipe-cook-minutes"
                  type="number"
                  min={0}
                  placeholder="45"
                  error={errors.cook_minutes?.message}
                  {...register("cook_minutes")}
                />
              </div>
              <label htmlFor="recipe-servings" className="col-span-2 col-start-1 row-start-3 mt-1.5 self-end text-sm font-semibold text-ink @xs:col-span-1 @xs:col-start-3 @xs:row-start-1 @xs:mt-0">Servings</label>
              <div className="col-span-2 col-start-1 row-start-4 min-w-0 @xs:col-span-1 @xs:col-start-3 @xs:row-start-2">
                <Input
                  id="recipe-servings"
                  inputMode="numeric"
                  placeholder="Unknown"
                  hint="Optional"
                  error={errors.servings?.message}
                  {...register("servings")}
                />
              </div>
            </div>
            <div className="mt-4">
              <label className="text-sm font-semibold text-ink block mb-2">
                Category
              </label>
              <div className="flex flex-wrap gap-2">
                {activeCategories.map((cat) => {
                  const selected = selectedCategory === cat.name;
                  return (
                    <label key={cat.id} className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        value={cat.name}
                        className="sr-only"
                        {...register("category")}
                      />
                      <span
                        className="px-3 py-1 rounded-pill text-sm font-semibold border transition-colors cursor-pointer"
                        style={
                          selected
                            ? {
                                background: "var(--color-sage-pale)",
                                borderColor: "var(--color-deep-green)",
                                color: "var(--color-deep-green)",
                              }
                            : {
                                background: "var(--color-paper-soft)",
                                borderColor: "var(--color-border)",
                                color: "var(--color-ink-muted)",
                              }
                        }
                      >
                        {cat.name}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
        </div>

        {/* ── Left column (60%): about + ingredients + steps ── */}
        <div className="space-y-6 lg:order-1">

        {/* ── About ── */}
        <section className={sectionCardClassName}>
          <p className={sectionHeadingClassName}>About this recipe</p>
          {/* Core fields */}
          <div className="space-y-4">
            <RecipeTitleField registration={register("title")} length={titleLength} error={titleError} />
            <Input
              label="Who is this from?"
              placeholder="e.g. Grandma Rose"
              hint="The person this recipe is known for."
              error={errors.source_name?.message}
              {...register("source_name")}
            />
            <Textarea
              label="The story behind this recipe"
              placeholder="Add a note or memory…"
              hint="Optional. Your story appears near the top of the recipe page, below the title and photo."
              error={errors.story?.message}
              {...register("story")}
            />
            <div className="space-y-3">
              <Textarea
                id="recipe-description"
                label="Short description (optional)"
                placeholder="A short paragraph about the dish"
                error={errors.description?.message}
                rows={2}
                className="!min-h-20"
                {...register("description")}
              />
              {descriptionDraft && (
                <div className="pt-2">
                  <Textarea
                    label="Suggested description — AI draft"
                    value={descriptionDraft.text}
                    rows={2}
                    className="!min-h-20"
                    maxLength={500}
                    disabled={isSuggestingDescription || descriptionIsStale || isSubmitting}
                    onChange={(event) => setDescriptionDraft({ ...descriptionDraft, text: event.target.value })}
                  />
                </div>
              )}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {descriptionDraft && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="min-h-11"
                    disabled={isSuggestingDescription || descriptionIsStale || isSubmitting || !descriptionDraft.text.trim()}
                    onClick={() => finishDescriptionReview(true)}
                  >
                    Use description
                  </Button>
                )}
                <Button
                  id="suggest-recipe-description"
                  type="button"
                  variant={descriptionDraft ? "ghost" : "secondary"}
                  size="sm"
                  className="min-h-11"
                  loading={isSuggestingDescription}
                  disabled={isSubmitting}
                  onClick={suggestDescription}
                >
                  {descriptionDraft ? "Regenerate" : "Suggest a description"}
                </Button>
                {descriptionDraft && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="min-h-11"
                    disabled={isSuggestingDescription || isSubmitting}
                    onClick={() => finishDescriptionReview(false)}
                  >
                    Discard
                  </Button>
                )}
              </div>
              <p role="status" className={showDescriptionStaleMessage ? "text-sm text-ink-soft" : "sr-only"}>
                {showDescriptionStaleMessage
                  ? descriptionDraft
                    ? "Recipe details changed. Regenerate before using this suggestion."
                    : "Recipe details changed. Ask for a new suggestion."
                  : descriptionStatus}
              </p>
              {descriptionError && <p role="alert" className="text-sm text-danger">{descriptionError}</p>}
            </div>
          </div>
        </section>

        {/* ── Ingredients ── */}
        <section className={sectionCardClassName}>
          {/* Ingredients */}
          <div>
            <p className="text-sm font-semibold text-ink mb-3">
              Ingredients{" "}
              <span className="ml-2 rounded-sm bg-card-muted px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-accent-cinnamon">
                At least one required
              </span>
              {errors.ingredients && (
                <span className="text-danger font-normal ml-1">
                  {getArrayErrorMessage(errors.ingredients) ?? "Fix errors below"}
                </span>
              )}
            </p>
            <div className="space-y-2">
              {ingredients.map((field, index) => {
                const headingLabel = watchedIngredients?.[index]?.group_label ?? null;
                const previousHeadingLabel =
                  index > 0 ? watchedIngredients?.[index - 1]?.group_label ?? null : null;
                const nextHeadingLabel =
                  index < ingredients.length - 1
                    ? watchedIngredients?.[index + 1]?.group_label ?? null
                    : null;
                const startsHeading =
                  headingLabel != null && (index === 0 || previousHeadingLabel !== headingLabel);
                const isLastInSection =
                  index === ingredients.length - 1 || nextHeadingLabel !== headingLabel;

                return (
                <Fragment key={field.id}>
                {startsHeading && (
                  <div className="flex items-center gap-2 pt-3">
                    <input
                      id={`ingredient-heading-${index}`}
                      value={headingLabel ?? ""}
                      onChange={(event) => setIngredientHeadingRun(index, event.target.value)}
                      placeholder="Ingredient heading, e.g. For the sauce"
                      aria-label={`Ingredient heading for the section starting at ingredient ${index + 1}`}
                      className="input-cookbook h-9 flex-1 text-sm font-bold text-green-deep"
                    />
                    <button
                      type="button"
                      onClick={() => setIngredientHeadingRun(index, null)}
                      className="text-ink-soft transition-colors hover:text-danger"
                      aria-label="Remove ingredient heading"
                    >
                      <X size={15} strokeWidth={2} />
                    </button>
                  </div>
                )}
                <div
                  data-ingredient-row
                  className={clsx(
                    "relative flex gap-2 items-start rounded-md transition-colors",
                    draggingIngredientIndex === index && "opacity-50",
                    dragOverIngredientIndex === index &&
                      draggingIngredientIndex !== index &&
                      "ring-2 ring-green-sage ring-offset-2 ring-offset-card"
                  )}
                  onDragOver={(event) => {
                    if (draggingIngredientIndex === null) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                  }}
                  onDragEnter={() => handleIngredientDragEnter(index)}
                  onDrop={(event) => {
                    event.preventDefault();
                    handleIngredientDrop(index);
                  }}
                >
                  <span
                    draggable
                    aria-hidden="true"
                    title="Drag to reorder"
                    className="mt-2.5 -ml-1 inline-flex shrink-0 cursor-grab touch-none rounded p-1 text-ink-soft opacity-40 transition-opacity hover:opacity-70 active:cursor-grabbing"
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = "move";
                      const row = event.currentTarget.closest("[data-ingredient-row]");
                      if (row instanceof HTMLElement) {
                        event.dataTransfer.setDragImage(row, 12, 12);
                      }
                      handleIngredientDragStart(index);
                    }}
                    onDragEnd={handleIngredientDragEnd}
                  >
                    <GripVertical size={16} />
                  </span>
                  <div className="grid min-w-0 flex-1 grid-cols-2 gap-2 sm:grid-cols-[5rem_7rem_1fr]">
                    <input
                      id={`ingredient-${index}-quantity`}
                      className={clsx(
                        "input-cookbook text-sm",
                        ingredientKeypadTargetKey(activeIngredientKeypad) === `${index}-quantity` && "border-green-sage bg-card"
                      )}
                      placeholder="Qty"
                      onFocus={() => activateIngredientKeypad(index, "quantity")}
                      {...register(`ingredients.${index}.quantity`)}
                    />
                    <input
                      id={`ingredient-${index}-unit`}
                      className={clsx(
                        "input-cookbook text-sm",
                        ingredientKeypadTargetKey(activeIngredientKeypad) === `${index}-unit` && "border-green-sage bg-card"
                      )}
                      placeholder="Unit"
                      onFocus={() => activateIngredientKeypad(index, "unit")}
                      {...register(`ingredients.${index}.unit`)}
                    />
                    <div className="col-span-2 min-w-0 sm:col-span-1">
                      <input
                        id={`ingredient-${index}-item`}
                        className="input-cookbook text-sm w-full"
                        placeholder="Ingredient"
                        required
                        aria-label={`Ingredient ${index + 1} name, required`}
                        aria-invalid={errors.ingredients?.[index]?.item ? "true" : undefined}
                        aria-describedby={errors.ingredients?.[index]?.item ? `ingredient-${index}-error` : undefined}
                        onFocus={() => {
                          setActiveIngredientKeypad(null);
                        }}
                        {...register(`ingredients.${index}.item`)}
                      />
                      {errors.ingredients?.[index]?.item && (
                        <p id={`ingredient-${index}-error`} role="alert" className="text-xs text-danger mt-0.5">
                          {errors.ingredients[index]?.item?.message}
                        </p>
                      )}
                    </div>
                  </div>
                  {ingredients.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveIngredientKeypad(null);
                        removeIngredient(index);
                      }}
                      className="mt-3 text-ink-soft hover:text-danger transition-colors"
                      aria-label="Remove ingredient"
                    >
                      <Trash2 size={14} strokeWidth={1.75} />
                    </button>
                  )}
                  {activeIngredientKeypad?.index === index && (
                    <IngredientKeypad
                      containerRef={ingredientKeypadRef}
                      target={activeIngredientKeypad}
                      metricUnits={metricUnits}
                      onInsert={handleIngredientKeypadInsert}
                      onInsertUnit={handleIngredientKeypadUnit}
                      onBackspace={handleIngredientKeypadBackspace}
                      onNext={handleIngredientKeypadNext}
                      onClose={() => {
                        setActiveIngredientKeypad(null);
                      }}
                    />
                  )}
                </div>
                {isLastInSection && (
                  <button
                    type="button"
                    onClick={() => addIngredientToSection(index, headingLabel)}
                    className="ml-6 flex items-center gap-1.5 text-sm font-semibold text-green-deep hover:underline"
                  >
                    <Plus size={14} /> Add ingredient
                  </button>
                )}
                </Fragment>
                );
              })}
            </div>
            <div className="mt-3 border-t border-line-soft pt-3">
              <button
                type="button"
                onClick={addIngredientHeading}
                className="flex items-center gap-1.5 text-sm font-semibold text-green-deep hover:underline"
              >
                <Plus size={14} /> Add ingredient heading
              </button>
            </div>
          </div>
        </section>

        {/* ── Steps ── */}
        <section className={sectionCardClassName}>
          {/* Instructions */}
          <div>
            <p className="text-sm font-semibold text-ink mb-3">
              Steps{" "}
              <span className="ml-2 rounded-sm bg-card-muted px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-accent-cinnamon">
                At least one required
              </span>
              {errors.instructions && (
                <span className="text-danger font-normal ml-1">
                  {getArrayErrorMessage(errors.instructions) ?? "Fix errors below"}
                </span>
              )}
            </p>
            <p className="sr-only" aria-live="polite" aria-atomic="true">{stepAnnouncement}</p>
            <div className="space-y-3">
              {instructions.map((field, index) => (
                <Fragment key={field.id}>
                {watchedInstructions?.[index]?.group_label != null && (index === 0 || watchedInstructions[index - 1]?.group_label !== watchedInstructions[index]?.group_label) ? (
                  <div className="flex items-center gap-2 pt-3">
                    <input className="input-cookbook h-9 flex-1 text-sm font-bold text-green-deep" value={watchedInstructions[index]?.group_label ?? ""} onChange={(event) => setInstructionHeadingRun(index, event.target.value)} placeholder="Instruction heading, e.g. For the glaze" aria-label={`Instruction heading starting at step ${stepNumbers[index] ?? index + 1}`} />
                    <button type="button" onClick={() => setInstructionHeadingRun(index, null)} aria-label="Remove instruction heading" className="text-ink-soft hover:text-danger"><X size={15} /></button>
                  </div>
                ) : (
                  <button type="button" onClick={() => setInstructionHeadingRun(index, "")} className="ml-11 text-xs font-semibold text-green-deep hover:underline">Add heading before step {stepNumbers[index] ?? index + 1}</button>
                )}
                <div className="flex items-start gap-1">
                  <div className="flex w-11 shrink-0 flex-col items-center">
                    <span className="mt-2.5 flex h-7 w-7 items-center justify-center rounded-full bg-green-deep text-xs font-bold text-ink-inverse">
                      {stepNumbers[index] ?? index + 1}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <textarea
                      className="input-cookbook w-full text-sm min-h-22 resize-none pointer-coarse:min-h-33"
                      placeholder={`Step ${stepNumbers[index] ?? index + 1}`}
                      required
                      aria-label={`Step ${stepNumbers[index] ?? index + 1}${watchedInstructions?.[index]?.group_label ? ` in ${watchedInstructions[index].group_label}` : ""}, required`}
                      aria-invalid={errors.instructions?.[index]?.body ? "true" : undefined}
                      aria-describedby={errors.instructions?.[index]?.body ? `instruction-${index}-error` : undefined}
                      rows={2}
                      {...register(`instructions.${index}.body`)}
                    />
                    {errors.instructions?.[index]?.body && (
                      <p id={`instruction-${index}-error`} role="alert" className="text-xs text-danger mt-0.5">
                        {errors.instructions[index]?.body?.message}
                      </p>
                    )}
                  </div>
                  {instructions.length > 1 && (
                    <div className="flex shrink-0 flex-col items-center" role="group" aria-label={`Actions for step ${stepNumbers[index] ?? index + 1}${watchedInstructions?.[index]?.group_label ? ` in ${watchedInstructions[index].group_label}` : ""}`}>
                        <Button type="button" variant="ghost" size="sm" className="!min-h-7 min-w-7 !px-0 text-ink-soft hover:bg-transparent hover:text-green-deep active:translate-y-0 pointer-coarse:!min-h-11 pointer-coarse:min-w-11" disabled={index === 0} onClick={() => updateInstructionOrder(index, index - 1)} aria-label={`Move step ${stepNumbers[index] ?? index + 1} up`}>
                          <ArrowUp size={14} strokeWidth={1.75} aria-hidden="true" />
                        </Button>
                        <Button type="button" variant="ghost" size="sm" className="!min-h-7 min-w-7 !px-0 text-ink-soft hover:bg-transparent hover:text-green-deep active:translate-y-0 pointer-coarse:!min-h-11 pointer-coarse:min-w-11" disabled={index === instructions.length - 1} onClick={() => updateInstructionOrder(index, index + 1)} aria-label={`Move step ${stepNumbers[index] ?? index + 1} down`}>
                          <ArrowDown size={14} strokeWidth={1.75} aria-hidden="true" />
                        </Button>
                      <Button type="button" variant="ghost" size="sm" className="!min-h-7 min-w-7 !px-0 text-ink-soft hover:bg-transparent hover:text-danger active:translate-y-0 pointer-coarse:!min-h-11 pointer-coarse:min-w-11" onClick={() => deleteInstruction(index)} aria-label={`Remove step ${stepNumbers[index] ?? index + 1}`}>
                        <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
                      </Button>
                    </div>
                  )}
                </div>
                </Fragment>
              ))}
            </div>
            <button
              type="button"
              onClick={() => addInstruction({ body: "", group_label: getValues("instructions").at(-1)?.group_label ?? null })}
              className="mt-2 flex items-center gap-1.5 text-sm text-green-deep font-semibold hover:underline"
            >
              <Plus size={14} /> Add step
            </button>
          </div>
        </section>

        {serverError && (
          <p ref={saveErrorRef} role="alert" tabIndex={-1} className="text-sm text-danger font-medium">{serverError}</p>
        )}

        <div className="flex gap-3">
          <Button type="button" variant="secondary" onClick={() => router.back()}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={isSubmitting} className="flex-1">
            {isEdit ? "Save changes" : `Save to ${activeBook?.title ?? "cookbook"}`}
          </Button>
        </div>
        </div>
        </div>
      </div>
      ) : entryMode === "paste" ? (
        <div className={entryGridClassName}>
          <div className="space-y-6 lg:order-2">
            <section className={entryCardClassName}>
              <div className={entryCardHeaderClassName}>
                <span className={entryCardIconClassName}>
                  <ClipboardPaste size={18} strokeWidth={1.8} />
                </span>
                <div>
                  <p className="text-sm font-bold text-ink">Copy/paste a recipe</p>
                  <p className="mt-1 text-sm leading-5 text-ink-soft">
                    Paste the whole recipe into one field. We&apos;ll pull out the
                    title, times, servings, ingredients, and steps automatically — you
                    just pick a category.
                  </p>
                </div>
              </div>

              <ol className="mt-5 space-y-2.5 text-sm text-ink-muted">
                <li className="flex gap-2">
                  <span className="font-bold text-green-deep">1.</span>
                  <span>Paste the full recipe — title and all — on the left.</span>
                </li>
                <li className="flex gap-2">
                  <span className="font-bold text-green-deep">2.</span>
                  <span>Choose a category below.</span>
                </li>
                <li className="flex gap-2">
                  <span className="font-bold text-green-deep">3.</span>
                  <span>Parse, give it a quick review, and save.</span>
                </li>
              </ol>
            </section>

            <section className="rounded-xl border border-line bg-card p-5 shadow-xs">
              <p className="text-sm font-semibold text-ink mb-1">
                Category{" "}
                <span className="ml-1 rounded-sm bg-card-muted px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-accent-cinnamon">
                  Required
                </span>
              </p>
              <p className="mb-3 text-xs text-ink-muted">
                Pick where this recipe belongs in your book.
              </p>
              <div className="flex flex-wrap gap-2">
                {categories.map((cat) => {
                  const selected = selectedCategory === cat.name;
                  return (
                    <label key={cat.id} className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        value={cat.name}
                        className="sr-only"
                        {...register("category")}
                      />
                      <span
                        className="px-3 py-1 rounded-pill text-sm font-semibold border transition-colors cursor-pointer"
                        style={
                          selected
                            ? {
                                background: "var(--color-sage-pale)",
                                borderColor: "var(--color-deep-green)",
                                color: "var(--color-deep-green)",
                              }
                            : {
                                background: "var(--color-paper-soft)",
                                borderColor: "var(--color-border)",
                                color: "var(--color-ink-muted)",
                              }
                        }
                      >
                        {cat.name}
                      </span>
                    </label>
                  );
                })}
              </div>
            </section>
          </div>

          <div className="space-y-5 lg:order-1">
            <Textarea
              label="Paste recipe"
              placeholder={"Grandma's Apple Pie\n\nPrep: 20 min\nCook: 45 min\nServes: 8\n\nIngredients\n6 cups sliced apples\n3/4 cup sugar\n1 tsp cinnamon\n\nInstructions\n1. Preheat oven to 375°F.\n2. Toss apples with sugar and cinnamon.\n3. Bake until golden."}
              hint="Start with the title, then prep/cook times and servings (e.g. “Prep: 20 min”, “Serves: 8”), followed by the ingredients and steps. Ingredients and Instructions headings give the best results."
              value={pastedRecipe}
              onChange={(event) => {
                setPastedRecipe(event.target.value);
                setPasteSummary(null);
                setPasteError(null);
                setPasteDetails({});
              }}
              className="min-h-[28rem]"
            />

            {pasteError && (
              <div className="flex gap-2 rounded-md border border-danger/30 bg-danger/5 p-3 text-sm text-danger">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" strokeWidth={1.8} />
                <p>{pasteError}</p>
              </div>
            )}

            {pasteSummary && (
              <div className="rounded-lg border border-green-sage/30 bg-green-pale/70 p-4">
                <div className="flex items-start gap-2">
                  <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-green-deep" strokeWidth={1.8} />
                  <div>
                    <p className="text-sm font-bold text-green-deep">{pasteSummary}</p>
                    <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                      Confirm the title, then save. You can fine-tune everything later in Manual entry.
                    </p>
                  </div>
                </div>
                <div className="mt-3 rounded-md border border-green-sage/25 bg-white-soft/70 p-3">
                  <RecipeTitleField
                    registration={register("title")}
                    length={titleLength}
                    error={titleError}
                    hint="We pulled this from your paste — edit it if needed."
                  />
                </div>
                {Boolean(pasteDetails.prep_minutes || pasteDetails.cook_minutes || pasteDetails.servings) && (
                  <div className="mt-3 rounded-md border border-green-sage/25 bg-white-soft/60 p-3">
                    <p className="mb-2 text-xs font-bold text-ink">Details</p>
                    <div className="grid gap-2 text-xs text-ink-muted sm:grid-cols-2">
                      {pasteDetails.prep_minutes && (
                        <p>
                          <span className="font-bold text-ink">Prep:</span> {formatDuration(pasteDetails.prep_minutes)}
                        </p>
                      )}
                      {pasteDetails.cook_minutes && (
                        <p>
                          <span className="font-bold text-ink">Cook:</span> {formatDuration(pasteDetails.cook_minutes)}
                        </p>
                      )}
                      {pasteDetails.servings && (
                        <p>
                          <span className="font-bold text-ink">Servings:</span> {pasteDetails.servings}
                        </p>
                      )}
                    </div>
                  </div>
                )}
                <div className="mt-3 grid gap-3 text-xs text-ink-muted sm:grid-cols-2">
                  <div>
                    <p className="mb-1 font-bold text-ink">Ingredients</p>
                    <ul className="space-y-1">
                      {getValues("ingredients").slice(0, 4).map((ingredient, index) => (
                        <li key={`${ingredient.item}-${index}`} className="truncate">
                          {[ingredient.quantity, ingredient.unit, ingredient.item].filter(Boolean).join(" ")}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p className="mb-1 font-bold text-ink">Steps</p>
                    <ul className="space-y-1">
                      {getValues("instructions").slice(0, 3).map((instruction, index) => (
                        <li key={`${instruction.body}-${index}`} className="line-clamp-1">
                          {instructionNumbers(getValues("instructions"))[index]}. {instruction.body}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            )}

            {errors.ingredients && (
              <p className="text-sm text-danger">
                Ingredients: {getArrayErrorMessage(errors.ingredients) ?? "Fix errors before saving"}
              </p>
            )}
            {errors.instructions && (
              <p className="text-sm text-danger">
                Steps: {getArrayErrorMessage(errors.instructions) ?? "Fix errors before saving"}
              </p>
            )}
            {serverError && (
              <p ref={saveErrorRef} role="alert" tabIndex={-1} className="text-sm text-danger font-medium">{serverError}</p>
            )}

            <div className="@container space-y-3 border-t border-line pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button type="button" variant="ghost" onClick={() => router.back()}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant={pasteSummary ? "ghost" : "secondary"}
                  onClick={handleParsePastedRecipe}
                  className="shrink-0 whitespace-nowrap"
                >
                  {pasteSummary ? "Parse again" : "Parse recipe"}
                </Button>
              </div>
              <div className={clsx("grid gap-3", pasteSummary && "@md:grid-cols-2")}>
                {pasteSummary && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setEntryMode("manual")}
                    className="whitespace-nowrap"
                  >
                    Review &amp; edit
                  </Button>
                )}
                <Button
                  type="submit"
                  variant="primary"
                  loading={isSubmitting}
                  className="whitespace-nowrap"
                  disabled={!pasteSummary}
                >
                  Save to {activeBook?.title ?? "cookbook"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className={entryGridClassName}>
          <div className="min-w-0 space-y-6">
            <section className={entryCardClassName}>
              <div className={entryCardHeaderClassName}>
                <span className={entryCardIconClassName}>
                  <WandSparkles size={18} strokeWidth={1.8} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-ink">Import from cookbook photo</p>
                  <p className="mt-1 text-sm leading-5 text-ink-soft">
                    Choose up to four pages of one recipe in reading order. For handwriting or
                    complex layouts, try reading the photos directly with OpenAI.
                  </p>
                </div>
              </div>

              <div className="mt-4 space-y-3">
                <Select
                  label="Read recipe photos with"
                  value={photoImportMode}
                  onChange={(event) => setPhotoImportMode(event.target.value as "local" | "openai")}
                  disabled={isImporting}
                >
                  <option value="local">Free on this device — printed recipes</option>
                  <option value="openai" disabled={!hasOpenAIKey}>OpenAI with my key — handwriting and complex pages</option>
                </Select>
                <p className="text-xs leading-relaxed text-ink-muted">
                  Free reading stays in your browser. Choosing OpenAI sends these photos to
                  OpenAI using your saved API key; API usage is billed to your OpenAI account.
                  {!hasOpenAIKey && <> Add an OpenAI API key in <a href="/app/settings" target="_blank" rel="noopener noreferrer" className="font-bold text-green-deep underline underline-offset-2">Settings (new tab)</a>, then reload this page before choosing photos.</>}
                </p>
              </div>

              <div
                role="button"
                tabIndex={0}
                onClick={() => {
                  if (!isImporting) importFileRef.current?.click();
                }}
                onKeyDown={(e) => {
                  if ((e.key === "Enter" || e.key === " ") && !isImporting) {
                    e.preventDefault();
                    importFileRef.current?.click();
                  }
                }}
                onDragEnter={(e) => {
                  e.preventDefault();
                  if (!isImporting) setIsImportDragging(true);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!isImporting) setIsImportDragging(true);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setIsImportDragging(false);
                  }
                }}
                onDrop={handleImportDrop}
                className={clsx(
                  "mt-5 rounded-lg border-2 border-dashed p-4 text-center transition-colors",
                  "focus-visible:outline-none focus-visible:[box-shadow:var(--focus-ring)]",
                  isImportDragging
                    ? "border-green-deep bg-green-pale"
                    : "border-line bg-paper-soft hover:border-green-sage hover:bg-green-pale/60",
                  isImporting && "cursor-wait opacity-80"
                )}
              >
                <div className="flex flex-col items-center justify-center gap-2">
                  <Camera size={20} className="text-green-deep" strokeWidth={1.8} />
                  <p className="text-sm font-bold text-ink">
                    {isImporting ? "Reading recipe pages" : "Drop recipe page photos here"}
                  </p>
                  <p className="text-xs text-ink-soft">
                    or choose one to four JPEG, PNG, or WebP pages in reading order
                  </p>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    importFileRef.current?.click();
                  }}
                  loading={isImporting}
                  className="mt-3 justify-center"
                >
                  Choose photo
                </Button>
                {importFileName && (
                  <p className="mx-auto mt-2 max-w-full truncate text-xs font-medium text-ink-soft">
                    {importFileName}
                  </p>
                )}
              </div>
              {isImporting && (
                <div className="mt-3" role="status" aria-live="polite">
                  <div className="h-1.5 overflow-hidden rounded-full bg-card-muted">
                    <div
                      className="h-full rounded-full bg-green-deep transition-[width]"
                      style={{ width: `${Math.max(8, importProgress)}%` }}
                    />
                  </div>
                  <p className="mt-1 text-xs font-medium text-ink-soft">
                    {importStatus ?? "Reading recipe text"}
                  </p>
                </div>
              )}
              <input
                ref={importFileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                disabled={isImporting}
                onChange={handleImportImageChange}
                className="sr-only"
              />

              {importError && (
                <div role="alert" className="mt-3 flex gap-2 rounded-md border border-danger/30 bg-danger/5 p-3 text-sm text-danger">
                  <AlertTriangle size={16} className="mt-0.5 shrink-0" strokeWidth={1.8} />
                  <p>{importError}</p>
                </div>
              )}

              {importFiles.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {hasOpenAIKey && (
                    <Button type="button" variant="secondary" size="sm" onClick={handleImproveImport} disabled={isImporting}>
                      {importSource === "openai" ? "Read again with OpenAI" : "Read with OpenAI"}
                    </Button>
                  )}
                  <Button type="button" variant="secondary" size="sm" onClick={() => importRecipePhotos(importFiles, "local", true)} disabled={isImporting}>
                    Retry free reading
                  </Button>
                </div>
              )}

              {importedRecipe && (
                <div className="mt-4 rounded-lg border border-line bg-paper-soft p-3">
                  {importedRecipes.length > 1 && (
                    <div className="mb-3 rounded-md border border-accent-honey/35 bg-paper-warm/70 p-3">
                      <p className="text-xs font-bold text-green-deep">
                        Found {importedRecipes.length} recipes on this page
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                        This looks like a multi-recipe cookbook spread. Choose one recipe to review and save.
                      </p>
                      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {importedRecipes.map((recipe, index) => (
                          <Button
                            key={`${recipe.title}-${index}`}
                            type="button"
                            variant={activeImportedRecipeIndex === index ? "primary" : "secondary"}
                            size="md"
                            fullWidth
                            className="min-w-0 justify-start overflow-hidden text-left"
                            onClick={() => {
                              setActiveImportedRecipeIndex(index);
                              setConfirmImportReplace(false);
                            }}
                          >
                            <span className="truncate">{recipeChoiceLabel(recipe.title, index)}</span>
                          </Button>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="flex items-start gap-2">
                    <CheckCircle2
                      size={16}
                      className="mt-0.5 shrink-0 text-green-deep"
                      strokeWidth={1.8}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-ink">
                        {importedRecipe.title}
                      </p>
                      <p className="mt-1 text-xs text-ink-soft">
                        Found {importedRecipe.ingredients.length} ingredients and{" "}
                        {importedRecipe.instructions.length} steps. Confidence:{" "}
                        {importedRecipe.confidence}.
                        {importSource === "openai" && " Read directly with OpenAI."}
                      </p>
                      {hasUnitAdjustment(importedRecipe, metricUnits) && <p className="mt-1 text-xs text-ink-muted">
                        Measurements appear in your {metricUnits ? "metric" : "imperial"} preference where supported.
                      </p>}
                    </div>
                  </div>
                  {importedRecipe.warnings.length > 0 && (
                    <ul className="mt-3 space-y-1 text-xs text-ink-soft">
                      {importedRecipe.warnings.map((warning) => (
                        <li key={warning}>- {warning}</li>
                      ))}
                    </ul>
                  )}
                  {confirmImportReplace ? (
                    <div className="mt-3 rounded-md border border-accent-honey/35 bg-paper-warm/70 p-3">
                      <p className="text-xs font-medium text-ink">
                        Replace the recipe fields currently in this form, then review the import in Manual entry?
                      </p>
                      <div className="mt-2 flex gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => setConfirmImportReplace(false)}
                          className="flex-1"
                        >
                          Keep editing
                        </Button>
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          onClick={() => applyImportedRecipe(true)}
                          disabled={isImporting}
                          className="flex-1"
                        >
                          Replace &amp; review
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      onClick={() => applyImportedRecipe()}
                      disabled={isImporting}
                      className="mt-3 w-full"
                    >
                      Review &amp; save recipe
                    </Button>
                  )}

                </div>
              )}
            </section>

            <section className={entryCardClassName}>
              <div className={entryCardHeaderClassName}>
                <span className={entryCardIconClassName}>
                  <FileUp size={18} strokeWidth={1.8} />
                </span>
                <div>
                  <p className="text-sm font-bold text-ink">Import recipe files</p>
                  <p className="mt-1 text-sm leading-5 text-ink-soft">
                    Choose Paprika, Plan to Eat, HTML, JSON, Markdown, TXT, CSV, ZIP, or PDF recipe files.
                    PDFs are read privately in your browser, with local OCR for scanned pages, and
                    must be 8 MB or smaller. Review everything before saving.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => fileImportRef.current?.click()}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  void parseRecipeFiles(Array.from(event.dataTransfer.files));
                }}
                className="mt-5 flex min-h-40 w-full flex-col items-center justify-center rounded-lg border-2 border-dashed border-line bg-paper-soft p-5 text-center transition hover:border-green-sage hover:bg-green-pale/60"
              >
                <FileUp size={24} className="text-green-deep" strokeWidth={1.8} />
                <span className="mt-2 text-sm font-bold text-ink">
                  {isFileParsing ? "Parsing files" : "Drop files here"}
                </span>
                <span className="mt-1 text-xs text-ink-soft">
                  or choose multiple exports from your device
                </span>
              </button>
              <input
                ref={fileImportRef}
                type="file"
                multiple
                accept=".paprikarecipes,.html,.htm,.json,.jsonld,.zip,.csv,.txt,.md,.markdown,.pdf,text/html,application/json,application/zip,text/csv,text/plain,text/markdown,application/pdf"
                onChange={(event) => void parseRecipeFiles(Array.from(event.target.files ?? []))}
                className="sr-only"
              />

              <div className="mt-5 grid grid-cols-3 gap-2">
                <div className="rounded-md border border-line bg-paper-soft p-3">
                  <p className="text-xl font-bold text-green-deep">{fileImportRecipes.length}</p>
                  <p className="mt-0.5 text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">Parsed</p>
                </div>
                <div className="rounded-md border border-line bg-paper-soft p-3">
                  <p className="text-xl font-bold text-green-deep">
                    {fileImportRecipes.reduce((count, recipe) => count + recipe.warnings.length, 0) + fileImportWarnings.length}
                  </p>
                  <p className="mt-0.5 text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">Warnings</p>
                </div>
                <div className="rounded-md border border-line bg-paper-soft p-3">
                  <p className="text-xl font-bold text-green-deep">{skippedImportFiles.length}</p>
                  <p className="mt-0.5 text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">Skipped</p>
                </div>
              </div>

              {(fileImportError || skippedImportFiles.length > 0) && (
                <div className="mt-4 rounded-md border border-danger/25 bg-danger/5 p-3 text-sm text-danger">
                  {fileImportError && <p className="font-semibold">{fileImportError}</p>}
                  {skippedImportFiles.length > 0 && (
                    <ul className="mt-2 space-y-1">
                      {skippedImportFiles.slice(0, 6).map((file) => (
                        <li key={`${file.fileName}-${file.reason}`}>
                          {file.fileName}: {file.reason}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <div className="mt-5 flex flex-col gap-3 sm:flex-row lg:flex-col">
                <Button type="button" variant="secondary" onClick={() => router.back()}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  loading={isSavingImport}
                  disabled={!fileImportRecipes.length || selectedImportIds.size === 0}
                  onClick={handleSaveImportedRecipes}
                >
                  Save selected recipes
                </Button>
              </div>
            </section>
          </div>

          <section
            ref={fileImportResultsRef}
            aria-label="Parsed recipe previews"
            tabIndex={fileImportRecipes.length ? 0 : -1}
            className={clsx("min-w-0 scroll-mt-4 space-y-3", fileImportRecipes.length > 0 && "lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:self-start lg:overflow-y-auto")}
          >
            {fileImportRecipes.length === 0 ? (
              <div className="rounded-xl border border-line bg-card p-8 text-center shadow-xs">
                <p className="text-sm font-bold text-ink">No recipes parsed yet</p>
                <p className="mt-1 text-sm text-ink-soft">
                  Parsed recipes will appear here with checkboxes, warnings, and field previews.
                </p>
              </div>
            ) : (
              fileImportRecipes.map((recipe) => {
                const duplicateCounts = duplicateImportKeys(fileImportRecipes);
                const duplicateKey = `${recipe.title.toLowerCase().trim()}|${recipe.source_url?.toLowerCase().trim() ?? ""}`;
                const isDuplicate = (duplicateCounts.get(duplicateKey) ?? 0) > 1;
                const expanded = expandedImportId === recipe.id;
                const selected = selectedImportIds.has(recipe.id);

                return (
                  <article key={recipe.id} className="min-w-0 rounded-xl border border-line bg-card p-4 shadow-xs">
                    <div className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={(event) => {
                          setSelectedImportIds((current) => {
                            const next = new Set(current);
                            if (event.target.checked) next.add(recipe.id);
                            else next.delete(recipe.id);
                            return next;
                          });
                        }}
                        className="mt-1 size-4 accent-[var(--color-deep-green)]"
                        aria-label={`Select ${recipe.title}`}
                      />
                      {recipe.image && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={recipe.image.previewUrl} alt="" className="size-14 rounded-md object-cover" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="min-w-0 break-words text-sm font-bold text-ink [overflow-wrap:anywhere]">{recipe.title}</h3>
                          {isDuplicate && (
                            <span className="rounded-sm bg-accent-honey/25 px-2 py-0.5 text-[11px] font-bold text-accent-cinnamon">
                              Possible duplicate
                            </span>
                          )}
                          {recipe.warnings.length > 0 && (
                            <span className="rounded-sm bg-danger/10 px-2 py-0.5 text-[11px] font-bold text-danger">
                              {recipe.warnings.length} warning{recipe.warnings.length === 1 ? "" : "s"}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-ink-soft">
                          {recipe.import_source} · {recipe.ingredients.length} ingredients · {recipe.instructions.length} steps
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setExpandedImportId(expanded ? null : recipe.id)}
                        className="grid size-8 shrink-0 place-items-center rounded-sm text-green-deep hover:bg-green-pale"
                        aria-label={expanded ? "Collapse preview" : "Expand preview"}
                      >
                        <ChevronDown size={17} className={clsx("transition-transform", expanded && "rotate-180")} />
                      </button>
                    </div>

                    {expanded && (
                      <div className="mt-4 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 border-t border-line pt-4 text-sm [overflow-wrap:anywhere] lg:grid-cols-[repeat(2,minmax(0,1fr))]">
                        <div className="space-y-3">
                          {recipe.description && <p className="text-ink-soft">{recipe.description}</p>}
                          <div className="grid grid-cols-3 gap-2 text-xs">
                            <p><span className="font-bold text-ink">Prep:</span> {formatDuration(recipe.prep_minutes) || "-"}</p>
                            <p><span className="font-bold text-ink">Cook:</span> {formatDuration(recipe.cook_minutes) || "-"}</p>
                            <p><span className="font-bold text-ink">Serves:</span> {recipe.servings ?? "-"}</p>
                          </div>
                          {recipe.source_url && (
                            <p className="truncate text-xs text-ink-muted">
                              <span className="font-bold text-ink">Source:</span> {recipe.source_url}
                            </p>
                          )}
                          {recipe.warnings.length > 0 && (
                            <ul className="space-y-1 text-xs text-danger">
                              {recipe.warnings.map((warning) => (
                                <li key={warning}>- {warning}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                        <div className="grid min-w-0 gap-4 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
                          <div>
                            <p className="mb-1 text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">Ingredients</p>
                            <ul className="space-y-1 text-xs text-ink-soft">
                              {projectRecipeUnits(recipe, metricUnits).ingredients.slice(0, 8).map((ingredient, index) => (
                                <li key={`${ingredient.item}-${index}`} className="line-clamp-1">
                                  {[ingredient.quantity, ingredient.unit, ingredient.item].filter(Boolean).join(" ")}
                                </li>
                              ))}
                            </ul>
                          </div>
                          <div>
                            <p className="mb-1 text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">Steps</p>
                            <ol className="space-y-1 text-xs text-ink-soft">
                              {projectRecipeUnits(recipe, metricUnits).instructions.slice(0, 5).map((instruction, index) => (
                                <li key={`${instruction.body}-${index}`} className="line-clamp-2">
                                  {instructionNumbers(recipe.instructions)[index]}. {instruction.body}
                                </li>
                              ))}
                            </ol>
                          </div>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </section>
        </div>
      )}
    </form>
  );
}
