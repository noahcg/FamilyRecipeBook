import { notFound } from "next/navigation";
import { requireProfileName } from "@/lib/profileCompletion";
import { requireUser } from "@/lib/auth";
import { getBookSharingAllowance } from "@/lib/entitlements";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Lock } from "lucide-react";
import { AddMemberForm } from "@/components/book/AddMemberForm";
import { EntryShell } from "@/components/layout/EntryShell";
import { Button, EmptyState } from "@/components/ui";
import { getBook } from "@/lib/actions/books";

interface Props {
  searchParams: Promise<{ bookId?: string }>;
}

export default async function AddMemberOnboardingPage({ searchParams }: Props) {
  const { bookId } = await searchParams;
  if (!bookId) redirect("/onboarding/create-book");
  const book = await getBook(bookId);
  const user = await requireUser();
  await requireProfileName(user.id, `/onboarding/add-member?bookId=${encodeURIComponent(bookId)}`);
  if (!book || !book.members?.some((member) => member.user_id === user.id && member.role === "keeper")) notFound();
  const sharingAllowance = await getBookSharingAllowance(bookId).catch(() => null);

  return (
    <EntryShell
      eyebrow="Optional"
      title={book?.sharing_enabled ? "Share this book with someone" : "Your private cookbook is ready"}
      description={
        book?.sharing_enabled
          ? "Invite family to read recipes, react, and add notes or memories."
          : "You can turn on sharing later from cookbook settings when you are ready to invite members."
      }
      maxWidth="md"
      sideImageSrc="/images/entry/add-family.jpg"
      sideImageAlt="Family-style dinner table with shared food"
      sideTitle="Bring the people behind the recipes into the book."
      sideDescription="Free includes up to 3 people with Family access. A cookbook owner with Plus can also invite Contributors to add recipes with a free account."
      sideNote="Recipes are better when everyone can add their part."
    >
      {book?.sharing_enabled ? (
        <AddMemberForm
                sharingAllowance={sharingAllowance}
          bookId={bookId}
          onSuccessRedirect={`/app/books/${bookId}`}
          skipLabel="Skip for now"
          skipHref={`/app/books/${bookId}`}
        />
      ) : (
        <EmptyState
          icon={<Lock size={28} />}
          title="Sharing is off"
          description="Only you can access this cookbook right now."
          action={
            <Link href={`/app/books/${bookId}`}>
              <Button variant="primary">Open cookbook</Button>
            </Link>
          }
        />
      )}
    </EntryShell>
  );
}
