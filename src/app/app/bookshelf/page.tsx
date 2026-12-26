import Link from "next/link";
import { BookshelfPage } from "@/components/book/BookshelfPage";
import { AppShell } from "@/components/layout/AppShell";
import { getCookbookNavData } from "@/lib/actions/books";
import { getOfficialCollectionLibrary } from "@/lib/officialCollections";

export default async function BookshelfRoute({ searchParams }: { searchParams: Promise<{ collectionRemoved?: string; billing?: string; draft?: string }> }) {
  const [{ books }, collections, search] = await Promise.all([getCookbookNavData(), getOfficialCollectionLibrary(), searchParams]);
  const checkoutReturned = search.billing === "canceled" || search.billing === "processing";

  return (
    <AppShell appStoreAnnouncement={process.env.HOME_COOKED_APP_STORE_LIVE === "true"}>
      {checkoutReturned && (
        <div className="mx-5 mt-5 rounded-sm bg-green-pale p-4 text-sm text-green-deep">
          <p role="status" className="font-bold">
            {search.billing === "canceled"
              ? "Checkout was canceled."
              : "Plus access is available once your subscription is confirmed. If you still see the cookbook limit, wait a moment and try again."}
          </p>
          {search.draft === "1" && (
            <Link className="mt-1 inline-flex min-h-11 items-center font-semibold underline underline-offset-4" href="/onboarding/create-book">
              Return to the cookbook form
            </Link>
          )}
        </div>
      )}
      {search.collectionRemoved === "1" && <p role="status" className="mx-5 mt-5 rounded-sm bg-green-pale p-4 text-sm font-bold text-green-deep">Collection removed from your bookshelf.</p>}
      <BookshelfPage books={books} collections={collections} />
    </AppShell>
  );
}
