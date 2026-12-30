import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { lookupInvitation } from "@/lib/actions/members";
import { InviteUnavailable, SignedOutCta, WrongAccount } from "./states";
import { getSetupProfile } from "@/lib/profileCompletion";
import { EntryShell } from "@/components/layout/EntryShell";
import { NameCaptureForm } from "@/components/onboarding/NameCaptureForm";
import { SetupAccount } from "@/components/onboarding/SetupAccount";
import { invitationAccessDescription } from "@/lib/collaborationCopy";

interface Props {
  params: Promise<{ token: string }>;
}

export default async function InvitePage({ params }: Props) {
  const { token } = await params;
  const invitation = await lookupInvitation(token);
  const nextPath = `/invite/${token}`;

  if (!invitation) {
    return <InviteUnavailable nextPath={nextPath} />;
  }

  const user = await getUser();
  const emailMatches =
    user?.email?.toLowerCase() === invitation.email.toLowerCase();
  const isExpired = new Date(invitation.expires_at) < new Date();
  const isAccepted = !!invitation.accepted_at;

  if (user && emailMatches && !isExpired) {
    if (isAccepted) redirect(`/app/books/${invitation.book_id}`);
    const { name, returning } = await getSetupProfile(user.id);
    const role = invitation.role === "family" ? "family member" : "contributor";
    return (
      <EntryShell
        eyebrow="Cookbook invitation"
        title={invitation.cookbook_title}
        description={`You’re invited as a ${role}. ${invitationAccessDescription(invitation.role, invitation.ownerHasPlus)}`}
        sideImageSrc="/images/entry/add-family.jpg"
        sideImageAlt="Family-style dinner table"
        sideTitle="The recipes are waiting for one more cook."
        footer={<SetupAccount email={user.email} nextPath={nextPath} />}
      >
        <NameCaptureForm userId={user.id} initialName={name} returning={returning} destination={{ kind: "invite", token }} />
      </EntryShell>
    );
  }

  if (isExpired || isAccepted) {
    return (
      <InviteUnavailable
        nextPath={nextPath}
        message={
          isAccepted
            ? "This invitation has already been accepted."
            : "This invitation has expired. Ask the cookbook keeper to send a new one."
        }
      />
    );
  }

  if (user && !emailMatches) {
    return <WrongAccount user={user.email!} invite={invitation.email} token={token} />;
  }

  return <SignedOutCta invitation={invitation} token={token} />;
}
