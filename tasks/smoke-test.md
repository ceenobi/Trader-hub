# Staging smoke test

These steps need a real database and Paystack test keys, so they cannot be run from the
development machine. Run them on staging after deploying.

## 1. Account and teams

1. Register a new account, verify the email, and confirm the tenant is created with the user as
   `owner`.
2. Invite a second email as `staff`, open the invitation link, and accept it (both new-account and
   existing-account paths if possible).
3. Confirm the staff member can create products but cannot invite or change roles; confirm the
   owner can change roles and remove the staff member.
4. Confirm a removed member's session gets `403` from `/v1/tenant` and the client shows
   `/access-removed`.

## 2. Onboarding resume

1. Start onboarding, fill step 1 partially, reload: the same values and step return.
2. Continue to step 2, click "Finish later", reopen `/onboarding`: the saved step resumes.
3. Complete store creation, skip products, then reload on step 4: the store ID is restored from
   the server and the plans page loads.
4. Log out from the onboarding header, log back in, and confirm the same step resumes.
5. Confirm progress is cleared after a confirmed success page and after registration/logout from
   the dashboard.

## 3. Trial

1. Start the 7-day free trial and confirm no Paystack transaction was created.
2. Confirm the success page shows the plan, price after trial, and trial end date.
3. In the database, set `trialEndsAt` to a past date, call `GET /v1/subscriptions/current`, and
   confirm the status becomes `expired` and the dashboard shows the soft prompt without blocking
   writes.
4. Confirm a second trial attempt is rejected.

## 4. Paystack payment and callback

1. Choose a plan on step 4, pay with a Paystack **test** card, and return via the callback.
2. Confirm the success page only appears after the payment is verified (status `succeeded`), not
   while still `pending`.
3. Confirm `isOnboarded` is true, the subscription is `active`, `currentPeriodEnd` is set, and the
   trial dates remain as history.
4. Simulate a failed/abandoned payment and confirm the checkout is marked failed without
   cancelling an active trial.
5. Send a signed `charge.success` webhook with a duplicate reference and confirm no double charge
   or duplicate payment record.

## 5. Cron and security

1. Call `GET /cron-subscriptions` with the `x-cron-secret` header and confirm stale records are
   marked `expired`; confirm a missing/invalid secret returns `401`.
2. Call `GET /cron-email` similarly.
3. Confirm unauthenticated calls to `POST /v1/upload` and `DELETE /v1/upload/delete` return `401`.
4. Request a password reset and confirm the email link opens `/reset-password?token=...` and a
   successful reset redirects to `/auth/login`.

## 6. Beta readiness smoke (temporary trader, Paystack test mode)

Run only on staging after the beta-readiness code is deployed. Use a disposable email alias and
phone, Paystack **test mode**, and no production data or keys. Keep the beta agreement gate off
while the approved document catalog is empty; if it is later activated on staging with
counsel-approved copy, run the gate checks below. Record only date, commit, environment and
pass/fail; never write emails, phones, card details, cookies, TOTP codes or secrets here.

1. Open `/privacy` and `/cookies`; confirm OpenCode/DeepSeek/Whisper are named with the
   deployment+owner-enabled conditions and that order photos are not stored server-side, and that
   offline storage is described as catalogue + device-created outbox/queued payments only (no
   server invoice list/detail copy). Open `/beta-agreement`; with the gate off it must state no
   agreement is published, and no public page may show draft legal text. Check registration and
   invite forms do not link `/beta-agreement` while off.
2. Register a disposable trader, verify the email, complete minimal onboarding, and create one
   test location, product, customer and invoice with clearly labelled test names.
3. Open the invoice's public pay link and pay with a documented Paystack test card; confirm the
   callback shows success only after verification, Paystack test-mode delivery reports `200` from
   `https://ownashop-staging.onrender.com/webhooks/paystack`, and the invoice/payment are marked
   paid exactly once (a duplicate/resend leaves money unchanged). Optionally run the subscription
   trial/checkout checks in §3-§4 in test mode.
4. Only if the gate is active with approved copy: register requires the checkbox and stores
   version + timestamp on the user; invite acceptance (existing-account and new-account) requires
   the checkbox and stores matching version + timestamp on user and invitation; wrong/missing
   version returns `400` without consuming the invite; Google is absent from login/register and
   `/v1/auth/providers`.
5. Cleanup: remove any temp staff, revoke pending invites, delete the temp owner via account
   deletion (password + `DELETE` confirmation), cancel any test-mode subscription created, and
   confirm login fails. Change nothing in production.

### Results

| Date | Environment | Commit | Result | Notes |
| --- | --- | --- | --- | --- |
| 2027-01-01 | staging (`ownashop-staging.onrender.com`, preview client) | `085cd88` | Pass | Gate off; disposable trader + Paystack test mode; public invoice + test-card checkout; webhook 200 applied once, signed duplicate 200 `duplicate` unchanged; cleanup verified; gate-active checks not run (catalog empty) |

- **Disclosures/UI:** `/privacy` names OpenCode/DeepSeek/Whisper conditions and
  no server-side order-photo storage; `/cookies` describes offline catalogue
  and device-created queue only; `/beta-agreement` states no agreement is
  published with no draft text. Register and invite-accept forms have no
  `/beta-agreement` link or checkbox; Google remains enabled on register.
  `GET /v1/legal/beta-agreement` returned `200` with `no-store` and
  `enabled: false`.
- **Account/onboarding:** registration succeeded without agreement fields and
  stored no acceptance evidence in the account export; email OTP verification
  and owner session worked; test store, test-mode trial, test product,
  customer, invoice and invite were created with labelled test data.
- **Checkout/webhook:** the public pay link offered online checkout; a fake
  callback reference did not show paid state. A documented Paystack test card
  completed checkout; `POST /webhooks/paystack` logged `200`; `webhook_events`
  recorded one `charge.success` with outcome `applied`; invoice became paid
  once with one succeeded payment. A locally signed duplicate `charge.success`
  returned `200` and recorded outcome `duplicate`, leaving invoice, payment
  and online-collection totals unchanged. Test-mode Paystack rejected
  disposable settlement account details for subaccount creation, so only the
  temporary smoke tenant was linked to an existing staging test subaccount
  for checkout; no other tenant was changed.
- **Cleanup:** deleted the temp owner via account deletion (password plus
  `DELETE` confirmation); verified login rejected, invite no longer
  resolvable, public invoice link unavailable, and zero tenant-scoped and
  auth rows remained for the test tenant/user. Production was not touched.
- **Deferred:** gate-active checks (required checkbox/version evidence, `400`
  on missing/wrong version, Google disabled) remain unrun because the approved
  document catalog is empty; run them only after counsel-approved copy is
  configured.
