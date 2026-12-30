import { redirect } from "next/navigation";
import { EntryShell } from "@/components/layout/EntryShell";
import { NameCaptureForm } from "@/components/onboarding/NameCaptureForm";
import { SetupAccount } from "@/components/onboarding/SetupAccount";
import { getEffectiveEntitlements } from "@/lib/entitlements";
import { requireUser } from "@/lib/auth";
import { needsProfileName } from "@/lib/profileCompletion";
import { getSafeRedirectPath } from "@/lib/safeRedirect";

export default async function CompleteProfilePage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const user = await requireUser();
  const { next } = await searchParams;
  const candidate = getSafeRedirectPath(typeof next === "string" ? next : null, "/app");
  const nextPath = candidate.split("?")[0].replace(/\/+$/, "") === "/complete-profile" ? "/app" : candidate;
  if (!await needsProfileName(user.id)) redirect(nextPath);

  const billing = await getEffectiveEntitlements(user.id).catch(() => null);
  return (
    <EntryShell
      eyebrow="Welcome to Home Cooked"
      title="What should we call you?"
      description="You can change your name later in Settings."
      maxWidth="md"
    >
      <NameCaptureForm userId={user.id} destination={{ kind: "continue", nextPath }} />
      <SetupAccount email={user.email} nextPath={nextPath} billing={billing} />
    </EntryShell>
  );
}
