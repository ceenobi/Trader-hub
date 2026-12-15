# Runbook: refund and chargeback flow on staging

How to repeat the test that was first run on 2026-12-15. It covers two halves:
**refunds**, which can be done for real, and **disputes**, which Paystack only
lets you raise from its dashboard, so the webhook is signed locally.

Staging: `https://ownashop-staging.onrender.com` · database `ownashop_staging`.

## What you need

- A staging trader login (the test accounts use `Newpass1!`).
- A successful Paystack payment on that trader's account. Any paid invoice
  works; `server/.env` already holds a Paystack **test** key for the same
  account as the staging subaccount, which is what signs the webhook.
- Access to the `ownashop_staging` database to check the result.
- For the real dispute path only: the Paystack dashboard.

## 1. Refunds (for real)

Record a refund against a successful payment, then check the invoice moved.

```bash
# via the dashboard: Payments -> open a payment -> Record refund
# or via the API (owner or manager):
curl -X POST "$API/v1/payments/<paymentId>/refunds" \
  -H "content-type: application/json" -b cookies.txt \
  -d '{"amountKobo":40000,"method":"bank-transfer","note":"staging test"}'
```

Expected:

| Step | Expected |
| --- | --- |
| Partial refund (e.g. 40% of the payment) | `200`, invoice becomes `partial`, balance rises by that amount |
| Refund more than is left | `409`, "You can refund up to NGN ... on this payment" |
| Refund the remainder | `200`, invoice reopens (`sent`), balance back to the total |
| Any further refund | `409`, "This payment has already been fully refunded" |
| `GET /v1/payments/<paymentId>/receipt.pdf` | `200`, a PDF with `Refunded` and `Net received` rows |

The invoice's `events` array records one `refund` entry per refund. The payment's
`refundedKobo` equals the sum of its `refunds`.

## 2. Disputes (signed webhook, because Paystack has no API to open one)

Disputes only attach to payments with `provider: "paystack"`. A bank-transfer
payment is correctly ignored, so use a card/Paystack payment.

Send a `charge.dispute.create`, then a `charge.dispute.resolve`. The script
reads the key from `server/.env` and never prints it.

```bash
cd server && node -e "
const fs=require('fs'),crypto=require('crypto');
const key=fs.readFileSync('.env','utf8').match(/^PAYSTACK_SECRET_KEY=(.*)\$/m)[1].trim();
const send=async(event,data)=>{
  const body=JSON.stringify({event,data});
  const sig=crypto.createHmac('sha512',key).update(body).digest('hex');
  const r=await fetch('https://ownashop-staging.onrender.com/webhooks/paystack',
    {method:'POST',headers:{'content-type':'application/json','x-paystack-signature':sig},body});
  console.log(event, r.status);
};
const ref='<payment reference>';
(async()=>{
  await send('charge.dispute.create',{id:'DSP-RUNBOOK-1',status:'awaiting-merchant-feedback',
    transaction:{reference:ref,amount:100000,status:'success'},
    reason:'runbook test',due_at:new Date(Date.now()+7*864e5).toISOString()});
  await send('charge.dispute.resolve',{id:'DSP-RUNBOOK-1',status:'resolved',resolution:'merchant-accepted',
    transaction:{reference:ref,amount:100000,status:'reversed'},reason:'runbook test'});
})();
"
```

Expected, after the two events:

- The payment has `dispute.outcome: "lost"` and `status: "reversed"`.
- The invoice reopens: `balanceKobo` back to the total, one `dispute` event,
  status no longer `paid`.
- The tenant's `lostChargebackCount` goes up by one.
- After a **second** lost dispute in 90 days: `paymentsSuspendedAt` and
  `paymentsSuspendedReason` are set, `paystackSubaccountCode` is **kept**, and a
  `payments_suspended` notification appears ("Online payments paused ... Bank
  transfer still works").
- Replaying the `create` event afterwards changes nothing: a lost dispute is
  final.

`resolution: "merchant-accepted"` (or `auto-accepted`, or a reversed
transaction) means **lost**. A resolved dispute that is neither reversed nor
accepted is **won** and does not count.

## 3. Cleanup

Undo the test so staging is not left suspended:

1. Delete the synthetic payment documents you inserted.
2. Clear `paymentsSuspendedAt` and `paymentsSuspendedReason` on the tenant and set
   `lostChargebackCount` back to 0.
3. Leave the invoice as it is; the reversal already restored its open balance.

## 4. The real-provider path (optional, needs the Paystack dashboard)

Raise a test dispute in the Paystack dashboard against a test transaction, then
watch the `charge.dispute.*` webhook arrive on staging and repeat the checks
above. This is the only way to test Paystack's own delivery rather than a local
signature.
