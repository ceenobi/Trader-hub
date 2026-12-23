# Security policy

## Supported versions

Ownashop is a hosted service deployed continuously from `main`; only the
current deployment is supported. There are no maintained release branches.

## Reporting a vulnerability

**Do not open a public issue for a security problem.**

- Email **support@ownashop.com** with "Security" in the subject (a dedicated
  security@ address will replace it once that mailbox exists), or
- use GitHub's private vulnerability reporting on this repository
  (Security → Report a vulnerability) when it is enabled.

Please include the affected page or endpoint, what an attacker could do, steps
to reproduce, and any proof of concept. Never include real customer data or
live credentials.

## What to expect

- Acknowledgement within **3 business days**.
- An assessment and a fix plan within **30 days**, the same target as the
  published data-request process.
- Credit in the fix notes unless you ask to stay anonymous.

## Scope

In scope: the API (`server/`), the web client (`client/`), authentication,
tenant and location isolation, payments and invoicing, the public bill and
statement pages, and uploads.

Out of scope: findings that require a compromised device or mailbox, social
engineering, mere rate-limit or spam volume, and third-party services (report
those to the provider).

## Safe harbour

Good-faith research that avoids privacy violations, data destruction and
service disruption will not be pursued. Do not access another customer's data;
use your own test account.
