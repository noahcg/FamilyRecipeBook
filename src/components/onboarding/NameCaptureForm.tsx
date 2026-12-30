"use client";

import { useRef, useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { Button, Select } from "@/components/ui";
import { profileNameSchema, type ProfileNameInput } from "@/lib/validators/profile";
import { setProfileName } from "@/lib/actions/profile";
import { acceptInvitation, type OnboardingInvitation } from "@/lib/actions/members";
import { acceptShareableInvitation } from "@/lib/actions/shareableInvitations";
import { addOfficialCollection } from "@/lib/actions/officialCollections";
import { DisplayNameInput } from "./DisplayNameInput";

type Destination =
  | { kind: "invite" | "link"; token: string }
  | { kind: "pending"; invitations: OnboardingInvitation[] }
  | { kind: "collection"; id: string }
  | { kind: "continue"; nextPath: string };

export function NameCaptureForm({ userId, initialName = "", returning = false, destination }: {
  userId: string;
  initialName?: string;
  returning?: boolean;
  destination?: Destination;
}) {
  const router = useRouter();
  const [navigating, startNavigation] = useTransition();
  const [serverError, setServerError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [selected, setSelected] = useState(0);
  const invitations = destination?.kind === "pending" ? destination.invitations : [];
  const invitation = invitations[selected];
  const saving = useRef(false);
  const lastSaved = useRef(initialName);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ProfileNameInput>({
    resolver: zodResolver(profileNameSchema),
    defaultValues: { full_name: initialName },
  });

  async function onSubmit(data: ProfileNameInput) {
    if (saving.current || navigating) return;
    saving.current = true;
    setServerError(null);
    setSaved(false);
    try {
      // If the second step fails the saved name is still available on retry.
      if (data.full_name !== lastSaved.current) {
        const result = await setProfileName(data.full_name, userId);
        if (!result.success) return setServerError(result.error);
        lastSaved.current = data.full_name;
      }
      if (!destination) {
        setSaved(true);
        router.refresh();
      } else if (destination.kind === "continue") {
        startNavigation(() => router.replace(destination.nextPath));
      } else if (destination.kind === "collection") {
        const result = await addOfficialCollection(destination.id, userId);
        if (!result.success) return setServerError(result.error);
        startNavigation(() => router.replace(`/app/collections/${destination.id}?added=1`));
      } else {
        const result = destination.kind === "link"
          ? await acceptShareableInvitation(destination.token, userId)
          : await acceptInvitation(destination.kind === "pending" ? invitation.token : destination.token, userId);
        if (!result.success) return setServerError(result.error);
        startNavigation(() => router.replace(`/app/books/${result.data.bookId}`));
      }
    } catch {
      setServerError("We couldn’t finish that step. Please try again.");
    } finally {
      saving.current = false;
    }
  }

  const label = !destination ? "Save name"
    : destination.kind === "continue" ? "Save and continue"
    : destination.kind === "collection" ? "Add to my bookshelf"
    : "Join cookbook";

  return (
    <form onSubmit={(event) => handleSubmit(onSubmit)(event)} className="space-y-4 text-left" noValidate>
      {invitation && (
        <div className="space-y-1">
          {invitations.length > 1 ? (
            <Select label="Choose a cookbook" value={selected} disabled={isSubmitting}
              onChange={(event) => { setSelected(Number(event.target.value)); setServerError(null); }}>
              {invitations.map((invite, i) => <option key={invite.book_id} value={i}>{invite.cookbook_title}</option>)}
            </Select>
          ) : <p className="break-words font-bold text-green-deep">{invitation.cookbook_title}</p>}
          <p className="text-sm text-ink-muted">
            {invitation.invited_by_name && `Invited by ${invitation.invited_by_name} · `}
            {invitation.role === "family" ? "Family member" : "Contributor"}
          </p>
        </div>
      )}
      {!returning && <DisplayNameInput registration={register("full_name", { onChange: () => setSaved(false) })} error={errors.full_name?.message} />}
      {serverError && <p className="text-sm font-medium text-danger" role="alert">{serverError}</p>}
      {saved && <p className="text-sm font-bold text-green-deep" role="status">Name saved.</p>}
      <Button type="submit" fullWidth={Boolean(destination)} loading={isSubmitting || navigating}>
        {navigating ? "Opening…" : isSubmitting ? "Saving…" : label}
      </Button>
    </form>
  );
}
