import Image from "next/image";
import Link from "next/link";
import { BookOpen, ChefHat, ShoppingCart, Sparkles, UsersRound } from "lucide-react";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { Card } from "@/components/ui";
import { PublicHeader } from "@/components/layout/PublicHeader";

function FeatureCopy({
  icon: Icon,
  tone,
  titleLead,
  titleAccent,
  body,
}: {
  icon: typeof BookOpen;
  tone: string;
  titleLead: string;
  titleAccent: string;
  body: string;
}) {
  return (
    <div className="max-w-[28rem]">
      <span className={`mb-4 grid size-12 place-items-center rounded-full ${tone}`}>
        <Icon aria-hidden="true" size={22} strokeWidth={1.75} />
      </span>
      <h3
        className="text-[clamp(1.9rem,3.8vw,2.5rem)] font-bold leading-[1.06] text-green-deep"
        style={{ fontFamily: "var(--font-playfair)" }}
      >
        {titleLead}{" "}
        <span className="font-semibold italic text-accent-terracotta">
          {titleAccent}
        </span>
      </h3>
      <p className="mt-3 text-[1.02rem] leading-relaxed text-ink-muted sm:text-[1.08rem]">
        {body}
      </p>
    </div>
  );
}

export default function LandingPage() {
  return (
    <div className="relative app-paper-bg paper-texture min-h-screen overflow-hidden text-ink">
      <div className="pointer-events-none absolute inset-x-0 top-0 z-0 h-[520px] sm:h-[640px] xl:h-[820px]">
        <div className="relative mx-auto h-full w-full max-w-[1900px]">
          <div
            className="absolute right-0 h-full w-full overflow-hidden xl:w-[58%] xl:min-w-[660px]"
            style={{
              maskImage: [
                'linear-gradient(to right, transparent 0%, black 22%)',
                'linear-gradient(to top, transparent 0%, black 18%)',
              ].join(', '),
              WebkitMaskImage: [
                'linear-gradient(to right, transparent 0%, black 22%)',
                'linear-gradient(to top, transparent 0%, black 18%)',
              ].join(', '),
              maskComposite: 'intersect',
              WebkitMaskComposite: 'source-in',
              maskSize: '100% 100%, 100% 100%',
              maskRepeat: 'no-repeat',
            }}
          >
            <Image
              src="/images/landing-cookbook-hero.png"
              alt="Open handwritten recipe book on a warm kitchen counter with apples, herbs, flour, spices, and coffee"
              fill
              priority
              sizes="(min-width: 1900px) 1102px, (min-width: 1024px) 58vw, 100vw"
              className="object-cover object-[74%_34%] sm:object-[70%_48%] sm:opacity-70 xl:opacity-100"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-[linear-gradient(to_bottom,rgba(247,243,233,0.08)_0%,rgba(247,243,233,0.38)_24%,rgba(247,243,233,0.82)_48%,var(--color-cream)_76%)] sm:bg-[linear-gradient(to_bottom,rgba(247,243,233,0)_0%,rgba(247,243,233,0.16)_58%,var(--color-cream)_100%)] xl:hidden"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-[linear-gradient(to_right,var(--color-cream)_0%,rgba(247,243,233,0.92)_20%,rgba(247,243,233,0.42)_58%,rgba(247,243,233,0.04)_100%)] sm:max-lg:bg-[radial-gradient(ellipse_95%_70%_at_25%_61%,var(--color-cream),color-mix(in_srgb,var(--color-cream)_86%,transparent)_54%,transparent)] lg:hidden"
            />
          </div>
        </div>
      </div>

      <PublicHeader />

      <main>
        <section className="relative pb-8 pt-8 sm:min-h-[520px] sm:pb-4 xl:min-h-[560px] xl:pb-6 xl:pt-8">
          <div className="relative z-10 mx-auto w-full max-w-[1360px] px-4 sm:px-8 lg:px-12">
            <div className="max-w-4xl">
              <h1
                className="text-[clamp(1.375rem,7vw,2.125rem)] font-bold leading-tight tracking-normal text-green-deep sm:text-[clamp(2.75rem,7.25vw,3.75rem)] sm:leading-[1.06]"
                style={{ fontFamily: "var(--font-playfair)" }}
              >
                <span className="whitespace-nowrap">Your recipes.</span>{" "}
                <span className="whitespace-nowrap">Your stories.</span>{" "}
                <span className="block whitespace-nowrap text-[clamp(2.5rem,11vw,3.375rem)] font-semibold italic text-accent-terracotta max-sm:mt-1 max-sm:leading-none sm:text-[clamp(3.25rem,8.5vw,4.625rem)] sm:max-lg:text-accent-terracotta-dark">
                  Your cookbook.
                </span>
              </h1>

              <p className="mt-5 max-w-xl text-pretty text-base leading-normal text-ink-muted sm:text-balance sm:text-lg sm:leading-relaxed sm:max-lg:text-ink">
                Create beautiful digital recipe books, organize family favorites into chapters, and share the meals and memories that matter.
              </p>

              <dl className="mt-5 grid max-w-xl gap-1.5 text-[0.8125rem] leading-[1.4] text-ink-muted sm:mt-8 sm:grid-cols-2 sm:gap-6 sm:border-t sm:border-line sm:pt-4 sm:text-sm sm:leading-normal">
                <div className="flex gap-2 sm:block">
                  <dt className="w-8 shrink-0 font-extrabold text-green-deep sm:w-9">Free</dt>
                  <dd className="sm:mt-1 sm:text-pretty sm:text-ink">
                    <span className="sm:hidden">You add recipes. Family can read and leave notes.</span>
                    <span className="hidden sm:inline">You add recipes. Invited family can read them and add notes or memories.</span>
                  </dd>
                </div>
                <div className="flex gap-2 sm:block sm:border-l sm:border-line sm:pl-6">
                  <dt className="w-8 shrink-0 font-extrabold text-green-deep sm:w-9">
                    <Link href="/pricing" aria-label="Plus pricing" className="underline underline-offset-4 sm:hidden">Plus</Link>
                    <span className="hidden sm:inline">Plus</span>
                  </dt>
                  <dd className="sm:mt-1 sm:text-pretty sm:text-ink">
                    <span className="sm:hidden">Contributors can add recipes with a free account.</span>
                    <span className="hidden sm:inline">Invite Contributors to add recipes. They can use a free account.</span>
                  </dd>
                  <dd className="mt-1.5 hidden sm:block">
                    <Link href="/pricing" aria-label="Plus pricing, $24.99/year" className="text-green-deep underline underline-offset-4 hover:text-green-forest-dark">
                      $24.99/year
                    </Link>
                  </dd>
                </div>
              </dl>

              <Link
                href="/sign-in"
                className="mt-6 inline-flex min-h-13 w-full items-center justify-center gap-3 rounded-full bg-green-forest-dark px-6 text-base font-extrabold text-ink-inverse shadow-[var(--shadow-card)] transition hover:bg-green-deep sm:mt-8 sm:w-auto"
              >
                <BookOpen aria-hidden="true" size={18} strokeWidth={2} />
                Start your free cookbook
              </Link>
            </div>
          </div>
        </section>

        <section className="relative z-10 mx-auto w-full max-w-[1360px] px-4 pb-16 pt-6 sm:px-8 sm:pb-20 sm:pt-10 lg:px-12 lg:pb-28 lg:pt-12">
          <div className="text-center">
            <h2
              className="text-[clamp(2.5rem,6.5vw,5rem)] font-semibold italic leading-[1.02] tracking-normal text-green-deep"
              style={{ fontFamily: "var(--font-playfair)" }}
            >
              More than recipes.
              <span className="mt-1 block text-accent-terracotta">
                It&rsquo;s your story.
              </span>
            </h2>
          </div>
        </section>

        <section aria-labelledby="family-heading" className="relative z-10 mx-auto w-full max-w-[1200px] px-4 pb-20 sm:px-8 sm:pb-28 lg:px-12">
          <Card className="grid items-center gap-8 sm:!p-10 lg:grid-cols-2 lg:gap-14">
            <div>
              <UsersRound aria-hidden="true" className="mb-4 text-green-deep" size={32} strokeWidth={1.75} />
              <h2 id="family-heading" className="text-3xl font-bold leading-tight text-green-deep sm:text-4xl" style={{ fontFamily: "var(--font-playfair)" }}>
                A family cookbook.<br />
                <span className="font-semibold italic text-accent-terracotta">Made together.</span>
              </h2>
              <p className="mt-4 text-base leading-relaxed text-ink-muted sm:text-lg">
                Save the recipes everyone asks for, invite your family, and keep the memories that make each dish yours.
              </p>
              <Link href="/guides/how-to-share-your-home-cooked-book" className="mt-4 inline-flex min-h-11 items-center font-bold text-green-deep underline underline-offset-4">
                See how sharing works
              </Link>
            </div>
            <ul className="space-y-6 text-base leading-relaxed text-ink-muted">
              <li><h3 className="font-bold text-green-deep">Invite them to the table</h3><p>On Free, share your cookbook with up to 3 other people. They only need a free account to join.</p></li>
              <li><h3 className="font-bold text-green-deep">Keep their memories, too</h3><p>Family members can read recipes, react, and add notes or memories to recipes.</p></li>
              <li><h3 className="font-bold text-green-deep">Collect recipes together with Plus</h3><p>When you own a cookbook on Plus, you can invite Contributors to add recipes and edit their own. They can use a free account.</p></li>
            </ul>
          </Card>
        </section>

        <section className="relative z-10 mx-auto w-full max-w-[1200px] px-4 pb-20 sm:px-8 sm:pb-28 lg:px-12 lg:pb-36">
          <div className="space-y-24 sm:space-y-32 lg:space-y-40">
            <div className="grid items-center gap-8 sm:gap-10 lg:grid-cols-[1.15fr_1fr] lg:gap-14">
              <div className="order-2 flex justify-center lg:order-1 lg:justify-start">
                <div className="relative w-full overflow-hidden">
                  <Image
                    src="/images/home-page/app-landing.png"
                    alt="Home Cooked cookbook home screen with recipes, meal plan, and quick actions"
                    width={1536}
                    height={1024}
                    sizes="(min-width: 1024px) 640px, 100vw"
                    className="h-auto w-full"
                  />
                </div>
              </div>
              <div className="order-1 flex justify-center lg:order-2 lg:justify-start">
                <FeatureCopy
                  icon={BookOpen}
                  tone="bg-green-soft/80 text-green-deep"
                  titleLead="Your cookbooks,"
                  titleAccent="all in one place."
                  body="Every recipe, idea, and meal plan lives in your own private cookbook, ready when you are."
                />
              </div>
            </div>

            <div className="grid items-center gap-8 sm:gap-10 lg:grid-cols-[1fr_1.15fr] lg:gap-14">
              <div className="order-1 flex justify-center lg:justify-end">
                <FeatureCopy
                  icon={Sparkles}
                  tone="bg-[#dde5d7]/80 text-green-forest-dark"
                  titleLead="Let AI help"
                  titleAccent="spark the idea."
                  body="Describe what you're in the mood for and Home Cooked drafts a recipe you can tweak, save, and put on the table tonight."
                />
              </div>
              <div className="order-2 flex justify-center lg:justify-end">
                <div className="relative w-full overflow-hidden">
                  <Image
                    src="/images/home-page/ai-ideas.png"
                    alt="The Home Cooked recipe ideas screen, turning a short description into a draft recipe"
                    width={1672}
                    height={941}
                    sizes="(min-width: 1024px) 640px, 100vw"
                    className="h-auto w-full"
                  />
                </div>
              </div>
            </div>

            <div className="grid items-center gap-8 sm:gap-10 lg:grid-cols-[1.15fr_1fr] lg:gap-14">
              <div className="order-2 flex justify-center lg:order-1 lg:justify-start">
                <div className="relative w-full overflow-hidden">
                  <Image
                    src="/images/home-page/recipe-page.png"
                    alt="A recipe page in Home Cooked showing photo, ingredients, and step-by-step method"
                    width={1536}
                    height={1024}
                    sizes="(min-width: 1024px) 640px, 100vw"
                    className="h-auto w-full"
                  />
                </div>
              </div>
              <div className="order-1 flex justify-center lg:order-2 lg:justify-start">
                <FeatureCopy
                  icon={ChefHat}
                  tone="bg-[#f3d7cc] text-accent-terracotta"
                  titleLead="Recipes that"
                  titleAccent="read like a story."
                  body="Beautiful, easy-to-follow pages with photos, ingredients, and step-by-step instructions anyone can cook from."
                />
              </div>
            </div>

            <div className="grid items-center gap-8 sm:gap-10 lg:grid-cols-[1fr_1.15fr] lg:gap-14">
              <div className="order-1 flex justify-center lg:justify-end">
                <FeatureCopy
                  icon={ShoppingCart}
                  tone="bg-[#f5df9e]/70 text-accent-cinnamon"
                  titleLead="Grocery lists,"
                  titleAccent="made smart."
                  body="Build your list straight from the week's meal plan, then find the closest stores to shop at."
                />
              </div>
              <div className="order-2 flex justify-center lg:justify-end">
                <div className="relative w-full overflow-hidden">
                  <Image
                    src="/images/home-page/grocery-listing.png"
                    alt="The grocery list in Home Cooked with categorized items and nearby store suggestions"
                    width={1536}
                    height={1024}
                    sizes="(min-width: 1024px) 640px, 100vw"
                    className="h-auto w-full"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        <section aria-labelledby="questions-heading" className="relative z-10 mx-auto w-full max-w-[960px] px-4 pb-20 sm:px-8 sm:pb-28 lg:px-12">
          <h2 id="questions-heading" className="text-center text-3xl font-bold text-green-deep sm:text-4xl" style={{ fontFamily: "var(--font-playfair)" }}>Before you start your book</h2>
          <div className="mt-8 divide-y divide-line-soft">
            <div className="py-6">
              <h3 className="text-lg font-bold text-green-deep">Are my recipes private?</h3>
              <p className="mt-2 leading-relaxed text-ink-muted">Your cookbook is private to you and the people you invite. You can also choose to share individual recipes with a link. <Link href="/privacy" className="text-green-deep underline underline-offset-4">Read our privacy policy.</Link></p>
            </div>
            <div className="py-6">
              <h3 className="text-lg font-bold text-green-deep">Can my family add recipes?</h3>
              <p className="mt-2 leading-relaxed text-ink-muted">On Free, you add the recipes to your cookbook. Invited Family members can read, react, and add notes or memories. With Plus, you can invite Contributors to add recipes and edit their own with a free account. <Link href="/guides/how-to-share-your-home-cooked-book" className="text-green-deep underline underline-offset-4">Learn about cookbook roles.</Link></p>
            </div>
            <div className="py-6">
              <h3 className="text-lg font-bold text-green-deep">Can I bring recipes from another app?</h3>
              <p className="mt-2 leading-relaxed text-ink-muted">Yes. Plus includes imports from websites, PDFs, Paprika, and more. You can also paste a recipe and let Home Cooked organize it for you. <Link href="/pricing" className="text-green-deep underline underline-offset-4">Compare Free and Plus.</Link></p>
            </div>
          </div>
        </section>

        <section className="relative z-10 mx-auto w-full max-w-[1140px] px-4 pb-24 text-center sm:px-8 sm:pb-28 lg:px-12 lg:pb-32">
          <h2
            className="text-[clamp(2rem,4.5vw,3rem)] font-bold leading-[1.05] text-green-deep"
            style={{ fontFamily: "var(--font-playfair)" }}
          >
            Start your{" "}
            <span className="font-semibold italic text-accent-terracotta">
              recipe book.
            </span>
          </h2>
          <p className="mx-auto mt-4 max-w-md text-[1.05rem] leading-relaxed text-ink-muted">
            It only takes a minute. Save the recipes that matter and the
            moments behind them.
          </p>
          <div className="mt-7 flex flex-col items-center justify-center gap-3">
            <Link
              href="/sign-in"
              className="inline-flex min-h-13 items-center justify-center gap-3 rounded-full bg-green-forest-dark px-6 text-base font-extrabold text-ink-inverse shadow-[var(--shadow-card)] transition hover:bg-green-deep"
            >
              <BookOpen aria-hidden="true" size={18} strokeWidth={2} />
              Start your free cookbook
            </Link>
            <p className="text-sm leading-relaxed text-ink-muted">
              Free to start. <Link href="/pricing" className="underline underline-offset-4 hover:text-green-deep">Plus is $24.99/year.</Link>
            </p>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
