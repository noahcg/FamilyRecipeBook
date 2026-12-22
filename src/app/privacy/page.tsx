import type { Metadata } from "next";
import { BrandName, LegalPage, LegalSection } from "@/components/layout/LegalPage";
import { privacyEmail, privacyMailto } from "@/lib/support";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "How Home Cooked collects, uses, and protects your data.",
};

const privacySections = [
  {
    title: "Information We Collect",
    body: (
      <>
        <p>
          We collect account details such as your name, email address, sign-in
          activity, and profile preferences. We also collect the recipes,
          cookbook names, photos, notes, family stories, ratings, favorites, meal
          plans, grocery items, invitations, and settings that you add to{" "}
          <BrandName />.
        </p>
        <p>
          Some features collect information only when you use them. Recipe idea
          prompts, recipe photos for import, optional AI provider settings, image
          search terms, and nearby grocery-store searches are processed so those
          features can work. When you add recipes to a grocery list, we may send
          ingredient names and units from recipes and your grocery list to
          Cloudflare Workers AI to match similar items and estimate how much to buy. Location is used only when you ask to find nearby
          stores or type a location for that search.
        </p>
        <p>
          If you subscribe to Plus through the website, Stripe processes your
          payment. We receive limited billing information such as a Stripe
          customer or subscription identifier, subscription status, price,
          billing-period dates, payment outcome, and cancellation settings.
          For subscriptions purchased through the iOS App Store, Apple processes
          your payment. We receive and store Apple transaction identifiers,
          subscription status, renewal settings, and expiration dates, linked
          to your Home Cooked account so we can verify purchases, restore access,
          and keep your subscription synchronized. Home Cooked does not receive
          or store your full card number or card security code.
        </p>
      </>
    ),
  },
  {
    title: "How Information Is Used",
    body: (
      <p>
        We use your information to operate the app, keep you signed in, sync your
        cookbooks, send invitation and account emails, power recipe imports and
        AI idea features, build grocery and meal-planning views, improve
        reliability, prevent abuse, and comply with legal obligations. We do not
        sell your personal information.
      </p>
    ),
  },
  {
    title: "How Information Is Shared",
    body: (
      <>
        <p>
          Your cookbook content is shared with the people who have access to that
          cookbook. Outside your invited members, we share information with
          service providers that help run the app, such as authentication,
          database, storage, email, hosting, AI, image search, location-search,
          and payment providers. Stripe receives the information needed to
          process subscriptions, payments, invoices, and account billing
          management. Apple processes App Store purchases and provides the
          transaction and subscription information needed to verify access.
          See Stripe&apos;s privacy policy and{" "}
          <a href="https://www.apple.com/privacy/">Apple’s Privacy Policy</a>{" "}
          for their independent processing practices.
        </p>
        <p>
          Content contributed to a shared cookbook is part of that cookbook. If
          a contributor&apos;s account is deleted, recipes and stories that remain
          in a cookbook may stay available to its members with the account link
          removed and a historical display name retained. This avoids removing
          shared family content simply because one person leaves the service.
        </p>
        <p>
          We may also disclose information if required by law, to protect the
          service, or to respond to security, fraud, or safety issues.
        </p>
      </>
    ),
  },
  {
    title: "Cookies, Analytics, and Local Storage",
    body: (
      <>
        <p>
          <BrandName /> uses strictly necessary authentication cookies managed
          by Supabase to keep you signed in, refresh your session, complete
          email-code and Google sign-in flows, and protect authenticated
          requests. These cookies are used to provide a feature you request and
          are not used for advertising or cross-site tracking.
        </p>
        <p>
          We also use browser <code>localStorage</code>,{" "}
          <code>sessionStorage</code>, and limited offline browser storage to
          remember app state, support offline recipes and grocery features, and
          preserve sign-in-flow state such as an email-code resend cooldown.
          These browser-storage items support core product functionality. We
          also use local storage to remember your analytics preference, as
          described below.
        </p>
        <p>
          With your permission, we use Google Analytics 4 and Vercel Web
          Analytics to understand visits to public pages. Google and Vercel
          receive analytics data and may process it in other countries. You can accept or reject analytics and change your
          choice using Cookie settings. We store your choice in first-party
          browser storage for 180 days. If you accept, Google Analytics may set
          first-party cookies named <code>_ga</code> and <code>_ga_*</code>.
          Their duration depends on our settings and your browser. When you
          withdraw permission, we attempt to remove the Google Analytics
          cookies that this site can access.
        </p>
        <p>
          With your permission, Vercel Web Analytics measures visits to public pages. We
          exclude private cookbook pages and remove query strings before
          sending page views. Guide action clicks record the guide, action placement,
          and destination without campaign values or personal details. Vercel
          Web Analytics does not use analytics cookies. Separately from these
          optional analytics services, we keep an internal record when a new account
          completes its first sign-in so we can measure signup conversion. We
          do not send your email, recipe content, invitation token, or account
          ID to Vercel Analytics. Hosting providers may also create standard
          server logs for security and reliability. We do not use advertising
          cookies or session-replay tools.
        </p>
      </>
    ),
  },
  {
    title: "Uploaded Content",
    body: (
      <p>
        Recipe photos, cookbook covers, imported files, scans, and other uploaded
        content are stored so the app can display and process them. Files follow
        the recipe or cookbook they support rather than the account that uploaded
        them: an image used by a recipe that survives an account deletion may
        remain available to that recipe. Avoid uploading images or documents that
        include private details you do not want visible to cookbook members. Some
        stored files may be accessible to anyone who has the direct file link.
      </p>
    ),
  },
  {
    title: "Account Deletion and Shared Content",
    body: (
      <>
        <p>
          Account deletion removes the account and personal records, but does
          not automatically remove shared family content. A shared cookbook with
          other members must be transferred to another member before its owner
          can be deleted. Private cookbooks with no remaining members may be
          deleted with the account.
        </p>
        <p>
          For an administrator-initiated deletion, we create an operational
          deletion record and, before deletion begins, send the account email a
          compact archive of cookbook content that will be removed. If the archive
          cannot be created or delivered, the administrator deletion does not
          proceed. The archive contains structured recipe data and metadata, not
          binary photo, scan, or PDF files.
        </p>
      </>
    ),
  },
  {
    title: "Data Retention",
    body: (
      <p>
        We keep account and cookbook information while your account is active or
        as needed to provide the service. You can delete recipes, cookbooks, and
        some settings in the app. After an account is deleted, shared content that
        survives may retain a former contributor&apos;s display name but not their
        active account reference. Deletion-operation and administrator audit
        records may remain for security, troubleshooting, and operational
        accountability. Some records may also remain for a limited time in
        backups, logs, or where retention is needed for legal or operational
        reasons.
        Moderation reports use minimal case references and operational notes; they
        do not copy recipe text or original media into the moderation record.
        If you cancel Plus, we retain billing records and saved content as needed
        to provide the Free plan, process support requests, prevent fraud,
        reconcile payments, and meet legal or accounting obligations.
      </p>
    ),
  },
  {
    title: "Security",
    body: (
      <p>
        We use reasonable technical and organizational measures to protect your
        information, including authentication, access controls, and provider
        security features. No online service can promise perfect security, so use
        care with invitations, shared devices, and the email account you use to
        sign in.
      </p>
    ),
  },
  {
    title: "Children's Privacy",
    body: (
      <p>
        <BrandName /> is intended for adults and household organizers, not for
        children creating accounts on their own. If you believe a child provided
        personal information without appropriate permission, contact us through
        the support channel in the app so we can review and delete it if needed.
      </p>
    ),
  },
  {
    title: "Changes and Contact",
    body: (
      <p>
        We may update this Privacy Policy as the app, providers, or legal
        requirements change. We will update the date above when we do. Questions
        or privacy requests can be sent to{" "}
        <a href={privacyMailto}>{privacyEmail}</a>.
      </p>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <LegalPage eyebrow="Privacy" title="Privacy Policy" lastUpdated="December 21, 2026">
      <p>
        This Privacy Policy explains what <BrandName /> collects, how that
        information is used, and when it is shared. The app is designed for
        private household recipe books, so recipes, photos, family notes, and
        invitations are treated as personal content.
      </p>

      {privacySections.map((section) => (
        <LegalSection key={section.title} title={section.title} body={section.body} />
      ))}
    </LegalPage>
  );
}
