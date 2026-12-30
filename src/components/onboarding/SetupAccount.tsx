import { BillingCard } from "@/components/billing/BillingCard";
import { Button } from "@/components/ui";
import { signOut } from "@/lib/actions/auth";
import type { BillingStatus } from "@/lib/entitlements";

export function SetupAccount({ email, nextPath, billing }: {
  email?: string;
  nextPath: string;
  billing?: BillingStatus | null;
}) {
  return (
    <div className="mt-4 text-center">
      {email && <p className="break-all text-sm text-ink-muted">Signed in as <strong>{email}</strong></p>}
      <form action={signOut}>
        <input type="hidden" name="redirect_to" value={`/sign-in?next=${encodeURIComponent(nextPath)}`} />
        <Button type="submit" variant="ghost" size="sm" className="min-h-11">Use a different account</Button>
      </form>
      {(billing?.provider || billing?.apple_subscription_managed) && (
        <details className="mt-3 text-left">
          <summary className="min-h-11 cursor-pointer text-sm font-bold text-green-deep">Manage subscription</summary>
          <BillingCard billing={billing} />
        </details>
      )}
    </div>
  );
}
