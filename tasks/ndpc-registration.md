# NDPC registration - prep notes

The Nigeria Data Protection Act 2023 requires controllers of "major importance"
to register with the Nigeria Data Protection Commission (NDPC). The NDPC's
registration guidance treats a controller as of major importance when it
processes the personal data of **more than 200 data subjects in six months** (or
works in a listed sector, or processes data as a commercial ICT service on
others' devices).

Ownashop stores customer records for every trader, so 200 people is a handful
of active businesses. Beta users count. Assume registration is required.

## Blocked on

**CAC incorporation.** Registration needs the company's legal name and
registration number, so it cannot be filed while Ownashop is still a business
name. Finish the company registration first (see `legal-brief.md` §6.4).

## What the filing will need

Gather once the company exists:

- [ ] Company name, RC number, registered address (1 Awoyokun Street,
      Onipanu, Lagos), contact email and phone.
- [ ] Who is the data protection contact (a `privacy@ownashop.com` alias, not
      a personal name). `[LEGAL: confirm whether a formal DPO is required]`
- [ ] A short description of processing: account data, business records, and
      customer records entered by traders (name, phone, optional email, notes,
      credit).
- [ ] Categories of data subjects: traders, their team members, and
      traders' customers.
- [ ] Security measures: bcrypt password hashing, HTTP-only sessions scoped to
      a business, tenant-scoped queries, role checks, rate limiting.
- [ ] Sub-processors and international transfers: Paystack, Render (hosting),
      MongoDB Atlas, Brevo, Cloudinary, Upstash, and PostHog/Sentry when
      configured. `[LEGAL: name the transfer mechanism]`
- [ ] Retention summary - see `PRIVACY.md`.
- [ ] Registration fees. `[OWNER: budget for them]`

## Then what

- Keep the registration certificate and renewal date somewhere durable.
- Update `/privacy` to name the registration once it is granted.
- NDPC also expects the data-request process in
  [`data-request-process.md`](./data-request-process.md) to actually run.

`[LEGAL: confirm the tier, the fees and whether Ownashop is a controller or
processor (or both) before filing.]`
