import Link from "next/link";
import { createHash } from "node:crypto";
import type { Metadata } from "next";
import { cache } from "react";
import { ChefHat } from "lucide-react";
import { EntryShell } from "@/components/layout/EntryShell";
import { JoinShareableInvitationButton } from "@/components/members/JoinShareableInvitationButton";
import { Button } from "@/components/ui";
import { signOut } from "@/lib/actions/auth";
import { lookupShareableInvitation } from "@/lib/actions/shareableInvitations";
import { invitationAccessDescription } from "@/lib/collaborationCopy";
import { getUser } from "@/lib/auth";
import { getInvitationShareCard } from "@/lib/shareCard";
import { InviteUnavailable } from "../../[token]/states";
import { requireProfileName } from "@/lib/profileCompletion";

const getInvitation = cache(lookupShareableInvitation);

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const invitation = await getInvitation(token);
  const title = invitation ? `You're invited to ${invitation.cookbookTitle}` : "Cookbook invitation";
  const description = invitation
    ? `Join ${invitation.cookbookTitle} on Home Cooked.`
    : "Open your invitation to join a cookbook on Home Cooked.";
  const card = invitation ? await getInvitationShareCard(token) : null;
  const cardVersion = card ? createHash("sha256").update(JSON.stringify(["5", card.title, card.photo, card.credit, card.showEyebrow])).digest("hex").slice(0, 16) : null;
  const image = { url: card ? `/invite/link/${token}/card?v=${cardVersion}` : "/opengraph-image", width: 1200, height: 630, alt: card ? `${card.title} cookbook invitation` : "Home Cooked family recipe book preview" };

  return {
    title,
    description,
    robots: { index: false, follow: false },
    openGraph: { type: "website", siteName: "Home Cooked", title, description, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image.url] },
  };
}

export default async function ShareableInvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const nextPath = `/invite/link/${token}`;
  const [invitation, user] = await Promise.all([getInvitation(token, true), getUser()]);
  if (!invitation) {
    return <InviteUnavailable nextPath={nextPath} message="This invitation link has expired or is no longer available. Ask the cookbook keeper for a new link." />;
  }

  if (user) await requireProfileName(user.id, nextPath);

  const roleLabel = invitation.role === "contributor" ? "contributor" : "family member";
  return (
    <EntryShell
      eyebrow="You have been invited"
      title="Pull up a chair."
      description={`You’re invited to ${invitation.cookbookTitle} as a ${roleLabel}.`}
      maxWidth="md"
      sideImageSrc="/images/entry/add-family.jpg"
      sideImageAlt="Family-style dinner table"
      sideTitle="The recipes are waiting for one more cook."
      sideDescription="Join the people who share this cookbook."
      sideNote="Keep the memories that go with the recipes."
    >
      <div className="text-center">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-green-soft text-green-deep">
          <ChefHat size={26} />
        </div>
        <p className="mb-2 text-sm font-bold text-green-deep">{invitation.cookbookTitle}</p>
        <p className="mb-3 text-sm leading-relaxed text-ink-muted">
          {invitationAccessDescription(invitation.role, invitation.ownerHasPlus)}
        </p>
        <p className="mb-5 text-sm text-ink-muted">Already a member? Your current access stays the same.</p>
        {user ? (
          <>
            <p className="mb-5 text-sm text-ink-muted">Signed in as <strong>{user.email}</strong>. Use the button below to continue.</p>
            <JoinShareableInvitationButton token={token} />
            <form action={signOut} className="mt-4">
              <input type="hidden" name="redirect_to" value={nextPath} />
              <Button type="submit" variant="ghost" size="sm" className="min-h-11">Use a different account</Button>
            </form>
          </>
        ) : (
          <>
            <p className="mb-5 text-sm text-ink-muted">Sign in or create an account to continue.</p>
            <Link href={`/sign-in?next=${encodeURIComponent(nextPath)}`} className="block">
              <Button variant="primary" fullWidth>Continue to sign in</Button>
            </Link>
          </>
        )}
      </div>
    </EntryShell>
  );
}
