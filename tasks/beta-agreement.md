# Beta agreement - draft for owner and counsel

For traders who join before the company is registered and the full Terms are in
force. It is short on purpose. `[OWNER]` and `[LEGAL]` markers are decisions I
cannot make. Not legal advice.

**How it is accepted (decided 2026-12-15, expanded 2027-01-01):** by
invitation email and by direct registration. The versioned acceptance plumbing
is implemented and **disabled by default**: `BETA_AGREEMENT_VERSION` is unset and
the server's approved-document catalog is empty, so no draft text is published.
When active, it gates direct registration and every invitation-acceptance path
(existing account, new account, already-member short-circuit). Accepted
version and server time are stored on the user and, for invitation joins, on
the invitation record; direct Better Auth email signup, OTP sign-in and Google
sign-in/OAuth callbacks are disabled while the gate is active, Better Auth's
organization-plugin HTTP endpoints are always blocked (Ownashop has its own
team/invitation endpoints), and email-OTP sign-up is disabled even with the gate
off. Existing accounts are not retroactively prompted.

**Activation checklist (owner/counsel):** supply final counsel-approved wording,
version identifier, and effective date; resolve `[OWNER]`/`[LEGAL]` markers;
add the immutable entry to `BETA_AGREEMENT_DOCUMENTS` in
`server/src/libs/beta-agreement.ts` (never edit an accepted version); deploy
with env unset; then set `BETA_AGREEMENT_VERSION` on staging first, verify
`/beta-agreement`, both consent flows, 400 on missing/wrong version, stored
evidence/export, direct-signup block, and Google hidden; only then enable in
production after owner approval. Rollback is unsetting the env var and
restarting; evidence stays as history. See `DEPLOY.md` and `Progress.md`.

---

## Ownashop beta agreement

**Parties.** `[OWNER: registered company name and RC number]`, or while the
company is still registering, Ownashop at 1 Awoyokun Street, Onipanu, Lagos
("Ownashop", "we") and the business that accepts this agreement ("you").

**1. This is beta software.** Ownashop is still being built and tested.
Features can change, break or be removed, and data can be affected by bugs. Do
not use it as your only record during the beta - keep your own copy of anything
you cannot afford to lose, and export regularly (Settings -> Account ->
Download my data).

**2. What you get.** The beta is free. The service is provided as-is during the
beta, without the availability promise in the paid Terms.

**3. Your data.** The Privacy Policy at `/privacy` applies. You are responsible
for your customers' data that you enter, and for telling them you keep it. You
can export or delete your account at any time, and deleting it removes your
business records (verified 2026-12-15).

**4. Acceptable use.** The prohibited goods list in the Terms draft applies
during the beta. `[LEGAL: attach or reference the list]`. We may pause online
payments or end access for a serious breach, fraud, or a legal requirement.

**5. Payments are real.** Beta does not mean fake money: card and transfer
payments settle into your own Paystack account. Refunds and chargebacks on your
sales are yours, as described in the Terms. But do not run high volumes until
we have confirmed the first weeks.

**6. Feedback.** If you send us feedback, we may use it to improve Ownashop
without owing you anything.

**7. Ending it.** You can leave at any time by deleting your account. We can end
the beta access with at least **one month's notice** by email, unless we have to
end it sooner for a breach, fraud or a legal requirement.

**8. Law.** Nigerian law applies. `[LEGAL: the courts clause is in the Terms draft]`

---

## Recorded answers (2026-12-15)

| Question | Answer |
| --- | --- |
| Free or paid beta? | **Free.** |
| Notice before removing access? | **One month**, by email. |
| Feedback clause? | **Included** (clause 6). |
| Where is it accepted? | **Invitation email.** |

`[LEGAL: review before use, especially clauses 1, 5 and 7.]`
