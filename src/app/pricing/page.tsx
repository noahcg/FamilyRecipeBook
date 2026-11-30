import Link from "next/link";
import { Check } from "lucide-react";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { PublicMasthead } from "@/components/layout/PublicMasthead";
import { BillingButton } from "@/components/billing/BillingButton";

const freeFeatures = [
  "Create one cookbook of your own",
  "Save up to 50 recipes",
  "Invite up to 3 Family members to read recipes, react, and add notes or memories",
  "Share individual recipes with family and friends",
  "Keep your favorite recipes close",
  "Get AI-inspired recipe ideas",
];

const plusFeatures = [
  "Create unlimited cookbooks and save unlimited recipes",
  "Invite unlimited people, including Contributors who can add recipes with a free account",
  "Import recipes from websites, PDFs, Paprika, and more",
  "Paste a recipe and let Home Cooked organize it for you",
  "Plan meals and build your grocery list",
  "Get more AI-inspired recipe ideas",
  "Share recipes as polished PDFs",
];

function FeatureRow({ children, premium = false }: { children: React.ReactNode; premium?: boolean }) {
  return (
    <li className="flex items-start gap-3 text-[0.92rem] leading-relaxed text-ink-muted sm:text-[0.98rem]">
      <Check
        aria-hidden="true"
        className={premium ? "mt-1 shrink-0 text-accent-terracotta" : "mt-1 shrink-0 text-green-deep"}
        size={16}
        strokeWidth={3}
      />
      <span>{children}</span>
    </li>
  );
}

export const metadata = {
  title: "Pricing",
  description:
    "Start your recipe collection for free, or unlock every Home Cooked feature for $24.99 a year.",
};

export default async function PricingPage({ searchParams }: { searchParams: Promise<{ upgrade?: string }> }) {
  const params = await searchParams;
  const resumeCheckout = params.upgrade === "1";
  return (
    <div className="min-h-screen bg-cream text-ink">
      <PublicMasthead
        eyebrow="PRICING"
        title="A better way to keep your recipes."
        description="Start for free, or unlock the full Home Cooked experience for every kitchen, at every stage."
        background="/pricing-bkg.png"
      />

      <main>
        <section className="mx-auto grid max-w-[960px] gap-5 px-4 pb-10 sm:px-8 sm:pb-12 lg:grid-cols-2 lg:gap-6 lg:px-0">
          <article className="flex min-h-[490px] flex-col rounded-[1.1rem] border border-white/75 bg-white/90 p-7 shadow-[0_12px_34px_rgba(79,61,38,0.12)] backdrop-blur-sm sm:p-8">
            <p className="text-sm font-extrabold uppercase tracking-[0.14em] text-green-sage">Free</p>
            <h2 className="mt-2 text-[2rem] font-bold leading-none text-green-deep" style={{ fontFamily: "var(--font-playfair)" }}>
              Get Started
            </h2>
            <p className="mt-3 text-[0.98rem] text-ink-muted">Save recipes in your own cookbook and invite family to read them and add notes or memories.</p>
            <div className="mt-5 flex items-baseline gap-2 border-b border-line-soft pb-5">
              <span className="text-[3.1rem] font-bold leading-none text-green-deep" style={{ fontFamily: "var(--font-playfair)" }}>$0</span>
              <span className="text-sm text-ink-muted">forever</span>
            </div>
            <ul className="mt-5 space-y-2.5 pb-5">
              {freeFeatures.map((feature) => <FeatureRow key={feature}>{feature}</FeatureRow>)}
            </ul>
            <Link href="/sign-in" className="mt-auto inline-flex min-h-12 w-full items-center justify-center rounded-full border-2 border-green-deep px-5 text-sm font-extrabold text-green-deep transition hover:bg-green-pale">
              Create Free Account
            </Link>
          </article>

          <article className="flex min-h-[490px] flex-col rounded-[1.1rem] border border-white/80 bg-[#fffaf0]/95 p-7 shadow-[0_12px_34px_rgba(79,61,38,0.14)] backdrop-blur-sm sm:p-8">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-extrabold uppercase tracking-[0.14em] text-accent-terracotta">Plus</p>
                <h2 className="mt-2 text-[2rem] font-bold leading-none text-green-deep" style={{ fontFamily: "var(--font-playfair)" }}>
                  All the Good Stuff
                </h2>
              </div>
            </div>
            <p className="mt-3 text-[0.98rem] text-ink-muted">Invite Contributors to add recipes to the cookbooks you own, and get more ways to save and plan.</p>
            <div className="mt-5 flex items-baseline gap-2 border-b border-line-soft pb-5">
              <span className="text-[3.1rem] font-bold leading-none text-green-deep" style={{ fontFamily: "var(--font-playfair)" }}>$24.99</span>
              <span className="text-sm text-ink-muted">/ year</span>
            </div>
            <ul className="mt-5 space-y-2.5 pb-5">
              {plusFeatures.map((feature) => <FeatureRow key={feature} premium>{feature}</FeatureRow>)}
            </ul>
            <div className="mt-auto"><BillingButton intent="plus" autoStart={resumeCheckout} className="w-full !rounded-full">Get Plus for $24.99 / Year</BillingButton><p className="mt-2 text-center text-xs text-ink-soft">Create your account, then confirm payment through Stripe Checkout.</p></div>
          </article>
        </section>
        <section aria-label="How cookbook sharing works" className="mx-auto max-w-[960px] px-4 pb-10 text-sm leading-relaxed text-ink-muted sm:px-8 sm:pb-12 lg:px-0">
          <h2 className="font-bold text-green-deep">A place at the table, even on Free</h2>
          <p className="mt-2">On Free, you add the recipes to your cookbook. Invite up to 3 other people as Family members so they can read recipes, react, and add notes or memories.</p>
          <p className="mt-2">The cookbook owner’s plan sets the sharing limits. Guests only need a free account, and joining someone else’s cookbook does not use their allowance to create one of their own. Members and pending email invitations count toward the limit; group links do not reserve spots. Canceling an email invitation, letting it expire, or removing a member frees a spot.</p>
          <p className="mt-2">When the cookbook owner has Plus, they can invite as many people as they like. Choose Contributor for people who will add recipes and edit their own, or Family for people who will read and add notes or memories. Contributors can use a free account.</p>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
