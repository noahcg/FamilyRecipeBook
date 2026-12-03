"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Download, Trash2 } from "lucide-react";
import { clsx } from "clsx";
import { AppShell } from "@/components/layout/AppShell";
import { Button, EmptyState, RecipeStoryNote } from "@/components/ui";
import { IngredientChecklist } from "./IngredientChecklist";
import { InstructionList } from "./InstructionList";
import { RecipeStory } from "./RecipeStory";
import { ServingScaler } from "./ServingScaler";
import {
  createOfflinePhotoUrl,
  getOfflineRecipe,
  removeRecipeOffline,
  type OfflineRecipeRecord,
} from "@/lib/offlineRecipes";
import { formatDuration } from "@/lib/formatDuration";
import { useUser } from "@/lib/hooks/useUser";

interface OfflineRecipeDetailProps {
  bookId?: string;
  recipeId: string;
}

function firstNonEmpty(...values: Array<string | null | undefined>) {
  return values.find((value) => value?.trim())?.trim();
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(new Date(value));
}

export function OfflineRecipeDetail({ bookId, recipeId }: OfflineRecipeDetailProps) {
  const { userId } = useUser();
  const [record, setRecord] = useState<OfflineRecipeRecord | null>(null);
  const [servingScale, setServingScale] = useState(1);
  const [loading, setLoading] = useState(true);
  const [removed, setRemoved] = useState(false);

  useEffect(() => {
    if (!userId) return;
    let active = true;

    getOfflineRecipe(recipeId, userId)
      .then((nextRecord) => {
        if (active) {
          setRecord(nextRecord ?? null);
          setServingScale(1);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [recipeId, userId]);

  const photoUrl = useMemo(() => {
    if (!record) return null;
    return createOfflinePhotoUrl(record);
  }, [record]);

  useEffect(() => {
    return () => {
      if (photoUrl) URL.revokeObjectURL(photoUrl);
    };
  }, [photoUrl]);

  async function handleRemove() {
    if (!userId) return;
    await removeRecipeOffline(recipeId, userId);
    setRemoved(true);
    setRecord(null);
  }

  if (loading) {
    return (
      <AppShell bookId={bookId}>
        <div className="p-6">
          <div className="skeleton-surface h-[420px] rounded-xl" />
        </div>
      </AppShell>
    );
  }

  if (!record || removed) {
    return (
      <AppShell bookId={bookId}>
        <div className="mx-auto max-w-2xl px-4 py-12 sm:px-5 lg:px-8">
          <EmptyState
            title="Recipe is not saved offline"
            description="Open the online recipe and save it for offline viewing on this device."
            icon={<Download size={32} />}
            action={
              <Link href={bookId ? `/app/books/${bookId}/offline` : "/app/offline"}>
                <Button variant="primary" size="sm">
                  Offline recipes
                </Button>
              </Link>
            }
          />
        </div>
      </AppShell>
    );
  }

  const recipe = record.recipe;
  const shellBookId = bookId ?? record.bookId;
  const offlineHref = bookId ? `/app/books/${bookId}/offline` : "/app/offline";
  const sourceName = firstNonEmpty(recipe.source_name, recipe.creator?.full_name) ?? "Family";
  const familyNote = recipe.story == null ? recipe.stories?.[0] : undefined;
  const jumpTarget = recipe.instructions.length ? "instructions" : recipe.ingredients.length ? "ingredients" : undefined;
  const displayedServings = recipe.servings ? recipe.servings * servingScale : recipe.servings;

  return (
    <AppShell bookId={shellBookId}>
      <article>
        <header className={clsx("relative overflow-hidden lg:rounded-tr-xl", photoUrl ? "h-[310px] bg-green-pale sm:h-[360px] lg:h-[390px]" : "bg-green-deep")}>
          {photoUrl && (
            <div className="absolute inset-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photoUrl} alt={recipe.title} className="h-full w-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-r from-black/70 via-black/30 to-black/10" />
            </div>
          )}
          <div className={clsx("z-20 pt-4 sm:pt-5", photoUrl ? "absolute inset-x-0 top-0 bg-gradient-to-b from-black/45 to-transparent pb-14" : "relative")}>
            <div className="mx-auto flex max-w-[1320px] items-center justify-between gap-4 px-4 sm:px-5 lg:px-8">
              <Link
                href={offlineHref}
                className="inline-flex h-10 items-center gap-2 rounded-full border border-white/35 bg-white-soft/88 px-3 text-sm font-extrabold text-green-deep shadow-[0_8px_24px_rgba(0,0,0,0.14)] backdrop-blur-md transition hover:bg-white-soft"
              >
                <ArrowLeft size={17} strokeWidth={2} />
                Offline
              </Link>
              <button
                type="button"
                onClick={() => void handleRemove()}
                className="inline-flex h-10 items-center gap-2 rounded-full border border-white/35 bg-white-soft/88 px-3 text-sm font-extrabold text-green-deep shadow-[0_8px_24px_rgba(0,0,0,0.14)] backdrop-blur-md transition hover:bg-white-soft"
              >
                <Trash2 size={16} />
                Remove
              </button>
            </div>
          </div>
          <div className={clsx("pb-8", photoUrl ? "absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/45 to-transparent pt-24" : "pt-5")}>
            <div className="mx-auto max-w-[1320px] px-4 sm:px-5 lg:px-8">
              <div className="max-w-4xl text-ink-inverse">
                <p className="mb-3 inline-flex rounded-full bg-white-soft/18 px-3 py-1 text-xs font-bold uppercase tracking-[0.08em] text-white/86">
                  Saved offline
                </p>
                <h1
                  className="line-clamp-2 break-words text-3xl font-bold leading-tight sm:text-4xl lg:text-5xl [overflow-wrap:anywhere]"
                  style={{ fontFamily: "var(--font-playfair)" }}
                  title={recipe.title}
                >
                  {recipe.title}
                </h1>
                <div className="mt-5 flex max-h-12 flex-wrap items-center gap-x-6 gap-y-2 overflow-hidden text-sm text-white/86">
                  <span className="max-w-full truncate font-semibold text-white">From {sourceName}</span>
                  <span>Saved {formatDate(record.savedAt)}</span>
                </div>
              </div>
            </div>
          </div>
        </header>

        <div className="mx-auto max-w-[1320px] px-4 sm:px-5 lg:px-8">
          <RecipeStory story={recipe.story} jumpTarget={jumpTarget} />
          <section className="grid gap-x-8 gap-y-4 border-b border-line-soft pb-6 pt-4 lg:grid-cols-[minmax(0,1fr)_330px] xl:grid-cols-[minmax(0,1fr)_360px]">
            {recipe.description && recipe.description !== recipe.story && (
              <p className="max-w-3xl text-base leading-relaxed text-ink-muted">
                {recipe.description}
              </p>
            )}

            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-line-soft text-sm lg:col-start-2 lg:border-l lg:pl-8">
              <div>
                <dt className="text-xs font-bold uppercase tracking-[0.08em] text-ink-soft">Servings</dt>
                <dd className="mt-1 font-bold text-green-deep">{displayedServings ?? "Not specified"}</dd>
              </div>
              <div>
                <dt className="text-xs font-bold uppercase tracking-[0.08em] text-ink-soft">Cook</dt>
                <dd className="mt-1 font-bold text-green-deep">{recipe.cook_minutes ? formatDuration(recipe.cook_minutes) : "Anytime"}</dd>
              </div>
              <div>
                <dt className="text-xs font-bold uppercase tracking-[0.08em] text-ink-soft">Prep</dt>
                <dd className="mt-1 font-bold text-green-deep">{recipe.prep_minutes ? formatDuration(recipe.prep_minutes) : "Anytime"}</dd>
              </div>
              <div>
                <dt className="text-xs font-bold uppercase tracking-[0.08em] text-ink-soft">Scale</dt>
                <dd>
                  {recipe.servings ? (
                    <ServingScaler
                      baseServings={recipe.servings}
                      scale={servingScale}
                      onChange={setServingScale}
                    />
                  ) : (
                    <span className="mt-1 block text-ink-soft">Servings needed to scale</span>
                  )}
                </dd>
              </div>
            </dl>
          </section>

          <div className="grid gap-10 py-8 lg:grid-cols-[minmax(0,1fr)_330px] xl:grid-cols-[minmax(0,1fr)_360px]">
            <div className="min-w-0">
              {recipe.instructions.length > 0 && (
                <section className="max-w-[820px]">
                  <div className="mb-6 flex flex-col gap-3 border-b border-line-soft pb-4 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
                    <div className="min-w-0">
                      <p className="mb-1 text-xs font-bold uppercase tracking-[0.08em] text-accent-cinnamon">
                        Method
                      </p>
                      <h2
                        id="instructions"
                        tabIndex={-1}
                        className="scroll-mt-8 text-3xl font-bold text-green-deep"
                        style={{ fontFamily: "var(--font-playfair)" }}
                      >
                        How to make it
                      </h2>
                    </div>
                    <span className="hidden text-sm font-semibold text-ink-soft sm:block">
                      {recipe.instructions.length} {recipe.instructions.length === 1 ? "step" : "steps"}
                    </span>
                  </div>
                  <InstructionList instructions={recipe.instructions} />
                </section>
              )}
            </div>

            <aside className="space-y-8 border-line-soft lg:sticky lg:top-8 lg:self-start lg:border-l lg:pl-8">
              {recipe.ingredients.length > 0 && (
                <section>
                  <div className="mb-4 border-b border-line-soft pb-3">
                    <p className="mb-1 text-xs font-bold uppercase tracking-[0.08em] text-accent-cinnamon">
                      What you need
                    </p>
                    <h2
                      id="ingredients"
                      tabIndex={-1}
                      className="scroll-mt-8 text-2xl font-bold text-green-deep"
                      style={{ fontFamily: "var(--font-playfair)" }}
                    >
                      Ingredients
                    </h2>
                  </div>
                  <IngredientChecklist
                    ingredients={recipe.ingredients}
                    className="sm:grid-cols-1"
                    scaleFactor={servingScale}
                  />
                </section>
              )}
              <section className="rounded-lg border border-line bg-paper-warm p-4">
                <p className="text-xs font-bold uppercase tracking-[0.08em] text-accent-cinnamon">
                  View only
                </p>
                <p className="mt-2 text-sm leading-relaxed text-ink-muted">
                  Ratings, notes, edits, and grocery actions are available from the online recipe.
                </p>
              </section>
            </aside>
          </div>
          {familyNote?.body.trim() && familyNote.body !== recipe.description && (
            <section className="max-w-3xl border-t border-line-soft py-6">
              <h2 className="font-display text-xl font-bold text-green-deep">Family note</h2>
              <RecipeStoryNote className="mt-2" story={familyNote.body} author={familyNote.author?.full_name ?? undefined} />
            </section>
          )}
        </div>
      </article>
    </AppShell>
  );
}
