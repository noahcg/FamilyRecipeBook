import Link from "next/link";
import { z } from "zod";
import { getSetupProfile } from "@/lib/profileCompletion";
import { SetupAccount } from "@/components/onboarding/SetupAccount";
import { Pencil, Sparkles, Users } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { CreateBookForm } from "@/components/book/CreateBookForm";
import { getUserBooks } from "@/lib/actions/books";
import { requireUser } from "@/lib/auth";
import { isAdminEmail } from "@/lib/admin";
import { AccountProvider } from "@/lib/context/AccountContext";
import { getEffectiveEntitlements } from "@/lib/entitlements";
import { createClient } from "@/lib/supabase/server";

const TIPS = [
  {
    label: "Change it later",
    description: "The title, cover, and description can all be edited anytime.",
    icon: Pencil,
  },
  {
    label: "Add recipes next",
    description: "Once it's created, save your own recipes or generate an idea.",
    icon: Sparkles,
  },
  {
    label: "Share when ready",
    description: "Keep it private for now and invite family whenever you like.",
    icon: Users,
  },
];

export default async function CreateBookPage({ searchParams }: { searchParams: Promise<{ recipe?: string }> }) {
  const { recipe } = await searchParams;
  const returnToRecipe = z.uuid().safeParse(recipe).data;
  const user = await requireUser();
  const [books, supabase, billing, { name, returning }] = await Promise.all([
    getUserBooks(),
    createClient(),
    getEffectiveEntitlements(user.id),
    getSetupProfile(user.id),
  ]);

  const { data: settings } = await supabase
    .from("user_settings")
    .select("default_book_id, metric_units")
    .eq("user_id", user.id)
    .maybeSingle();
  const defaultBookId = settings?.default_book_id ?? null;

  // This page lives outside any single book, so point the shell's nav at the
  // user's current book. A brand-new user with no books gets the bare page.
  const navBookId =
    defaultBookId && books.some((book) => book.id === defaultBookId)
      ? defaultBookId
      : books[0]?.id ?? null;

  const onboarding = !books.length || !name;
  const content = (
    <div className="px-4 py-8 sm:px-5 lg:px-8">
      <div className="mb-7 border-b border-line-soft pb-6">
        <h1
          className="text-3xl font-bold leading-tight text-green-deep"
          style={{ fontFamily: "var(--font-playfair)" }}
        >
          Create a cookbook
        </h1>
        <p className="mt-2 max-w-prose text-sm text-ink-muted">
          {returnToRecipe
            ? "Once your cookbook is ready, you’ll return to the recipe to save it."
            : "Choose a title now. You can change the cover and invite family anytime."}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-8">
        <div className="rounded-xl border border-line-soft bg-card p-5 sm:p-6">
          <CreateBookForm plan={billing.plan} userId={user.id} compact={onboarding} initialName={onboarding && !returning ? name : undefined} returnToRecipe={returnToRecipe} />
          {onboarding && (
            <SetupAccount email={user.email} billing={billing} nextPath={returnToRecipe ? `/onboarding/create-book?recipe=${returnToRecipe}` : "/onboarding/create-book"} />
          )}
        </div>

        <aside>
          <div className="rounded-xl border border-line-soft bg-card/70 p-5 sm:p-6">
            <h2 className="text-sm font-bold text-ink">How it works</h2>
            <ul className="mt-4 space-y-4">
              {TIPS.map(({ label, description, icon: Icon }) => (
                <li key={label} className="flex items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-green-soft text-green-deep">
                    <Icon size={16} strokeWidth={1.75} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink">{label}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">
                      {description}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
            <Link
              href="/guides/how-to-set-up-your-first-home-cooked-book"
              target="_blank"
              rel="noopener noreferrer"
              className="mt-5 inline-flex min-h-11 items-center text-sm font-semibold text-green-deep underline underline-offset-4"
            >
              Help setting up your cookbook (opens in a new tab)
            </Link>
          </div>
        </aside>
      </div>
    </div>
  );

  return (
    <AccountProvider isAdmin={isAdminEmail(user.email)} plan={billing.plan} initialMetricUnits={settings?.metric_units ?? false}>
      <AppShell bookId={navBookId ?? undefined} lockNav={!navBookId}>
        {content}
      </AppShell>
    </AccountProvider>
  );
}
