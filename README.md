# Home Cooked

A private, collaborative recipe book where people can — preserve recipes, share memories, and invite others to contribute.

## Stack

- **Next.js 16** (App Router, server actions)
- **Supabase** (Postgres + Auth + Storage + Row Level Security)
- **Tailwind CSS v4**
- **React Hook Form** + **Zod**

## Local setup

### 1. Install dependencies

```bash
npm install
```

### 2. Create a Supabase project

Go to [supabase.com](https://supabase.com) and create a new project.

### 3. Configure environment variables

Copy the example file and fill in your values:

```bash
cp .env.local.example .env.local
```

| Variable | Where to find it |
|---|---|
| `NEXT_PUBLIC_SITE_URL` | Origin of *this* environment — `http://localhost:3000` locally, the real domain in Vercel. Every auth email link is built from it, so a production value in `.env.local` sends your local sign-ins to the live site |
| `NEXT_PUBLIC_SUPABASE_URL` | Project Settings → API → Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Project Settings → API → anon/public key |
| `SUPABASE_SERVICE_ROLE_KEY` | Project Settings → API → service_role key |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare Dashboard → Workers AI → Use REST API |
| `CLOUDFLARE_WORKERS_AI_API_TOKEN` | Cloudflare Dashboard → Workers AI → Create Workers AI API Token |
| `CLOUDFLARE_WORKERS_AI_MODEL` | Optional global rollback pin. Leave unset to use the task-specific server registry |
| `CLOUDFLARE_RECIPE_GENERATION_MODEL` | Optional allowlisted recipe-generation override |
| `CLOUDFLARE_RECIPE_DESCRIPTION_MODEL` | Optional allowlisted blank-description override |
| `CLOUDFLARE_RECIPE_IMAGE_SEARCH_MODEL` | Optional allowlisted image-query override |
| `CLOUDFLARE_RECIPE_IMAGE_RANKING_MODEL` | Optional allowlisted image-ranking override |
| `CLOUDFLARE_WORKERS_AI_FALLBACK_MODEL` | Legacy global fallback override. Prefer task-specific fallbacks because task primaries differ |
| `ENABLE_AI_IMAGE_PICKER` | Optional. Set `true` to enable AI-assisted Pexels query/ranking; deterministic search remains the default |
| `RESEND_API_KEY` | Resend → API Keys. Used for auth and member invitation emails |
| `EMAIL_FROM` | Verified Resend sender, e.g. `Home Cooked <noreply@send.your-domain.com>` |
| `SEND_EMAIL_HOOK_SECRET` | Supabase → Authentication → Hooks → Send Email. Required for sign-in codes |
| `ADMIN_EMAILS` | Optional. Comma-separated user emails allowed to access `/app/admin` |

> **Important:** Never commit `.env.local` or expose `SUPABASE_SERVICE_ROLE_KEY` to the browser. It bypasses all Row Level Security policies and is used only in server actions.

The pantry-based recipe idea feature uses Cloudflare Workers AI by default. Server-side task selection and bounded fallbacks live in `src/lib/ai/modelRegistry.ts`; model IDs are allowlisted and never accepted from the browser. Cloudflare provides a shared free daily Workers AI allocation, and requests fail closed if the variables are not configured or the allocation is exhausted. An optional OpenAI fallback is supported with `OPENAI_API_KEY`, but leaving it unset avoids OpenAI API charges. See `docs/ai-model-inventory.md` and `docs/ai-model-review.md` for the current selections, capped live-evaluation command, cost assumptions, and rollback steps.

All email goes out through Resend from the app server. Member invitations are sent directly; Supabase Auth email is routed through the **Send Email hook** (Authentication → Hooks → Send Email, pointed at `/api/auth/send-email`), which renders our own templates and bypasses the Supabase SMTP and Email Template settings entirely — changes made there have no effect.

### Signup abuse protection

Migration `049_disposable_signup_domains.sql` prepares a Supabase **Before User Created** Postgres hook, `public.check_signup_email_domain`. Applying the migration alone does not enable it: it must also be selected in Authentication → Hooks. The hook is enabled on the production project. Test changes before activation, including new and existing email-code users, Google signup and sign-in, direct Auth API requests, and invitations. Do not change the production hook without explicit approval. This hook is separate from the existing Send Email hook; leave that hook configured.

The seed is a small, manually maintained starting list, not a comprehensive or automatically updated feed. Review domains and false positives regularly. The private `signup_email_domain_rules` table supports exact-domain allow overrides (`blocked = false`), which take precedence over a matching parent rule. It deliberately does not block email forwarding or privacy aliases in general. Existing accounts can still sign in because the hook runs only before creating a user. The app currently shows a generic failure for rejected email-code requests to avoid revealing whether an account exists; users can contact support@tryhomecooked.com. OAuth error handling should be checked in staging as well. Before considering a larger third-party list, review its license, accuracy, update process, and impact on legitimate users.

Review Supabase Auth rate limits before changing them. OTP requests currently originate from server actions, so verify how Supabase attributes request IPs; do not trust arbitrary forwarded headers. Protect direct Auth API access as well as the app entry point. Do not enable CAPTCHA. Admin push alerts cover some server errors but are not a substitute for dedicated error monitoring; configure a monitoring service with sensitive data scrubbing and test alerts before launch.

### Onboarding

Use `npm run preview:onboarding` to try local signup, invite, collection and admin scenarios. The web and native apps share migration 054. See [onboarding verification and release](docs/onboarding-release.md) for the simulator, the notification worker and its separate scheduling step.

### Auth configuration

Sign-in is passwordless: one screen takes an email address, Supabase emails a 6-digit code, and `verifyOtp` starts the session. Google OAuth is offered alongside it. Set the following in the Supabase dashboard:

- **Authentication → Sign In / Providers → Email** — Confirm email **on**, Email OTP Expiration **600** seconds (the default of 3600 is too long, and the emails say 10 minutes). Email OTP Length may be anything from 6 to 10; the form accepts that whole range rather than hardcoding one length (see `src/lib/otp.ts`).
- **Authentication → Providers → Google** — enable and paste the client ID/secret. In Google Cloud Console the authorised redirect URI is Supabase's, not the app's: `https://<project-ref>.supabase.co/auth/v1/callback`.
- **Authentication → URL Configuration → Redirect URLs** — `http://localhost:3000/**` and `https://<your-domain>/**`. Wildcards are needed because the callback carries a `?next=` parameter.
- **Authentication → Rate Limits** — every sign-in now sends an email, so raise the hourly email ceiling deliberately.

#### Testing sign-in locally

The Send Email hook is an outbound webhook from Supabase's servers, so it can never reach `localhost` — and the hook URL is a single project-wide setting, so pointing it at a tunnel takes production email down for as long as it is aimed there. Leave it on the production URL and test locally without email:

1. Submit your address on `/sign-in` as normal. The form advances to the code step.
2. Open `/dev/otp?email=you@example.com` and copy `code` from the JSON.
3. Paste it into the form.

`generateLink` is the only API that returns the plaintext OTP — `auth.users.confirmation_token` holds a hash and the logs never record it. Each call mints a **new** code that supersedes the last, so always use the most recent one. The route 404s when `NODE_ENV=production`.

If step 1 errors, `&create=1` mints the user and a code without sending anything; `/sign-in?email=you@example.com&sent=1` then jumps straight to the code step.

To see the email templates themselves, open `/dev/email-preview/sign-in-code`, `/dev/email-preview/signup-welcome`, and `/dev/email-preview/account-deletion` — they render the real templates with no Supabase involved. The account-deletion preview uses sample archive details and sends nothing. Testing genuine delivery of auth templates means using a deployed environment, or accepting the production-email tradeoff of a temporary tunnel plus a matching `NEXT_PUBLIC_SITE_URL`.

While the hook is disabled, Supabase falls back to its own built-in templates, which are link-only and contain no 6-digit code.

### 4. Run database migrations

For a **new empty project**, prepare a uniquely versioned copy of the complete migration chain:

```bash
npm run migrations:prepare
```

Use the generated SQL directory in an isolated Supabase CLI project. Existing environments require [migration history reconciliation](docs/migration-history.md); the committed historical files contain duplicate numeric prefixes and must not be blindly pushed. Follow [the launch runbook](LAUNCH_RUNBOOK.md) for staging setup, verification, and production promotion.

### 5. Start the dev server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Run `npm run check` for local version, lint, type, test, and build gates. After building, `npm run test:browser` checks desktop Chromium and mobile WebKit. CI also audits production dependencies. These local gates do not replace staging integration tests or a backup restoration rehearsal.

## Project structure

```
src/
  app/              # Next.js App Router pages
    sign-in/        # Passwordless entry: email → 6-digit code
    auth/           # confirm (email link) and callback (OAuth) routes
    onboarding/     # Create first book
    app/            # Authenticated app shell
      books/[bookId]/
        recipes/[recipeId]/
        members/
        collections/
  components/
    ui/             # Design system primitives (Button, Input, Dialog…)
    recipe/         # Recipe-specific components
    book/           # Book cover, cards
  lib/
    actions/        # Server actions (auth, books, recipes, members…)
    supabase/       # Supabase clients (browser, server, service role)
    types/          # Shared TypeScript types
    validators/     # Zod schemas
```

## Permissions model

| Role | Can do |
|---|---|
| **Keeper** | Full access — edit/delete any recipe, manage members, delete book |
| **Contributor** | Add recipes, edit/delete own recipes, add memories, and invite people if the Keeper allows it |
| **Family** | Browse recipes, react, and add notes and memories; cannot add or edit recipes or manage members |

Free accounts can own one cookbook with up to 50 recipes and share it with up to 3 other people as Family members. Pending, unexpired invitations reserve a spot. Plus includes unlimited cookbooks and recipes, an All Recipes view across books, unlimited sharing, and Contributor invitations. The destination cookbook owner’s plan controls recipe capacity and collaboration: recipients can join with free accounts, and a Free recipient may contribute inside a Plus-owned cookbook without expanding or consuming the allowance of their personal Free cookbook.

## Official Home Cooked collections

An admin can publish a cookbook they already own from **Admin → Home Cooked collections**. The section at the top of the dashboard lists their owned cookbooks with cover thumbnails and publication status. Its search and Published/Not published filters work independently of the dashboard search; published books appear first. Open a cookbook to set its public title, description, cover color, and stable link name, then publish and copy `/collections/{slug}`. Existing recipes remain in the source cookbook; editing them updates the collection. The public page displays the declared cover and description alongside chapter names and recipe counts, in the source cookbook's chapter order. Only chapters with unmoderated recipes appear; uncategorized recipes use “More recipes.” Visitors sign in or create a free account and explicitly add the collection before reading recipes.

Collection readers use separate subscriptions, never `book_members`. Free and Plus accounts can add and remove collections without consuming personal cookbook, recipe, or family-sharing allowances. Collection-only accounts can enter the app and use their bookshelf without creating a personal cookbook. Readers have no editing controls, member roster, family notes, reactions, activity, original scans, or access to the source cookbook through ordinary family APIs. Uploaded recipe photos use a dedicated uncached route; only referenced images in this project's `recipe-images` bucket can be served.

Before designation/publication, the source must have only its owner as a member, no active invitations, and only owner-authored recipes. Publishing never removes members or invitations automatically. Once designated, the source stays exclusive to its owner even when unpublished. Readers may keep an unavailable collection on their shelf; unpublishing blocks subsequent content and image requests, and republishing restores access. Deleting the source cookbook deletes its collection and subscriptions. Public title/description/cover are separate from the private source book's settings and are updated through the admin controls.

Release order: reconcile migration history as described above, apply `050_official_collections.sql` in staging, verify with synthetic Free/Plus accounts, and then release the app. The migration creates no collection and publishes no existing data. Production migration/deployment and clicking **Publish collection** are separate release actions; review the public description and recipe content first. The source owner's existing recipe capacity continues to apply. Run `node --test tests/officialCollections.test.mjs tests/officialCollectionRoutes.test.mjs tests/fullSchema.test.mjs` for local database, authorization, media, and family regression checks without connecting to Supabase.

The chapter preview requires `051_official_collection_chapters.sql` after migration `050`. It exposes only chapter names and aggregate recipe counts for published collections; recipe titles, contents, media identifiers, and family data remain private. The preview card remains usable with a retry message if this optional chapter data is unavailable. Run `node --test tests/officialCollectionChapters.test.mjs` to verify its public/private boundaries without connecting to Supabase.
