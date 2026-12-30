# Home Cooked onboarding and signup alerts

Proposed on December 30, 2026 · Web, shared Supabase data and admin notifications

**Send the admin signup push once the person has a verified account, a valid saved display name and something they chose to open on their bookshelf.** They can close the browser immediately after that last save. Their setup is complete even if the success page never loads.

## What counts as finished

| Last thing the person did | What Admin shows | New signup push |
| --- | --- | --- |
| Requested a code, requested another or let one expire | Awaiting verification | None |
| Signed in without a usable name | Needs a name | None |
| Saved a name or arrived with a valid Google name | Setup in progress | None |
| Previewed a book, paid for Plus, or tried a join that failed | Still in progress | None |
| Created a cookbook, accepted a cookbook invitation or added a published official collection | Setup complete | One event on first success |
| Signed in again, edited a name, added another book or emptied and refilled the shelf | Setup complete | None |

The last two rows assume a verified account and valid name. The first successful action works for Keepers, Contributors, Family members and collection-only readers. Measurements, cover design, the first recipe and inviting others stay optional. Each person can use the app without doing any of them.

## Why this happens today

- [Email sign-in](../src/lib/actions/auth.ts) can create an account when a code is requested. The [profile trigger](../supabase/migrations/022_profile_name_from_provider.sql) allows a missing name. [Admin](../src/app/app/admin/page.tsx) lists those rows and supplies “Unnamed profile” when the value is null. The label alone cannot tell us whether anyone submitted a form.
- The [email hook](../src/app/api/auth/send-email/route.ts) sends the push immediately after sending a signup email. It has no evidence of verification or setup and misses Google signups. The [conversion counter](../supabase/migrations/037_signup_conversion_tracking.sql) measures first sign-in, which is also earlier than setup.
- [Migration 048](../supabase/migrations/048_new_user_profile_name.sql) exempts older profiles from the [name prompt](../src/lib/profileCompletion.ts). The [existing validator](../src/lib/validators/profile.ts) trims input and checks length. It still accepts the literal fallback label.
- In a local database with the committed migrations, a synthetic account had a null name at creation, after recording first sign-in and after a cookbook insert using the same database role as [web cookbook creation](../src/lib/actions/books.ts). This demonstrates the database gap. No live account was inspected.

## What the person sees

Keep email codes, email links and Google. After authentication, show one short screen tailored to the person's destination. Use one name field wherever it is needed. Explain “This is the name your family will see. A first name or nickname is fine.” Prefill a valid provider name and let the person edit it. Never guess from an email address.

| Arrival | Show first | Primary action and result |
| --- | --- | --- |
| Starting fresh | Display name and an editable title such as “My cookbook”. Private by default. Tuck cover, description and sharing under “Customize”. | **Create my cookbook** opens its recipe list with an optional first recipe prompt. |
| Invited by email, individual link or group link | The intended book, role, signed-in account and name. Lead with pending invites on ordinary sign-in. Offer account switching and a secondary create option. | **Join cookbook** opens the shared book. Replace [automatic email invite acceptance on page load](../src/app/invite/[token]/page.tsx) with an explicit tap. |
| Following a collection link | Collection preview and name. | **Add to my bookshelf** opens the collection. No personal book required. |
| Returning with access but missing a name | Only the name prompt. | **Save and continue** restores the intended destination without a new signup alert. |

**Recovery and mobile behavior**

- Preserve the safe destination through code entry, email link, Google, account switching and session expiry. In a local simulation, passing the requested redirect unchanged into the [email hook](../src/app/api/auth/send-email/route.ts) sent the browser back to the [confirmation handler](../src/app/auth/confirm/route.ts) without a token. Resolve the same-origin destination once, reject external redirects and test real email delivery in staging. Preserve Plus checkout and return to shared recipes after creating a writable book.
- Resume from saved progress. If the name saved but joining failed, keep the name and offer a retry. Keep typed values on errors, prevent double taps and reuse the cookbook creation token. Distinguish “no invites” from “couldn't load invites”. Explain wrong accounts, expired links and full cookbooks without consuming invitations.
- Keep the action reachable above the mobile keyboard. Use labeled inputs, 44px touch targets, visible focus, inline errors and a progress label during saves. Remove duplicate name prompts and conflicting step numbers. Make **Edit name** available in [Settings](../src/components/settings/SettingsPageContent.tsx) on Free and Plus.

## Implementation order

### 1. Stop early alerts

Remove the signup push from the auth email hook. Keep code delivery, confirmations and independent error alerts working. Disable the old trigger before enabling the new one.

### 2. Enforce the name rule and simplify the screens

Allow a null name while provisioning or repairing an account. Keep the household and billing records created at signup. Accept 1–100 characters after trimming, including single names, accents, apostrophes and non-Latin scripts. Reject empty, invisible-only and normalized “Unnamed profile” values. Treat invalid provider data as missing.

Apply matching rules to the form, server actions, database updates and setup operations. Block clearing a saved name. Retire the legacy exemption for all users. Keep sign-out, account recovery and subscription management reachable. Ship the recovery screens before tightening database enforcement.

### 3. Record completion in the database

Add a forward migration with a private, unique record per user containing completion time, action type and notification state. Enforce row-level security and deny direct client writes. Verify the actor and persisted name inside the successful create, accept or add transaction. Cover [email invites](../supabase/migrations/029_free_cookbook_sharing.sql), [single and group links](../supabase/migrations/042_group_invitation_links.sql), [collections](../supabase/migrations/050_official_collections.sql) and owner creation.

For service-role creation, bind the owner to the authenticated caller. Preserve ownership, role, sharing and plan limits. Test direct database and native client paths. A generic membership insert by someone else, a page render or a redirect cannot establish user intent.

### 4. Send after commit

Use the completion record as the durable queue. Only the first eligible insert queues delivery. A rollback leaves no event. A server worker claims pending work, checks current admin subscriptions and tracks delivery per device. Retry transient failures with backoff and a limit, skip successful devices and retire expired endpoints. Keep network calls out of setup.

Use a stable event ID to collapse retries where supported. The database guarantees one logical event per account. Physical push delivery can fail or repeat. Show “A new member finished setup” on the lock screen and open the protected account detail. Keep emails, private titles and tokens out of pushes and logs.

### 5. Align Admin with the same rule

Default Profiles and Account tiers to completed accounts. Keep incomplete accounts searchable in a separate filter, with their status and real entitlements visible in detail. Use the same state in both lists, account detail and counts. Label the existing metric **First sign-ins** and count **Completed setups** separately from rollout. Preserve First 50 ordering, Lifetime Plus, Apple and Stripe access. A plan or grant never proves onboarding.

## Existing accounts and rollout

Silently recognize verified, named accounts with existing access. Mark their origin as historical and leave unknown completion dates empty. Ask existing unnamed users for a name on return, then restore their destination. Leave accounts without evidence of completion pending. Never invent a name, delete abandoned accounts, revoke access or replay old notifications.

For a conservative cutover, only accounts created after activation qualify for new signup pushes, including those that pause and finish days later. Keep completion history independent of current shelf contents.

Use isolated fixtures first, then staging with test admin devices. Confirm the native iOS client can recover from a missing name before enforcing the shared rule. Compare aggregate counts and grants before and after migration. Enable delivery only after checking the cases below. Monitor invalid completed names, duplicate events, pending delivery age and failures. A delivery problem should be reversible by pausing the worker while preserving completed setups and keeping the email hook silent. Production changes require separate approval.

## Release checks

| Exercise | Pass condition |
| --- | --- |
| Abandon each step, including after saving a name, or merely preview an invitation | Zero signup events and pushes. Returning users resume at the next required action. |
| Try blank, invisible, reserved and valid international names via UI, provider, Settings and direct writes | No invalid name can finish setup or replace a valid name. Other users cannot change it or mark setup complete. |
| Complete each path by code, email link or Google, including Family and Contributor roles | Correct destination and permissions, one completion and one queued event. No extra recipe or sharing requirement. |
| Simulate expired or wrong-account invites, denied membership, unpublished collections, failed saves and unauthorized requests | No new access, consumed invitation, completion or signup push. |
| Race two tabs or devices, retry after a lost response, remove the last item and rejoin | One completion, no duplicate cookbook on retry and no second signup event. |
| Fail delivery to one of two devices, then retry | User enters immediately. Only the failed device is retried. |
| Migrate named, unnamed, paid and grandfathered fixtures | No historical alerts. Grants, First 50 order, recipes and memberships stay intact. |

Extend [profile tests](../tests/profileCompletion.test.mjs), replacing the old exemption expectation, and [schema tests](../tests/fullSchema.test.mjs). Add delivery tests with a fake push sender and browser coverage alongside [cookbook creation](../tests/browser/cookbookCreation.spec.ts). Verify mobile Safari, keyboard navigation and desktop. Run the repository checks and browser suite before release.

**Usability check.** Give testers three tasks on a phone without coaching. Start a private cookbook, join a relative's book and return to a collection after switching to email. Check whether they can tell who sees their name, whether the book is private and when setup is finished. After release, compare the share of new verified accounts that finish within 24 hours and seven days by signup week. Use aggregate counts from the same eligible accounts and exclude historical repairs.
