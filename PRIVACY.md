# Privacy and data retention

This document states how Ownashop handles personal data and how long it is kept.
It is a product policy, not legal advice; have a lawyer review it before launch.

## What we collect

- **Account data:** name, email address, phone number, hashed password, email
  verification status, last login time, and team role.
- **Beta agreement acceptance:** if you accept a beta agreement, we record the
  version you accepted and the date and time you accepted it on your account and,
  when you join by invitation, on the invitation record.
- **Business data:** business name, locations, products, prices, stock, stock
  transfers, team membership, invitations, subscription status, and lifetime
  online collections totals used to apply verification thresholds.
- **Identity verification data:** when a business owner chooses to verify the
  business, the BVN or NIN number is sent to our identity verification provider
  (Prembly) and the record it returns is compared on our server with the full
  name and date of birth the owner entered. Ownashop does not store the full
  BVN or NIN, the provider's record, any photo, or the verification form's
  name and date of birth. We store only the result, the provider reference, the
  last 4 digits of the ID, and any admin review note. Verification is optional
  and is not a signup gate.
- **AI order capture (optional):** this is off unless the deployment configures
  AI and the business owner turns it on. When used, the text, photo, or voice
  note you submit is sent to our AI sub-processor through OpenCode's inference
  API: DeepSeek extracts order details from text and photos, and Whisper
  transcribes voice notes. The result is a draft you review before saving, and
  Ownashop does not store order photos on its servers.
- **Your customer records:** the customers you create so you can bill them —
  name, phone number, an optional email address, any note you add, and their
  credit balance. You decide what to enter, and you are responsible for telling
  your customers you keep it. Ownashop only stores it for you and never contacts
  them or markets to them.
- **Operational data:** session records, rate-limit counters, queued email
  records, and product image assets.
- **Device storage for offline use:** while you are signed in, this browser
  keeps a copy of your customers, locations, and products, invoices created or
  saved on the device while waiting to sync, cash/manual payments queued for
  sync, and an account marker (in IndexedDB and browser local storage). It does
  **not** keep a copy of your server invoice list or invoice details. This stays
  on your device, is used only to let you work without a connection, and is
  cleared when you sign out, delete your account, or another account signs in on
  the same device.

We do not store card details. Payments are processed by Paystack.

## How long we keep it

| Data | Retention |
| --- | --- |
| Active account and business records | Kept while the account is open. |
| Unverified accounts | Deleted **30 days** after registration if the email is never verified. |
| Expired team invitations | Deleted after their 7-day expiry if they were never accepted. |
| Queued email records | Deleted after a successful send; failed or stuck records are deleted **30 days** after their last attempt. |
| Sessions | Deleted on logout, password reset, and account deletion; otherwise they expire with the cookie lifetime. |
| Rate-limit counters | Expire automatically shortly after the rate-limit window ends. |
| Identity verification submissions | Masked result, provider reference, last 4 digits and review note are kept with the business record while the account is open. |
| Deleted accounts | Your account, business records, **customer records, invoices, payments and verification submissions** are deleted immediately when you delete your account. Product image assets are removed by the upload cleanup job within about 24 hours. |

Retention cleanup runs from the existing scheduled job (`GET /cron-email`), so
no additional scheduler is required.

## Your choices

- **Export:** `GET /v1/auth/account/export` returns a JSON copy of your account,
  business, products, stock, stock adjustments, team, invitations (including
  any recorded beta agreement version and acceptance time), customers, invoices,
  payments, subscription records, and masked identity-verification submission
  history. The dashboard page at **Account → Download my data** does this for
  you.
- **Delete:** `DELETE /v1/auth/account` permanently deletes your account after
  password confirmation. A business owner must remove other active team members
  first; deleting the owner then removes the whole business.
- **Correct:** update your details from the account page or ask an owner to
  change your team role.

## Security

Passwords are hashed with bcrypt. Sessions are HTTP-only cookies, regenerated on
sign-in, and revoked when a password is reset or an account is deleted. Access
to business data is always scoped to the signed-in user's business.

Platform staff accounts (`admin` and `super_admin`) are separate from business
accounts and are not tenant data: they have no business membership, cannot be
exported or deleted through the business account endpoints, and can only be
created or promoted operationally. Staff access to admin views, support
actions, and identity-verification manual review is role-restricted and
recorded in the audit trail; reviewers see only masked ID last 4 digits and
never a raw BVN or NIN.

## Who processes it for us

We use a small number of service providers. Each one is bound to process data
only for the purpose below, and some of them store data outside Nigeria.

| Provider | What it does |
| --- | --- |
| Paystack | Takes card and transfer payments, holds your settlement account, and handles disputes on payments. Ownashop does not receive your customers' money. |
| Render | Runs the application servers. |
| MongoDB Atlas | Stores the database. |
| Brevo | Delivers account email: verification, password reset, invitations, receipts, verification warnings and outcomes. |
| Prembly | Receives the BVN or NIN number to look up a record when a business owner chooses to verify the business. The returned record is compared on Ownashop's server with the name and date of birth the owner entered; Ownashop stores only the result, provider reference and last 4 digits. |
| Cloudinary | Hosts product images you upload. |
| Upstash | Runs the cache, the email queue, and rate-limit counters. |
| OpenCode inference API | Optional AI order capture, only when the deployment configures AI and the business owner turns it on. Receives submitted text, photos, or voice notes; DeepSeek extracts order details and Whisper transcribes voice notes. Ownashop does not store order photos on its servers. |
| PostHog | Product analytics, only when it is configured and you consent. |
| Sentry | Error reports, only when it is configured. |

We do not sell personal data, and we do not share it with advertisers or data
brokers.

## Analytics and error monitoring

Both are optional and only enabled when the deployment configures them.

- **Product analytics (PostHog).** We send page paths, a small set of named
  events (registration, email verification, onboarding step, product created,
  invoice issued, payment received, invitation sent, subscription started, and
  clicks on the marketing page's call-to-action buttons), and
  your internal user id with your team role. We do not send names, emails, phone
  numbers, customer details, amounts tied to a person, or any invoice content.
  Autocapture and session recording are disabled.
- **Error monitoring (Sentry).** On a crash we send the error and stack trace,
  the page or endpoint, and the user id. Cookies, request headers, and request
  bodies are stripped before sending.

Neither is used for advertising, and neither is shared beyond operating the
service.

## Contact

Ownashop, 1 Awoyokun Street, Onipanu, Lagos, Nigeria.

For privacy requests, email privacy@ownashop.com. We aim to answer within 30
days, and we keep a log of every request and how it was resolved.

**Who controls what.** For a business's own customer records the business is the
controller and Ownashop stores them as a processor on its instructions. A
customer of a business that uses Ownashop should contact that business first;
Ownashop will not release or change those records without the business's
instruction.
