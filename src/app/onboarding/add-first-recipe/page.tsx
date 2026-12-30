import { redirect } from "next/navigation";
import Link from "next/link";
import { RecipeForm } from "@/components/recipe/RecipeForm";
import { getAISettings } from "@/lib/actions/aiSettings";
import { listCategories } from "@/lib/actions/categories";
import { getEffectiveEntitlements } from "@/lib/entitlements";
import { requireProfileName } from "@/lib/profileCompletion";
import { requireUser } from "@/lib/auth";
import { EntryShell } from "@/components/layout/EntryShell";
import { AccountProvider } from "@/lib/context/AccountContext";
import { isAdminEmail } from "@/lib/admin";
import { createClient } from "@/lib/supabase/server";

interface Props {
  searchParams: Promise<{ bookId?: string }>;
}

export default async function AddFirstRecipePage({ searchParams }: Props) {
  const { bookId } = await searchParams;
  if (!bookId) redirect("/onboarding/create-book");
  const user = await requireUser();
  await requireProfileName(user.id, `/onboarding/add-first-recipe?bookId=${encodeURIComponent(bookId)}`);
  const [aiSettings, categories] = await Promise.all([
    getAISettings(),
    listCategories(bookId),
  ]);
  const billing = await getEffectiveEntitlements(user.id);
  const supabase = await createClient();
  const { data: unitSettings } = await supabase.from("user_settings").select("metric_units").eq("user_id", user.id).maybeSingle();
  const hasOpenAIKey = aiSettings.ai_provider === "openai" && !!aiSettings.ai_api_key;

  return (
    <AccountProvider isAdmin={isAdminEmail(user.email)} plan={billing.plan} initialMetricUnits={unitSettings?.metric_units ?? false}>
    <EntryShell
      eyebrow="Optional"
      title="Add your first recipe"
      description="Start with a dish everyone knows. You can use a photo import, manual entry, or skip and come back later."
      maxWidth="xl"
      framed={false}
      sideImageSrc="/images/entry/add-first.jpg"
      sideImageAlt="Homemade dish beside handwritten recipe notes"
      sideTitle="The first recipe sets the table."
      sideDescription="Add one favorite now, then invite family to help fill the rest of the book."
      sideNote="Start with the one everyone knows."
      footer={
        <p className="mt-6 text-center text-sm text-ink-soft">
          <Link href={`/app/books/${bookId}`} className="hover:text-ink underline underline-offset-2">
            Skip for now
          </Link>
        </p>
      }
    >
      <Link
        href="/guides/how-to-add-your-first-recipe-to-home-cooked"
        target="_blank"
        rel="noopener noreferrer"
        className="mb-5 inline-flex min-h-11 items-center text-sm font-semibold text-green-deep underline underline-offset-4"
      >
        Help choosing an entry method (opens in a new tab)
      </Link>
      <RecipeForm
        bookId={bookId}
        categories={categories}
        hasOpenAIKey={hasOpenAIKey}
        enablePasteEntry={billing.plan === "plus"}
        onSuccessRedirect={`/onboarding/add-member?bookId=${bookId}`}
      />
    </EntryShell>
    </AccountProvider>
  );
}
