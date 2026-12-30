import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, BookOpen, Clock, Crown, Mail, ScrollText } from "lucide-react";
import { accountSetup } from "@/lib/admin/onboarding";
import { createServiceClient } from "@/lib/supabase/service";
import { requireAdmin, isAdminEmail } from "@/lib/admin";
import { UserAccountControls } from "@/components/admin/UserAccountControls";
import { BillingRefundControls } from "@/components/admin/BillingRefundControls";
import { getRefundPreview, type RefundPreview } from "@/lib/billingRefund";
import { applePlusActive, billingAccessSources, tierForBillingRecord } from "@/lib/entitlements";
import { getAccountDeletionImpact } from "@/lib/actions/admin";

interface Props {
  params: Promise<{ id: string }>;
}

interface MembershipRow {
  role: string;
  created_at: string | null;
  book: { id: string; title: string; owner_id: string } | { id: string; title: string; owner_id: string }[] | null;
}

interface PendingInviteRow {
  role: string;
  expires_at: string;
  created_at: string | null;
  book: { title: string } | { title: string }[] | null;
}

function formatDate(value: string | null) {
  if (!value) return "Unknown";
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(value));
}

function one<T>(value: T | T[] | null): T | null {
  if (!value) return null;
  return Array.isArray(value) ? value[0] ?? null : value;
}

function SupportStat({
  label,
  value,
  icon,
}: {
  label: string;
  value: string | number;
  icon: React.ReactNode;
}) {
  return (
    <div className="rounded-md border border-line-soft bg-white-soft/70 p-4">
      <div className="flex items-center gap-3">
        <span className="flex size-10 items-center justify-center rounded-sm bg-green-pale text-green-deep">
          {icon}
        </span>
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-[0.08em] text-ink-soft">
            {label}
          </p>
          <p className="mt-1 text-lg font-black text-ink">{value}</p>
        </div>
      </div>
    </div>
  );
}

export default async function AdminUserDetailPage({ params }: Props) {
  const adminUser = await requireAdmin();
  const { id } = await params;
  const admin = createServiceClient();

  const [{ data: profile }, { data: authData }, { data: completion, error: completionError }, { count: recipeCount }, { data: membershipRows }, deletionImpact] =
    await Promise.all([
      admin.from("profiles").select("full_name, avatar_url, known_for, created_at").eq("id", id).single(),
      admin.auth.admin.getUserById(id),
      admin.from("onboarding_completions").select("method,completed_at").eq("user_id", id).maybeSingle(),
      admin.from("recipes").select("id", { count: "exact", head: true }).eq("created_by", id),
      admin
        .from("book_members")
        .select("role, created_at, book:recipe_books(id, title, owner_id)")
        .eq("user_id", id),
      getAccountDeletionImpact(admin, id),
    ]);

  if (!profile) notFound();

  const setup = accountSetup(profile.full_name,
    authData?.user ? Boolean(authData.user.email_confirmed_at) : undefined,
    completionError ? undefined : Boolean(completion));
  const email = authData?.user?.email ?? null;
  // A past timestamp is harmless to reinstate; treating any recorded ban as
  // reinstatable also avoids relying on a render-time clock in this RSC.
  const isSuspended = Boolean(authData?.user?.banned_until);
  const canManage = Boolean(email && !isAdminEmail(email) && adminUser.id !== id);

  const { data: inviteRows } = email
    ? await admin
        .from("book_invitations")
        .select("role, expires_at, created_at, book:recipe_books(title)")
        .eq("email", email.toLowerCase())
        .is("accepted_at", null)
        .gte("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false })
    : { data: [] };

  const { data: billingAccount, error: billingAccountError } = await admin.from("billing_accounts")
    .select("plan,stripe_customer_id,stripe_subscription_id,status,grandfathered_plus,refunded_subscription_id,cancel_at_period_end,current_period_end,apple_plus_status,apple_plus_expires_at,apple_plus_auto_renew")
    .eq("user_id", id).maybeSingle();
  const { data: appleSubscriptions, error: appleError } = await admin.from("apple_plus_subscriptions")
    .select("environment,original_transaction_id,status,expires_at,auto_renew,observed_at")
    .eq("user_id", id).order("observed_at", { ascending: false });
  const accessSources = billingAccessSources(billingAccount);
  const tier = tierForBillingRecord(billingAccount);
  const appleStatus: Record<number, string> = {
    1: "Active", 2: "Expired", 3: "Billing retry", 4: "Grace period", 5: "Revoked",
  };
  const { data: completedRefund } = billingAccount?.stripe_subscription_id
    ? await admin.from("billing_refunds").select("refund_id,created_at").eq("subscription_id", billingAccount.stripe_subscription_id).maybeSingle()
    : { data: null };
  let refundPreview: RefundPreview | null = null;
  let refundPreviewError: string | null = null;
  if (billingAccount?.stripe_customer_id && billingAccount.stripe_subscription_id && !billingAccount.grandfathered_plus) {
    try {
      refundPreview = await getRefundPreview(billingAccount.stripe_customer_id, billingAccount.stripe_subscription_id);
    } catch (error) {
      refundPreviewError = error instanceof Error ? error.message : "Could not review Stripe billing.";
    }
  }

  const memberships = (membershipRows ?? []) as MembershipRow[];
  const pendingInvites = (inviteRows ?? []) as PendingInviteRow[];

  return (
    <div className="app-paper-bg paper-texture min-h-screen px-5 py-8">
      <main className="mx-auto max-w-[1180px]">
        <Link
          href="/app/admin"
          className="mb-5 inline-flex items-center gap-1.5 text-sm font-bold text-green-deep hover:underline"
        >
          <ArrowLeft size={15} />
          Admin
        </Link>

        <div className="mb-7 border-b border-line-soft pb-6">
          <p className="text-xs font-extrabold uppercase tracking-[0.08em] text-accent-cinnamon">
            User
          </p>
          <h1 className="mt-1 text-3xl font-black leading-tight text-ink">
            {setup.name || setup.statusLabel}
          </h1>
          <p className="mt-2 flex items-center gap-2 text-sm text-ink-muted">
            <Mail size={15} className="text-accent-cinnamon" />
            {email ?? "No email on file"}
          </p>
          {setup.name && (
            <p className="mt-2 text-sm font-semibold text-green-deep">
              {setup.statusLabel}{completion?.completed_at ? ` · ${formatDate(completion.completed_at)}` : ""}
            </p>
          )}
          {profile.known_for ? (
            <p className="mt-1 text-sm text-ink-muted">Known for: {profile.known_for}</p>
          ) : null}
          <p className="mt-3 text-xs text-ink-soft">ID: {id}</p>
        </div>

        <section className="grid gap-4 md:grid-cols-3">
          <SupportStat label="Cookbooks" value={memberships.length} icon={<BookOpen size={20} />} />
          <SupportStat label="Recipes authored" value={recipeCount ?? 0} icon={<ScrollText size={20} />} />
          <SupportStat label="Account created" value={formatDate(profile.created_at)} icon={<Clock size={20} />} />
        </section>

        <section className="mt-6 grid gap-6 lg:grid-cols-2">
          <div className="recipe-card overflow-hidden">
            <div className="border-b border-line-soft px-5 py-4">
              <h2 className="text-base font-black text-ink">Cookbooks</h2>
            </div>
            <div className="divide-y divide-line-soft">
              {memberships.length === 0 ? (
                <p className="px-5 py-8 text-sm text-ink-muted">Not a member of any cookbook.</p>
              ) : (
                memberships.map((membership, index) => {
                  const book = one(membership.book);
                  if (!book) return null;
                  const isOwner = book.owner_id === id;
                  return (
                    <Link
                      key={`${book.id}-${index}`}
                      href={`/app/admin/books/${book.id}`}
                      className="flex items-center justify-between gap-3 px-5 py-4 transition-colors hover:bg-green-pale/70"
                    >
                      <p className="min-w-0 truncate text-sm font-black text-ink">{book.title}</p>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-green-pale px-2.5 py-1 text-xs font-extrabold capitalize text-green-deep">
                        {isOwner ? <Crown size={12} /> : null}
                        {membership.role}
                      </span>
                    </Link>
                  );
                })
              )}
            </div>
          </div>

          <div className="recipe-card overflow-hidden">
            <div className="border-b border-line-soft px-5 py-4">
              <h2 className="text-base font-black text-ink">Pending invitations</h2>
            </div>
            <div className="divide-y divide-line-soft">
              {pendingInvites.length === 0 ? (
                <p className="px-5 py-8 text-sm text-ink-muted">No pending invitations.</p>
              ) : (
                pendingInvites.map((invite, index) => {
                  const book = one(invite.book);
                  return (
                    <div key={index} className="px-5 py-4">
                      <p className="truncate text-sm font-black text-ink">
                        {book?.title ?? "A cookbook"}
                      </p>
                      <p className="mt-1 text-xs text-ink-muted">
                        {invite.role} · invited {formatDate(invite.created_at)} · expires{" "}
                        {formatDate(invite.expires_at)}
                      </p>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </section>

        <section className="recipe-card mt-6 p-5">
          <h2 className="text-base font-black text-ink">Plan &amp; billing</h2>
          <p className="mt-2 text-sm text-ink-muted">
            Effective access: {billingAccountError ? "Unavailable" : tier === "grandfathered" ? "Lifetime Plus" : tier === "plus" ? "Plus" : "Free"}
            {accessSources.length > 0 ? ` · ${accessSources.join(" · ")}` : ""}
          </p>
          <h3 className="mt-4 text-sm font-bold text-ink">Apple App Store</h3>
          {appleError ? <p className="mt-2 text-sm text-danger">Apple subscription details could not be loaded.</p> :
            (appleSubscriptions ?? []).length ? (
              <>
                <div className="mt-2 divide-y divide-line-soft">
                  {(appleSubscriptions ?? []).map((subscription) => (
                    <dl key={`${subscription.environment}:${subscription.original_transaction_id}`} className="grid gap-2 py-3 text-sm sm:grid-cols-2">
                      <div><dt className="font-bold">Status</dt><dd>{appleStatus[subscription.status] ?? "Unknown"} · {subscription.environment}</dd></div>
                      <div><dt className="font-bold">Paid through / expiry</dt><dd>{formatDate(subscription.expires_at)}</dd></div>
                      <div><dt className="font-bold">Renewal</dt><dd>{subscription.auto_renew ? "Scheduled to renew" : "Renewal off"}</dd></div>
                      <div><dt className="font-bold">Last verified</dt><dd>{formatDate(subscription.observed_at)}</dd></div>
                    </dl>
                  ))}
                </div>
                <p className="mt-3 text-sm text-ink-muted">Apple manages charges, renewal changes, and refunds for App Store purchases. Customers can manage subscriptions in their Apple Account and request eligible refunds from{" "}<a className="font-bold text-green-deep underline" href="https://reportaproblem.apple.com/">Apple’s Report a Problem</a>. To recover access, ask the customer to use Restore purchases in Home Cooked Settings.</p>
              </>
            ) : <p className="mt-2 text-sm text-ink-muted">No Apple App Store subscription is recorded.</p>}
        </section>

        {(billingAccount?.stripe_customer_id || billingAccount?.stripe_subscription_id) && (
          <BillingRefundControls userId={id} preview={refundPreview} status={billingAccount?.status ?? "free"} plan={billingAccount?.plan ?? "free"} error={refundPreviewError} completedRefund={Boolean(completedRefund)} retainsAppleAccess={applePlusActive(billingAccount)} />
        )}

        <section className="mt-6">
          <UserAccountControls
            userId={id}
            email={email ?? "this account"}
            isSuspended={isSuspended}
            canManage={canManage}
            deletionImpact={deletionImpact}
          />
        </section>
      </main>
    </div>
  );
}
