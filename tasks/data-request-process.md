# Handling privacy and data requests

The process the owner runs, written to be usable this week. It follows the
NDPA 2023 and matches what `/privacy` and `PRIVACY.md` already promise.

## The one rule

**One published address: `privacy@ownashop.com`.** It must exist and receive.
Do not publish a personal name. If the alias is not created yet, that is the
first task - the documents already print it.

## Two kinds of request (do not mix them)

### A. The account holder (a trader)

They are Ownashop's data subject. What to do:

1. Confirm the request came from the account's email (reply to that address,
   or ask them to send from it). Never act on a request from a third party.
2. Point them at the self-service tools first: **Settings -> Account ->
   Download my data** (export) and **Delete account** (password + DELETE).
   Owners must remove team members first.
3. For anything else - correction, objection, a copy of something not in the
   export - do it yourself and reply.
4. Reply within **30 days** (the Act says "without unreasonable delay"; 30 days
   is our published target).

### B. A customer of a trader

Their data belongs to the trader's business; Ownashop only stores it as a
processor. What to do:

1. Reply explaining that the business they dealt with is the trader, and that
   Ownashop is the software it uses.
2. **Forward the request to that trader** and tell the customer you have done so.
3. **Never release, change or delete those records without the trader's
   instruction.** Leaking one trader's customer list is far worse than a slow
   reply.
4. If the trader refuses, the customer's route is the NDPC complaint process -
   say so, and keep the record of what you did.

## The log (this is what a regulator asks for first)

Keep one row per request. A spreadsheet is fine.

| Date received | From (email) | Type (A/B) | What they asked | Identity checked how | Action taken | Closed on |
| --- | --- | --- | --- | --- | --- | --- |
|  |  |  |  |  |  |  |

## A data breach

If personal data is exposed, lost or accessed without permission:

1. Contain it first (revoke sessions, rotate secrets, disable the path).
2. Assess: is it likely to risk people's rights? If yes, the NDPA s.40 requires
   notifying the **NDPC within 72 hours** of becoming aware, and telling the
   affected people without unreasonable delay.
3. Write down what happened, who was affected, and what was done - the log
   above plus a short incident note.
4. `[LEGAL: have counsel review any breach notification before sending]`.

## What exists today

- Export: `GET /v1/auth/account/export` (`Settings -> Account -> Download my data`).
- Delete: `DELETE /v1/auth/account` - removes business, customer, invoice and
  payment records; verified on staging 2026-12-15.
- Published address: `/privacy`, `PRIVACY.md`, Terms clause 16.
- No request log yet, no mailbox yet, no assigned person. Those are the gaps.
