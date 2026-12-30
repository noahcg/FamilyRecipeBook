"use server";

import { revalidatePath } from "next/cache";
import { onboardingAccessError } from "@/lib/onboardingAccess";
import { scheduleOnboardingPushes } from "@/lib/push/onboarding";
import { randomBytes } from "crypto";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { getUser, requireUser } from "@/lib/auth";
import { notifyAdminOfError } from "@/lib/admin-error";
import { createMemberInviteEmail } from "@/lib/email/memberInviteTemplate";
import { getAppBaseUrl, getDefaultLogoUrl, sendEmail } from "@/lib/email/sendEmail";
import { canManageMembers } from "@/lib/permissions";
import {
  inviteMemberSchema,
  updateMemberRoleSchema,
  type InviteMemberInput,
  type UpdateMemberRoleInput,
} from "@/lib/validators/member";
import type { ActionResult, BookInvitation, MemberWithProfile } from "@/lib/types";
import { getBookSharingAllowance, getInvitationOwnerHasPlus } from "@/lib/entitlements";

export type PendingBookInvitation = Pick<
  BookInvitation,
  "id" | "email" | "role" | "expires_at" | "created_at" | "invited_by"
>;

export interface InvitationLookup {
  book_id: string;
  email: string;
  role: BookInvitation["role"];
  expires_at: string;
  accepted_at: string | null;
  cookbook_title: string;
  ownerHasPlus: boolean | null;
}

export async function lookupInvitation(
  token: string
): Promise<InvitationLookup | null> {
  if (!token) return null;
  const admin = createServiceClient();
  const { data } = await admin
    .from("book_invitations")
    .select(
      "book_id, email, role, expires_at, accepted_at, recipe_books(title, owner_id)"
    )
    .eq("token", token)
    .single();
  if (!data) return null;
  const cookbook = (data.recipe_books ?? null) as { title?: string; owner_id?: string } | null;
  return {
    book_id: data.book_id,
    email: data.email,
    role: data.role,
    expires_at: data.expires_at,
    accepted_at: data.accepted_at,
    cookbook_title: cookbook?.title ?? "this cookbook",
    ownerHasPlus: data.role === "contributor" && cookbook?.owner_id && !data.accepted_at && new Date(data.expires_at) > new Date()
      ? await getInvitationOwnerHasPlus(cookbook.owner_id)
      : null,
  };
}

async function getBookRole(supabase: Awaited<ReturnType<typeof createClient>>, bookId: string, userId: string) {
  const { data } = await supabase
    .from("book_members")
    .select("role")
    .eq("book_id", bookId)
    .eq("user_id", userId)
    .single();
  return data?.role ?? null;
}

function getInviteDisplayName(fullName?: string | null) {
  const trimmed = fullName?.trim();
  if (!trimmed) return null;
  if (trimmed.includes("@")) return null;
  return trimmed.split(/\s+/)[0] ?? null;
}

export async function inviteMember(
  bookId: string,
  input: InviteMemberInput
): Promise<ActionResult<BookInvitation>> {
  const user = await requireUser();
  const parsed = inviteMemberSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }

  const supabase = await createClient();
  const { data: canInvite } = await supabase.rpc("can_invite_to_book", { target_book_id: bookId, target_user_id: user.id });
  if (!canInvite) {
    return { success: false, error: "You do not have permission to invite people to this cookbook." };
  }

  try {
    const allowance = await getBookSharingAllowance(bookId);
    if (!allowance.canShare) {
      return { success: false, error: "Free sharing is available on your oldest cookbook. Existing members keep access to your other cookbooks. Upgrade to Plus to invite more people to those books." };
    }
    if (allowance.isFree && parsed.data.role !== "family") {
      return { success: false, error: "Free cookbooks can invite Family members only. The cookbook owner can upgrade to Plus to invite Contributors." };
    }
  } catch {
    return { success: false, error: "Could not load cookbook sharing limits. Please try again." };
  }

  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  const [bookRes, profileRes] = await Promise.all([
    supabase.from("recipe_books").select("title,sharing_enabled").eq("id", bookId).single(),
    supabase.from("profiles").select("full_name").eq("id", user.id).single(),
  ]);

  if (bookRes.error || !bookRes.data) {
    return { success: false, error: bookRes.error?.message ?? "Could not find cookbook." };
  }

  if (!bookRes.data.sharing_enabled) {
    return {
      success: false,
      error: "Turn on sharing for this cookbook before inviting members.",
    };
  }

  const cookbookTitle = bookRes.data?.title ?? "a cookbook";
  const inviterName = getInviteDisplayName(profileRes.data?.full_name);

  const { data: invitation, error } = await supabase
    .from("book_invitations")
    .insert({
      book_id: bookId,
      email: parsed.data.email.toLowerCase(),
      role: parsed.data.role,
      token,
      invited_by: user.id,
      expires_at: expiresAt,
    })
    .select()
    .single();

  if (error || !invitation) {
    notifyAdminOfError("inviteMember:createInvitation", error ?? "Missing created invitation", {
      bookId,
      inviterId: user.id,
    });
    return { success: false, error: error?.message ?? "Could not create invitation" };
  }

  try {
    const inviteUrl = `${getAppBaseUrl()}/invite/${token}`;
    const email = createMemberInviteEmail({
      inviteUrl,
      cookbookTitle,
      inviterName,
      invitedEmail: parsed.data.email,
      role: parsed.data.role,
      expiresAt,
      logoUrl: getDefaultLogoUrl(),
    });

    await sendEmail({
      to: parsed.data.email,
      subject: email.subject,
      html: email.html,
      text: email.text,
    });
  } catch (emailError) {
    notifyAdminOfError("inviteMember:sendEmail", emailError, {
      bookId,
      inviterId: user.id,
    });
    return {
      success: false,
      error: emailError instanceof Error
        ? `Invitation was created, but the email could not be sent: ${emailError.message}`
        : "Invitation was created, but the email could not be sent.",
    };
  }

  revalidatePath(`/app/books/${bookId}/members`);
  return { success: true, data: invitation };
}

export async function acceptInvitation(token: string, expectedUserId?: string): Promise<ActionResult<{ bookId: string }>> {
  const user = await requireUser();
  const accessError = await onboardingAccessError(user, expectedUserId);
  if (accessError) return { success: false, error: accessError };

  // Recipient identity, owner limits, sharing status, and both writes are
  // checked atomically by the database using the authenticated user's session.
  const supabase = await createClient();
  const { data: bookId, error } = await supabase.rpc("accept_book_invitation", { invitation_token: token });
  if (error || !bookId) return { success: false, error: error?.message ?? "Could not accept this invitation. Please try again." };

  scheduleOnboardingPushes();
  revalidatePath(`/app/books/${bookId}`);
  revalidatePath(`/app/books/${bookId}/members`);
  revalidatePath("/app");
  return { success: true, data: { bookId: bookId as string } };
}

export interface OnboardingInvitation {
  token: string;
  book_id: string;
  cookbook_title: string;
  role: BookInvitation["role"];
  invited_by_name: string | null;
}

// Pending invitations addressed to the signed-in user's email, surfaced at
// onboarding so a new user can join instead of being forced to create a book.
// RLS only lets keepers read book_invitations, so this uses the service client.
export async function getPendingInvitationsForCurrentUser(): Promise<
  OnboardingInvitation[] | null
> {
  const user = await getUser();
  if (!user?.email) return [];

  const admin = createServiceClient();
  const { data, error } = await admin
    .from("book_invitations")
    .select(
      "token, book_id, role, created_at, recipe_books(title), inviter:profiles!book_invitations_invited_by_fkey(full_name)"
    )
    .eq("email", user.email.toLowerCase())
    .is("accepted_at", null)
    .gte("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false });

  if (error || !data) return null;

  const seen = new Set<string>();
  const invitations: OnboardingInvitation[] = [];
  for (const row of data) {
    if (seen.has(row.book_id)) continue;
    seen.add(row.book_id);
    const cookbook = (row.recipe_books ?? null) as { title?: string } | null;
    const inviter = (row.inviter ?? null) as { full_name?: string | null } | null;
    invitations.push({
      token: row.token,
      book_id: row.book_id,
      cookbook_title: cookbook?.title ?? "this cookbook",
      role: row.role,
      invited_by_name: getInviteDisplayName(inviter?.full_name),
    });
  }
  return invitations;
}

export async function getBookMembers(bookId: string): Promise<MemberWithProfile[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("book_members")
    .select("*, profile:profiles(*)")
    .eq("book_id", bookId)
    .order("created_at", { ascending: true });

  return (data as MemberWithProfile[]) ?? [];
}

export async function getPendingBookInvitations(bookId: string): Promise<PendingBookInvitation[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("book_invitations")
    .select("id,email,role,expires_at,created_at,invited_by")
    .eq("book_id", bookId)
    .is("accepted_at", null)
    .gte("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false });

  return (data as PendingBookInvitation[]) ?? [];
}

export async function cancelInvitation(bookId: string, invitationId: string): Promise<ActionResult> {
  const user = await requireUser();
  const supabase = await createClient();
  const role = await getBookRole(supabase, bookId, user.id);

  if (!canManageMembers(role)) {
    return { success: false, error: "Only the keeper can cancel invitations." };
  }

  const { error } = await supabase
    .from("book_invitations")
    .delete()
    .eq("id", invitationId)
    .eq("book_id", bookId)
    .is("accepted_at", null);

  if (error) return { success: false, error: error.message };

  revalidatePath(`/app/books/${bookId}/members`);
  revalidatePath(`/app/books/${bookId}/settings`);
  return { success: true, data: undefined };
}

export async function removeMember(bookId: string, userId: string): Promise<ActionResult> {
  const user = await requireUser();
  const supabase = await createClient();
  const role = await getBookRole(supabase, bookId, user.id);

  if (!canManageMembers(role)) {
    return { success: false, error: "Only the keeper can remove members." };
  }
  if (userId === user.id) {
    return { success: false, error: "You can't remove yourself." };
  }

  const { error } = await supabase
    .from("book_members")
    .delete()
    .eq("book_id", bookId)
    .eq("user_id", userId);

  if (error) return { success: false, error: error.message };

  revalidatePath(`/app/books/${bookId}/members`);
  revalidatePath(`/app/books/${bookId}/settings`);
  return { success: true, data: undefined };
}

export async function updateMemberRole(
  bookId: string,
  userId: string,
  nextRole: UpdateMemberRoleInput
): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = updateMemberRoleSchema.safeParse(nextRole);
  if (!parsed.success) return { success: false, error: "Choose Family or Contributor access." };

  const supabase = await createClient();
  if (!canManageMembers(await getBookRole(supabase, bookId, user.id))) {
    return { success: false, error: "Only the keeper can change member roles." };
  }
  if (userId === user.id) {
    return { success: false, error: "The keeper's role cannot be changed." };
  }

  const { data: member, error: memberError } = await supabase
    .from("book_members")
    .select("role")
    .eq("book_id", bookId)
    .eq("user_id", userId)
    .single();
  if (memberError || !member || member.role === "keeper") {
    return { success: false, error: "This member cannot be changed. Refresh the page and try again." };
  }
  if (member.role === parsed.data) return { success: true, data: undefined };

  if (parsed.data === "contributor") {
    try {
      const allowance = await getBookSharingAllowance(bookId);
      if (allowance.isFree) {
        return { success: false, error: "Contributors require Plus. Ask the cookbook owner to upgrade before changing this member's role." };
      }
    } catch {
      return { success: false, error: "Could not check cookbook sharing limits. Please try again." };
    }
  }

  const { data: updated, error } = await supabase
    .from("book_members")
    .update({ role: parsed.data })
    .eq("book_id", bookId)
    .eq("user_id", userId)
    .eq("role", member.role)
    .select("user_id")
    .maybeSingle();
  if (error) return { success: false, error: error.message };
  if (!updated) return { success: false, error: "This member changed while you were editing. Refresh the page and try again." };

  revalidatePath(`/app/books/${bookId}/members`);
  revalidatePath(`/app/books/${bookId}/members/${userId}`);
  revalidatePath(`/app/books/${bookId}/settings`);
  return { success: true, data: undefined };
}
