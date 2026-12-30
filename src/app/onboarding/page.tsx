import Link from "next/link";
import { EntryShell } from "@/components/layout/EntryShell";
import { CreateBookForm } from "@/components/book/CreateBookForm";
import { NameCaptureForm } from "@/components/onboarding/NameCaptureForm";
import { SetupAccount } from "@/components/onboarding/SetupAccount";
import { getPendingInvitationsForCurrentUser } from "@/lib/actions/members";
import { requireUser } from "@/lib/auth";
import { getEffectiveEntitlements } from "@/lib/entitlements";
import { getSetupProfile } from "@/lib/profileCompletion";

export default async function OnboardingPage({ searchParams }: {
  searchParams: Promise<{ collectionRemoved?: string }>;
}) {
  const user = await requireUser();
  const [search, invitations, { name, returning }, billing] = await Promise.all([
    searchParams,
    getPendingInvitationsForCurrentUser(),
    getSetupProfile(user.id),
    getEffectiveEntitlements(user.id),
  ]);
  const joining = Boolean(invitations?.length);

  return (
    <EntryShell
      eyebrow={returning ? "Your bookshelf" : "Welcome to Home Cooked"}
      title={joining ? "Join your family’s cookbook" : "Start your cookbook"}
      description={returning
        ? "Join a shared cookbook or start a private one of your own."
        : joining
        ? "Check your invitation and choose the name your family will see."
        : "Give your cookbook a title. You can change it anytime."}
      sideTitle={joining ? "A place at your family’s table." : "Make it yours, one recipe at a time."}
      sideDescription={joining
        ? "Open your invitation to see the recipes your family has shared."
        : "Add your first recipe when you’re ready. You can invite family later from your cookbook settings."}
      footer={<SetupAccount email={user.email} nextPath="/onboarding" billing={billing} />}
    >
      {search.collectionRemoved === "1" && (
        <p role="status" className="mb-5 rounded-sm bg-green-pale p-4 text-sm font-bold text-green-deep">
          Collection removed from your bookshelf. You can add it again using its original link.
        </p>
      )}
      {invitations === null && (
        <p role="alert" className="mb-4 text-sm text-danger">
          We couldn’t check your invitations.{" "}
          <a href="/onboarding" className="inline-flex min-h-11 items-center font-bold underline">Check again</a>
        </p>
      )}
      {joining && invitations ? (
        <>
          <NameCaptureForm userId={user.id} initialName={name} returning={returning} destination={{ kind: "pending", invitations }} />
          <Link href="/onboarding/create-book" className="mt-3 flex min-h-11 items-center justify-center text-sm font-bold text-green-deep underline">
            Create my own cookbook instead
          </Link>
        </>
      ) : (
        <>
          <CreateBookForm userId={user.id} plan={billing.plan} compact initialName={returning ? undefined : name} />
          {invitations && (
            <details className="mt-3 text-sm text-ink-muted">
              <summary className="min-h-11 cursor-pointer py-3 font-bold text-green-deep">Expecting an invitation?</summary>
              Check that you signed in with the email your family used, or open the invitation link they sent you.
              <a href="/onboarding" className="flex min-h-11 items-center font-bold text-green-deep underline">Check again</a>
            </details>
          )}
        </>
      )}
    </EntryShell>
  );
}
