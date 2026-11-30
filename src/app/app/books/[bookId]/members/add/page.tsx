import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getBookSharingAllowance } from "@/lib/entitlements";
import { BookOpen, Crown, Lock, Mail, Settings, Users } from "lucide-react";
import Link from "next/link";
import { AppShell } from "@/components/layout/AppShell";
import { InvitationMethodTabs } from "@/components/members/InvitationMethodTabs";
import { CookbookBackLink } from "@/components/book/CookbookBackLink";
import { getBook } from "@/lib/actions/books";
import { Button, EmptyState } from "@/components/ui";

interface Props {
  params: Promise<{ bookId: string }>;
}

const ROLE_GUIDE = [
  {
    label: "Keeper",
    description: "Full control: manages members, settings, and every recipe.",
    icon: Crown,
  },
  {
    label: "Contributor",
    description: "Can read recipes and add notes or memories. They can add recipes and edit their own while the owner has Plus. They can invite people if the keeper allows it.",
    icon: BookOpen,
  },
  {
    label: "Family",
    description: "Can read recipes, react, and add notes or memories.",
    icon: Users,
  },
];

export default async function AddMemberPage({ params }: Props) {
  const { bookId } = await params;
  const book = await getBook(bookId);
  const user = await requireUser();
  const role = book?.members?.find((member) => member.user_id === user.id)?.role;
  if (!book || !(role === "keeper" || (role === "contributor" && book.contributors_can_invite))) notFound();
  const sharingAllowance = await getBookSharingAllowance(bookId).catch(() => null);

  return (
    <AppShell bookId={bookId}>
      <div className="px-4 py-8 sm:px-5 lg:px-8">
        <div className="mb-7 border-b border-line-soft pb-6">
          <CookbookBackLink bookId={bookId} href={`/app/books/${bookId}/members`} label="Members" className="mb-4" />
          <h1
            className="text-3xl font-bold leading-tight text-green-deep"
            style={{ fontFamily: "var(--font-playfair)" }}
          >
            Share this book with someone
          </h1>
          <p className="mt-2 max-w-prose text-sm text-ink-muted">
            Invite people to read recipes and add notes or memories. With Plus, the cookbook owner can also offer Contributor access so invitees can add recipes.
          </p>
        </div>

        {book?.sharing_enabled ? (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-8">
            <div className="rounded-xl border border-line-soft bg-card p-5 sm:p-6">
              <InvitationMethodTabs bookId={bookId} bookTitle={book.title} sharingAllowance={sharingAllowance} />
            </div>

            <aside className="space-y-5">
              <div className="rounded-xl border border-line-soft bg-card/70 p-5 sm:p-6">
                <h2 className="text-sm font-bold text-ink">How roles work</h2>
                <ul className="mt-4 space-y-4">
                  {ROLE_GUIDE.map(({ label, description, icon: Icon }) => (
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
              </div>

              <div className="flex items-start gap-3 rounded-xl border border-line-soft bg-card/70 p-5 sm:p-6">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-honey/15 text-accent-cinnamon">
                  <Mail size={16} strokeWidth={1.75} />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink">Inviting someone</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">
                    Send an email invitation or share a link with a group in a message.
                    They join after accepting the invitation.
                  </p>
                </div>
              </div>
            </aside>
          </div>
        ) : (
          <EmptyState
            icon={<Lock size={28} />}
            title="Sharing is off"
            description="Turn on sharing for this cookbook before inviting members."
            action={role === "keeper" ? (
              <Link href={`/app/books/${bookId}/settings`}>
                <Button variant="primary" size="sm">
                  <Settings size={14} /> Open settings
                </Button>
              </Link>
            ) : undefined}
          />
        )}
      </div>
    </AppShell>
  );
}
