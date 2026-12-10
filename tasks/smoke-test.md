# Staging smoke test

These steps need a real database and Paystack test keys, so they cannot be run from the
development machine. Run them on staging after deploying and after `npm run migrate:tenants`.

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
