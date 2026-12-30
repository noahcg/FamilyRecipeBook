import Link from "next/link";
import { invitationAccessDescription } from "@/lib/collaborationCopy";
import type { InvitationLookup } from "@/lib/actions/members";
import { AlertCircle, ChefHat, MailWarning } from "lucide-react";
import { Button } from "@/components/ui";
import { EntryShell } from "@/components/layout/EntryShell";
import { signOut } from "@/lib/actions/auth";

const ROLE_LABELS: Record<string, string> = {
  contributor: "contributor",
  family: "family member",
};

export function InviteUnavailable({
  nextPath,
  message = "This invitation link is no longer valid.",
}: {
  nextPath: string;
  message?: string;
}) {
  return (
    <EntryShell
      eyebrow="Invitation"
      title="Invitation no longer valid"
      description={message}
      maxWidth="md"
      sideImageSrc="/images/entry/add-family.jpg"
      sideImageAlt="Family-style dinner table"
      sideTitle="The recipes keep cooking, with or without this invite."
      sideDescription="If you think this is wrong, ask the cookbook keeper to send a fresh invitation."
      sideNote="Keep the memories that go with the recipes."
    >
      <div className="text-center">
        <div
          className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl shadow-sm"
          style={{ background: "var(--color-sage-soft)" }}
        >
          <AlertCircle size={26} className="text-accent-cinnamon" />
        </div>
        <p className="mb-6 text-sm leading-relaxed text-ink-muted">
          {message}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Link href="/app" className="inline-flex min-h-12 items-center rounded-sm bg-green-deep px-5 font-bold text-ink-inverse">Open Home Cooked</Link>
          <a href={nextPath} className="inline-flex min-h-11 items-center font-bold text-green-deep underline">Check invitation again</a>
        </div>
      </div>
    </EntryShell>
  );
}

export function WrongAccount({
  user,
  invite,
  token,
}: {
  user: string;
  invite: string;
  token: string;
}) {
  const nextPath = `/invite/${token}`;
  return (
    <EntryShell
      eyebrow="Switch accounts"
      title="This invitation is for a different account"
      description={`You are signed in as ${user}, but the invitation was sent to ${invite}. Sign out and continue to accept the invitation.`}
      maxWidth="md"
      sideImageSrc="/images/entry/add-family.jpg"
      sideImageAlt="Family-style dinner table"
      sideTitle="Right person, right invite."
      sideDescription={`Sign out so we can sign you back in as ${invite} and add you to the cookbook.`}
      sideNote="Make sure the right cook joins the kitchen."
    >
      <div className="text-center">
        <div
          className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl shadow-sm"
          style={{ background: "var(--color-sage-soft)" }}
        >
          <MailWarning size={26} className="text-accent-cinnamon" />
        </div>
        <p className="mb-6 text-sm leading-relaxed text-ink-muted">
          You can sign out and return here to accept as <strong>{invite}</strong>.
        </p>
        <form action={signOut} className="space-y-3">
          <input type="hidden" name="redirect_to" value={nextPath} />
          <Button type="submit" variant="primary" fullWidth>
            Sign out and continue
          </Button>
        </form>
        <Link
          href="/app"
          className="mt-4 inline-block text-sm text-ink-soft hover:text-ink"
        >
          Stay signed in and go to my cookbook
        </Link>
      </div>
    </EntryShell>
  );
}

export function SignedOutCta({
  invitation,
  token,
}: {
  invitation: Pick<InvitationLookup, "email" | "role" | "cookbook_title" | "ownerHasPlus">;
  token: string;
}) {
  const nextParam = encodeURIComponent(`/invite/${token}`);
  const emailParam = encodeURIComponent(invitation.email);
  const roleLabel = ROLE_LABELS[invitation.role] ?? invitation.role;
  return (
    <EntryShell
      eyebrow="You have been invited"
      title="Pull up a chair."
      description={`You’re invited to ${invitation.cookbook_title} as a ${roleLabel}.`}
      maxWidth="md"
      sideImageSrc="/images/entry/add-family.jpg"
      sideImageAlt="Family-style dinner table"
      sideTitle="The recipes are waiting for one more cook."
      sideDescription={`Use ${invitation.email} to join. We kept your spot at the table.`}
      sideNote="Recipes are better when everyone can add their part."
    >
      <div>
        <div
          className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl shadow-sm"
          style={{ background: "var(--color-sage-soft)" }}
        >
          <ChefHat size={26} className="text-green-deep" />
        </div>
        <p className="mb-2 text-center text-sm font-bold text-green-deep">
          {invitation.cookbook_title}
        </p>
        <p className="mb-3 text-center text-sm leading-relaxed text-ink-muted">
          {invitationAccessDescription(invitation.role, invitation.ownerHasPlus)}
        </p>
        <p className="mb-6 text-center text-sm leading-relaxed text-ink-muted">
          We&rsquo;ll email a sign-in code to <strong>{invitation.email}</strong>.
        </p>

        <Link href={`/sign-in?next=${nextParam}&email=${emailParam}`} className="block">
          <Button variant="primary" fullWidth>
            Continue to accept
          </Button>
        </Link>

        <p className="mt-5 text-center text-xs text-ink-soft">
          {invitation.ownerHasPlus === false
            ? "Already a member? Sign in to open the cookbook."
            : "After signing in, choose Join cookbook to accept the invitation."}
        </p>
      </div>
    </EntryShell>
  );
}
