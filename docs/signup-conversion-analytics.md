# Signup conversion measurement

Home Cooked counts public visitors in Vercel Web Analytics and tracks first web
sign-ins separately from completed setups in the admin console. Enable Web Analytics for the Vercel project before
deploying this release. The browser script sends page views only for the public
home, sign-in, pricing, privacy, terms, our-story, and guide pages. Query strings
are removed. Private app, invitation, and shared-recipe URLs are excluded.
The app also sends only its origin as the referrer, so navigating from a private
page to a public page cannot reveal the private path through analytics.

Apply `037_signup_conversion_tracking.sql` in staging before deploying the app
there, then follow the launch runbook for production migration approval and
release. The migration stores its application time. Only accounts created after
that time enter the first sign-in count. A successful email code, email link,
or Google callback records the account once. Code requests alone do not count.
The table stores the user ID for deduplication and is restricted to server-side
access; it does not contain email or recipe content.

In Vercel Analytics, filter to the production environment and use the same date
range as the admin console's tracking start date. Compare unique public visitors
with first web sign-ins to see a rough conversion trend. The two counts are
aggregate measures, not a linked visitor journey: returning visitors, multiple
devices, blocked analytics scripts, and accounts created from invitations can
affect the ratio. Do not subtract them to claim an exact number of people who
left without signing in.


## Completed setups

Migration 054 records the first successful cookbook creation, invitation acceptance or official collection addition for a verified account with a valid name. This covers both native and web writes. The **Completed setups** counter includes only new accounts from the migration start. **Completed profiles** includes earlier members with recognized access, including those who have since repaired their names. The First 50 promotion still uses the original first sign-in data.

The weekly table groups new accounts by email verification week, in UTC. Each window includes only accounts old enough to have had a full 24 hours or seven days. The two denominators can differ in recent weeks. This comparison uses the shared account data, so it includes iOS. Pending profiles and account status remain in Admin. No private URLs, profile fields or invitation tokens go to public analytics. See [release guidance](onboarding-release.md).
