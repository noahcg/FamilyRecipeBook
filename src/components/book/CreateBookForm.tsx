"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { clsx } from "clsx";
import { Lock, Users } from "lucide-react";
import { Button, Input, Textarea, BookCoverArt } from "@/components/ui";
import { BOOK_COVER_COLORS } from "@/lib/bookCovers";
import { createBookSchema, type CreateBookInput } from "@/lib/validators/book";
import { createBook } from "@/lib/actions/books";
import { CookbookLimitDialog } from "./CookbookLimitDialog";

const DRAFT_LIFETIME_MS = 2 * 60 * 60 * 1000;

export function CreateBookForm({ plan, userId }: { plan: "free" | "plus"; userId: string }) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitLocked, setSubmitLocked] = useState(false);
  const [creationToken] = useState(() => crypto.randomUUID());
  const [showLimit, setShowLimit] = useState(false);
  const submitButton = useRef<HTMLButtonElement>(null);
  const closeLimit = useCallback(() => {
    setShowLimit(false);
    requestAnimationFrame(() => submitButton.current?.focus());
  }, []);
  const draftKey = `home-cooked:checkout-cookbook-draft:${userId}`;

  const {
    register,
    control,
    handleSubmit,
    setValue,
    getValues,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateBookInput>({
    resolver: zodResolver(createBookSchema),
    defaultValues: {
      title: "",
      cover_style: BOOK_COVER_COLORS[0].hex,
      icon: "bowl",
      sharing_enabled: false,
      creation_token: creationToken,
    },
  });

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(draftKey);
      if (!saved) return;
      sessionStorage.removeItem(draftKey);
      const { values, expiresAt } = JSON.parse(saved);
      const draft = createBookSchema.safeParse(values);
      if (draft.success && typeof expiresAt === "number" && expiresAt > Date.now()) reset(draft.data);
    } catch {
      // The form remains usable when browser storage is unavailable or expired.
    }
  }, [draftKey, reset]);

  function saveCheckoutDraft() {
    try {
      sessionStorage.setItem(draftKey, JSON.stringify({ values: getValues(), expiresAt: Date.now() + DRAFT_LIFETIME_MS }));
    } catch {
      // Checkout can still proceed when browser storage is disabled.
    }
  }

  const watchedTitle = useWatch({ control, name: "title" });
  const selectedStyle = useWatch({ control, name: "cover_style" });
  const sharingEnabled = useWatch({ control, name: "sharing_enabled" });

  async function onSubmit(data: CreateBookInput) {
    if (submitLocked) return;
    setSubmitLocked(true);
    setServerError(null);
    // Keep this token stable across retries. If the first request reached the
    // server but its response was lost, the retry can resolve to the same book.
    try {
      const result = await createBook(data);
      if (!result.success) {
        setSubmitLocked(false);
        if (result.code === "COOKBOOK_LIMIT_REACHED") {
          setShowLimit(true);
        } else {
          setServerError(result.error);
        }
        return;
      }
      router.push(`/app/books/${result.data.id}/recipes`);
    } catch (error) {
      setSubmitLocked(false);
      console.error("[CreateBookForm] createBook failed", error);
      setServerError(
        "We couldn’t create that cookbook right now. Please try again."
      );
    }
  }

  function onInvalid() {
    setServerError("Please fix the highlighted fields before creating your cookbook.");
  }

  return (
    <form onSubmit={handleSubmit(onSubmit, onInvalid)} className="w-full space-y-6" noValidate>
      <div className="space-y-4">
        <Input
          label="Book title"
          required
          placeholder="e.g. The Family Table, Mom's Recipe Box"
          error={errors.title?.message}
          {...register("title")}
        />

        <Textarea
          label="Description (optional)"
          placeholder="A little about this book…"
          error={errors.description?.message}
          {...register("description")}
        />
      </div>

      <div>
        <p className="text-sm font-semibold text-ink mb-3">Sharing</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {[
            {
              value: false,
              label: "Private",
              description: "Only you can access this cookbook until you turn sharing on.",
              icon: Lock,
            },
            {
              value: true,
              label: "Shared",
              description:
                plan === "plus"
                  ? "Invite as many people as you like, with Family or Contributor access."
                  : "Invite up to 3 people with Family access. Upgrade to Plus for unlimited sharing and Contributors.",
              icon: Users,
            },
          ].map((option) => {
            const Icon = option.icon;
            const selected = sharingEnabled === option.value;
            return (
              <button
                key={option.label}
                type="button"
                onClick={() => setValue("sharing_enabled", option.value)}
                aria-pressed={selected}
                className={clsx(
                  "flex min-h-28 items-start gap-3 rounded-lg border p-4 text-left transition-[border-color,background-color,box-shadow]",
                  selected
                    ? "border-green-deep bg-green-pale/70 shadow-xs"
                    : "border-line-soft bg-white-soft/60 hover:bg-card"
                )}
              >
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-card text-green-deep">
                  <Icon size={17} />
                </span>
                <span>
                  <span className="block text-sm font-bold text-green-deep">{option.label}</span>
                  <span className="mt-1 block text-sm leading-relaxed text-ink-muted">
                    {option.description}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Cover color picker */}
      <div>
        <p className="text-sm font-semibold text-ink mb-3">Cover color</p>
        <div className="flex flex-wrap gap-2.5">
          {BOOK_COVER_COLORS.map((c) => {
            const selected = selectedStyle === c.hex;
            return (
              <button
                key={c.hex}
                type="button"
                onClick={() => setValue("cover_style", c.hex)}
                className={clsx(
                  "h-9 w-9 rounded-full border-2 transition-transform",
                  selected
                    ? "scale-110 border-green-deep shadow-sm"
                    : "border-transparent opacity-70 hover:opacity-100"
                )}
                style={{ background: c.hex }}
                title={c.label}
                aria-label={c.label}
                aria-pressed={selected}
              />
            );
          })}
        </div>
      </div>

      <div className="flex items-center gap-4 rounded-lg border border-line-soft bg-white-soft/60 p-3">
        <BookCoverArt
          title={watchedTitle.trim() || "Your Book"}
          seed="preview"
          color={selectedStyle}
          className="w-20 shrink-0"
        />
        <div className="min-w-0">
          <p className="text-xs font-extrabold uppercase tracking-[0.08em] text-accent-cinnamon">
            Cover preview
          </p>
          <p className="mt-1 text-sm font-bold text-green-deep">
            {watchedTitle.trim() || "Your Book"}
          </p>
          <p className="mt-1 text-sm leading-relaxed text-ink-muted">
            This is how your cookbook will appear in your book list.
          </p>
        </div>
      </div>

      {serverError && (
        <div
          className="rounded-lg border border-danger/30 bg-danger/5 px-4 py-3 text-sm font-medium text-danger"
          role="alert"
          aria-live="assertive"
        >
          {serverError}
        </div>
      )}

      <Button ref={submitButton} type="submit" variant="primary" fullWidth loading={isSubmitting || submitLocked}>
        Create book
      </Button>
      <CookbookLimitDialog
        open={showLimit && !isSubmitting}
        onClose={closeLimit}
        beforeCheckout={saveCheckoutDraft}
      />
    </form>
  );
}
