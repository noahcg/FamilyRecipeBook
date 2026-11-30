import { getBookSharingAllowance } from "@/lib/entitlements";
import Link from "next/link";
import { BookOpen, Crown, Lock, Plus, Settings, UserPlus, Users } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { CookbookBackLink } from "@/components/book/CookbookBackLink";
import { BookName } from "@/components/book/BookName";
import { Button, EmptyState } from "@/components/ui";
import { MemberProfileCard } from "@/components/members/MemberProfileCard";
import { PendingInvitationsList } from "@/components/members/PendingInvitationsList";
import { PendingShareableInvitations } from "@/components/members/PendingShareableInvitations";
import { getBookMembers, getPendingBookInvitations } from "@/lib/actions/members";
import { getPendingShareableInvitations } from "@/lib/actions/shareableInvitations";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { MemberWithProfile } from "@/lib/types";

interface Props {
  params: Promise<{ bookId: string }>;
}

const ROLE_SECTIONS: { role: string; label: string }[] = [
  { role: "keeper", label: "Keeper" },
  { role: "contributor", label: "Contributors" },
  { role: "family", label: "Family" },
];

const ROLE_GUIDE = [
  {
    label: "Keeper",
    description: "Full control - manages members, settings, and every recipe.",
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

export default async function MembersPage({ params }: Props) {
  const { bookId } = await params;
  const user = await requireUser();
  const supabase = await createClient();

  const [members, memberRes, recipeCounts, bookRes, pendingInvites, pendingLinksResult] = await Promise.all([
    getBookMembers(bookId),
    supabase
      .from("book_members")
      .select("role")
      .eq("book_id", bookId)
      .eq("user_id", user.id)
      .single(),
    supabase
      .from("recipes")
      .select("created_by")
      .eq("book_id", bookId),
    supabase
      .from("recipe_books")
      .select("sharing_enabled,contributors_can_invite")
      .eq("id", bookId)
      .single(),
    getPendingBookInvitations(bookId),
    getPendingShareableInvitations(bookId),
  ]);

  const userRole = memberRes.data?.role ?? null;
  const pendingLinks = pendingLinksResult.success ? pendingLinksResult.data : [];
  const sharingAllowance = userRole === "keeper" ? await getBookSharingAllowance(bookId).catch(() => null) : null;
  const sharingEnabled = bookRes.data?.sharing_enabled ?? false;
  const canInvite = userRole === "keeper" || (userRole === "contributor" && bookRes.data?.contributors_can_invite);
  const pendingCount = pendingInvites.length + pendingLinks.length;
  const inviterNames = Object.fromEntries(members.map((member) => [member.user_id, member.profile?.full_name?.trim() || "a cookbook member"]));
  const countMap: Record<string, number> = {};
  for (const r of recipeCounts.data ?? []) {
    if (!r.created_by) continue;
    countMap[r.created_by] = (countMap[r.created_by] ?? 0) + 1;
  }
  const contributingMembers = members.filter((member) => (countMap[member.user_id] ?? 0) > 0).length;
  const memberSummary = `${members.length} ${members.length === 1 ? "member" : "members"}`;
  const pendingSummary = `${pendingCount} pending ${pendingCount === 1 ? "invite" : "invites"}`;
  const contributorSummary = `${contributingMembers} ${contributingMembers === 1 ? "recipe contributor" : "recipe contributors"}`;

  const grouped = ROLE_SECTIONS.reduce<Record<string, MemberWithProfile[]>>(
    (acc, { role }) => {
      acc[role] = members.filter((m) => m.role === role);
      return acc;
    },
    {}
  );

  return (
    <AppShell bookId={bookId}>
      <div className="mx-auto max-w-[1240px] px-4 py-8 sm:px-5 lg:px-8">
        <header className="mb-7 border-b border-line-soft pb-6">
          <CookbookBackLink bookId={bookId} className="mb-4" />
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
              <p className="mb-2 text-xs font-bold uppercase tracking-[0.08em] text-accent-cinnamon">
                <BookName />
              </p>
              <h1
                className="text-4xl font-bold leading-tight text-green-deep lg:text-5xl"
                style={{ fontFamily: "var(--font-playfair)" }}
              >
                Members
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-muted">
                {memberSummary}
                {userRole === "keeper" && <><span className="mx-2 text-line">|</span>{pendingSummary}</>}
                <span className="mx-2 text-line">|</span>
                {contributorSummary}
              </p>
            </div>

            {canInvite && sharingEnabled && (
              <Link href={`/app/books/${bookId}/members/add`} className="shrink-0">
                <Button variant="primary" size="md" className="h-12 w-full rounded-md px-5 sm:w-auto">
                  <Plus size={17} /> Add Someone
                </Button>
              </Link>
            )}
          </div>
        </header>

        <Link
          href="/guides/how-to-share-your-home-cooked-book"
          className="mb-6 inline-flex min-h-11 items-center text-sm font-semibold text-green-deep underline underline-offset-4"
        >
          Read the guide to sharing and member roles
        </Link>

        {sharingAllowance?.isFree && (
          <p className="mb-6 text-sm text-ink-muted">
            {sharingAllowance.canShare
              ? `${sharingAllowance.used} of 3 sharing spots used, including pending email and single-use invitations. Group links do not reserve spots. Free invitations include Family access.`
              : "Free sharing is available on your oldest cookbook. Existing members keep access to this cookbook."} {" "}
            <Link href="/pricing" className="font-semibold text-green-deep underline underline-offset-4">Get Plus to invite more people or Contributors</Link>
          </p>
        )}

        {!sharingEnabled ? (
          <EmptyState
            title="This cookbook is private"
            description="Members can only be invited after the keeper turns on sharing for this cookbook."
            icon={<Lock size={28} />}
            action={
              userRole === "keeper" ? (
                <Link href={`/app/books/${bookId}/settings`}>
                  <Button variant="primary" size="sm">
                    <Settings size={14} /> Open settings
                  </Button>
                </Link>
              ) : undefined
            }
          />
        ) : members.length === 0 ? (
          <EmptyState
            title="Invite someone you cook with"
            description="Share the book with family or friends so they can read recipes and add notes or memories."
            action={
              userRole === "keeper" ? (
                <Link href={`/app/books/${bookId}/members/add`}>
                  <Button variant="primary" size="sm">
                    <UserPlus size={14} /> Add someone
                  </Button>
                </Link>
              ) : undefined
            }
          />
        ) : (
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_340px]">
            <div className="min-w-0 space-y-10">
              {userRole === "keeper" && pendingInvites.length > 0 && (
                <PendingInvitationsList bookId={bookId} invitations={pendingInvites} inviterNames={inviterNames} />
              )}
              {userRole === "keeper" && <PendingShareableInvitations bookId={bookId} invitations={pendingLinks} inviterNames={inviterNames} />}
              {userRole === "keeper" && !pendingLinksResult.success && <p role="alert" className="text-sm text-danger">Could not load invitation links. Refresh to try again.</p>}
              {ROLE_SECTIONS.map(({ role, label }) => {
                const group = grouped[role] ?? [];
                if (group.length === 0) return null;
                return (
                  <section
                    key={role}
                    className="scroll-mt-6 border-b border-line-soft pb-8 last:border-b-0"
                  >
                    <div className="mb-4 flex items-baseline gap-4">
                    <h2
                      className="text-2xl font-bold leading-tight text-green-deep"
                      style={{ fontFamily: "var(--font-playfair)" }}
                    >
                      {label}
                    </h2>
                    <span className="h-px flex-1 bg-line-soft" />
                  </div>
                    <div className="grid gap-3 md:grid-cols-2">
                      {group.map((m) => (
                        <Link
                          key={m.id}
                          href={`/app/books/${bookId}/members/${m.user_id}`}
                        >
                          <MemberProfileCard
                            member={m}
                            recipeCount={countMap[m.user_id] ?? 0}
                          />
                        </Link>
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>

            <aside className="hidden lg:sticky lg:top-8 lg:block lg:self-start">
              <div className="rounded-lg border border-line bg-card p-5 shadow-[var(--shadow-paper)]">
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
            </aside>
          </div>
        )}
      </div>
    </AppShell>
  );
}
