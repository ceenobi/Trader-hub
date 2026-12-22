import {
  MAX_LOST_DISPUTES,
  SUSPENSION_WINDOW_DAYS,
} from "./chargeback.js";

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });

const baseLayout = (
  title: string,
  greeting: string,
  content: string,
  actionLink?: string,
  actionText?: string,
  expiryText?: string,
  code?: string,
) => {
  const safeTitle = escapeHtml(title);
  const safeLink = actionLink ? escapeHtml(actionLink) : undefined;
  const safeActionText = actionText ? escapeHtml(actionText) : undefined;
  const safeCode = code ? escapeHtml(code) : undefined;
  const currentYear = new Date().getFullYear();

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta http-equiv="X-UA-Compatible" content="IE=edge">
    <title>${safeTitle} | Ownashop</title>
  </head>
  <body style="margin:0;padding:0;background-color:#f3f5f8;color:#182230;font-family:Arial,Helvetica,sans-serif;-webkit-font-smoothing:antialiased;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f3f5f8;">
      <tr>
        <td align="center" style="padding:40px 16px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background-color:#ffffff;border:1px solid #e4e9f0;border-radius:12px;overflow:hidden;">
            <tr>
              <td style="height:5px;background-color:#1769e0;font-size:0;line-height:0;">&nbsp;</td>
            </tr>
            <tr>
              <td style="padding:28px 40px;border-bottom:1px solid #edf0f4;">
                <span style="font-size:22px;line-height:28px;font-weight:700;letter-spacing:-0.5px;color:#15243a;">Ownashop</span>
              </td>
            </tr>
            <tr>
              <td style="padding:36px 40px 12px;">
                <p style="margin:0 0 12px;font-size:14px;line-height:22px;font-weight:600;color:#1769e0;">${greeting}</p>
                <h1 style="margin:0;font-size:26px;line-height:34px;font-weight:700;letter-spacing:-0.4px;color:#15243a;">${safeTitle}</h1>
              </td>
            </tr>
            <tr>
              <td style="padding:12px 40px 36px;font-size:15px;line-height:25px;color:#475467;">
                ${content}
                ${
                  safeCode
                    ? `<table role="presentation" align="center" cellspacing="0" cellpadding="0" border="0" style="margin:28px auto 20px;">
                  <tr>
                    <td style="padding:14px 24px;border:1px solid #d5e3f8;border-radius:8px;background-color:#f5f8fd;font-size:30px;line-height:38px;font-weight:700;letter-spacing:8px;color:#15243a;text-align:center;">${safeCode}</td>
                  </tr>
                </table>`
                    : ""
                }
                ${
                  safeLink && safeActionText
                    ? `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:28px 0;">
                  <tr>
                    <td align="center" style="border-radius:7px;background-color:#1769e0;">
                      <a href="${safeLink}" style="display:inline-block;padding:13px 22px;border:1px solid #1769e0;border-radius:7px;color:#ffffff;font-size:15px;line-height:20px;font-weight:600;text-decoration:none;">${safeActionText}</a>
                    </td>
                  </tr>
                </table>`
                    : ""
                }
                ${
                  safeLink && safeActionText
                    ? `<p style="margin:0 0 20px;font-size:13px;line-height:21px;color:#667085;">If the button doesn’t work, copy and paste this address into your browser:<br><a href="${safeLink}" style="color:#1769e0;word-break:break-all;text-decoration:underline;">${safeLink}</a></p>`
                    : ""
                }
                ${
                  expiryText
                    ? `<p style="margin:20px 0 0;font-size:13px;line-height:21px;color:#667085;">${escapeHtml(expiryText)}</p>`
                    : ""
                }
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-top:32px;border-top:1px solid #e9edf2;">
                  <tr>
                    <td style="padding-top:20px;font-size:13px;line-height:21px;color:#667085;">If you didn’t request this, you can safely ignore this email. Your account remains secure.</td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:20px 40px;background-color:#f8fafc;border-top:1px solid #edf0f4;">
                <p style="margin:0;font-size:12px;line-height:19px;color:#667085;">© ${currentYear} Ownashop. All rights reserved.</p>
                <p style="margin:5px 0 0;font-size:12px;line-height:19px;color:#98a2b3;">A simpler way to manage your business.</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
};

export const verifyAccountTemplate = (
  code: string,
  actionLink?: string,
  name?: string,
) =>
  baseLayout(
    "Verify your email",
    `Welcome to Ownashop${name ? `, ${escapeHtml(name)}` : ""}.`,
    `<p style="margin:0;">We’re glad you’re here. Confirm your email address to activate your Ownashop account.</p>
      <p style="margin:16px 0 0;">Enter this verification code in Ownashop:</p>`,
    actionLink,
    "Verify email",
    "This code expires in 15 minutes. For your security, don’t share it with anyone.",
    code,
  );

export const resetPasswordTemplate = (resetLink: string, name?: string) =>
  baseLayout(
    "Reset your password",
    `Welcome back to Ownashop${name ? `, ${escapeHtml(name)}` : ""}.`,
    `<p style="margin:0;">We received a request to reset the password for your Ownashop account. Use the button below to choose a new password.</p>
      <p style="margin:16px 0 0;">If you didn’t request a reset, you can ignore this message. Your password won’t change.</p>`,
    resetLink,
    "Reset password",
    "This link expires in 15 minutes and can only be used once.",
  );

export const accountExistsTemplate = (loginLink: string, name?: string) =>
  baseLayout(
    "You already have an account",
    `Hello${name ? `, ${escapeHtml(name)}` : ""}.`,
    `<p style="margin:0;">Someone tried to create an Ownashop account with these details, but an account already exists.</p>
      <p style="margin:16px 0 0;">If this was you, log in to continue. If you forgot your password, choose “Forgot password” on the login page.</p>`,
    loginLink,
    "Log in to Ownashop",
    "If you didn’t try to create an account, you can safely ignore this email.",
  );

export const tenantInviteTemplate = (
  inviteLink: string,
  inviterName: string,
  tenantName: string,
  role: string,
  storeNames?: string[],
) => {
  const roleLabel = role.charAt(0).toUpperCase() + role.slice(1);
  const locations =
    storeNames && storeNames.length > 0
      ? `<p style="margin:12px 0 0;"><strong>Location${storeNames.length > 1 ? "s" : ""}:</strong> ${storeNames.map((name) => escapeHtml(name)).join(", ")}</p>`
      : "";
  return baseLayout(
    "You’re invited to join a team",
    "Hello,",
    `<p style="margin:0;"><strong>${escapeHtml(inviterName)}</strong> invited you to join <strong>${escapeHtml(tenantName)}</strong> on Ownashop as a <strong>${escapeHtml(roleLabel)}</strong>.</p>
      ${locations}
      <p style="margin:16px 0 0;">Accept the invitation to work with your team. If you don’t have an Ownashop account yet, you’ll create one in the same step.</p>`,
    inviteLink,
    "Accept invitation",
    "This invitation expires in 7 days. If you weren’t expecting it, you can ignore this email.",
  );
};

const formatNaira = (kobo: number): string =>
  `₦${(kobo / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;

export const invoiceTemplate = ({
  businessName,
  customerName,
  invoiceNumber,
  totalKobo,
  balanceKobo,
  dueDate,
  payLink,
  bankAccount,
}: {
  businessName: string;
  customerName: string;
  invoiceNumber: string;
  totalKobo: number;
  balanceKobo: number;
  dueDate?: Date;
  payLink: string;
  bankAccount?: { bankName: string; accountNumber: string; accountName: string } | null;
}) =>
  baseLayout(
    `Invoice ${invoiceNumber}`,
    `Hello ${escapeHtml(customerName)},`,
    `<p style="margin:0;"><strong>${escapeHtml(businessName)}</strong> sent you invoice <strong>${escapeHtml(invoiceNumber)}</strong>.</p>
      <table role="presentation" width="100%" style="margin:16px 0 0;border-collapse:collapse;font-size:14px;">
        <tr>
          <td style="padding:8px 0;color:#555;">Total</td>
          <td align="right" style="padding:8px 0;font-weight:600;">${formatNaira(totalKobo)}</td>
        </tr>
        <tr>
          <td style="padding:8px 0;color:#555;border-top:1px solid #eee;">Balance due</td>
          <td align="right" style="padding:8px 0;font-weight:700;border-top:1px solid #eee;">${formatNaira(balanceKobo)}</td>
        </tr>
        ${
          dueDate
            ? `<tr><td style="padding:8px 0;color:#555;border-top:1px solid #eee;">Due</td><td align="right" style="padding:8px 0;border-top:1px solid #eee;">${dueDate.toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })}</td></tr>`
            : ""
        }
      </table>
      <p style="margin:16px 0 0;">Open the link to see every item and pay online. You don’t need an account.</p>
      ${
        bankAccount
          ? `<div style="margin:16px 0 0;padding:12px 14px;border:1px solid #eee;border-radius:12px;font-size:13px;">
              <p style="margin:0;font-weight:600;">Or pay by bank transfer</p>
              <p style="margin:6px 0 0;">${escapeHtml(bankAccount.bankName)} · ${escapeHtml(bankAccount.accountNumber)}</p>
              <p style="margin:2px 0 0;color:#555;">${escapeHtml(bankAccount.accountName)}</p>
              <p style="margin:6px 0 0;color:#555;">Use ${escapeHtml(invoiceNumber)} as the reference.</p>
            </div>`
          : ""
      }`,
    payLink,
    "View and pay invoice",
    "If you have already paid, you can ignore this email. Contact the business if anything looks wrong.",
  );

export const receiptTemplate = ({
  businessName,
  customerName,
  invoiceNumber,
  amountKobo,
  balanceKobo,
  paidAt,
  payLink,
  logoUrl,
}: {
  businessName: string;
  customerName: string;
  invoiceNumber: string;
  amountKobo: number;
  balanceKobo: number;
  paidAt: Date;
  payLink: string;
  logoUrl?: string;
}) =>
  baseLayout(
    `Receipt for ${invoiceNumber}`,
    `Hello ${escapeHtml(customerName)},`,
    `<p style="margin:0;"><strong>${escapeHtml(businessName)}</strong> received your payment for invoice <strong>${escapeHtml(invoiceNumber)}</strong>.</p>
      ${logoUrl ? `<img src="${escapeHtml(logoUrl)}" alt="" width="48" height="48" style="display:block;margin:16px 0 0;border-radius:8px;object-fit:contain;" />` : ""}
      <table role="presentation" width="100%" style="margin:16px 0 0;border-collapse:collapse;font-size:14px;">
        <tr>
          <td style="padding:8px 0;color:#555;">Amount paid</td>
          <td align="right" style="padding:8px 0;font-weight:600;">${formatNaira(amountKobo)}</td>
        </tr>
        <tr>
          <td style="padding:8px 0;color:#555;border-top:1px solid #eee;">Remaining balance</td>
          <td align="right" style="padding:8px 0;font-weight:700;border-top:1px solid #eee;">${formatNaira(balanceKobo)}</td>
        </tr>
        <tr>
          <td style="padding:8px 0;color:#555;border-top:1px solid #eee;">Date</td>
          <td align="right" style="padding:8px 0;border-top:1px solid #eee;">${paidAt.toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })}</td>
        </tr>
      </table>
      <p style="margin:16px 0 0;">${
        balanceKobo > 0
          ? "Open the link to see the bill and pay the rest."
          : "This bill is fully paid. Thank you!"
      }</p>`,
    payLink,
    "View invoice",
    "Keep this email as your receipt. Contact the business if anything looks wrong.",
  );

export const trialEndingTemplate = (
  daysLeft: number,
  planName: string,
  billingLink: string,
) =>
  baseLayout(
    "Your free trial is ending",
    "Hello,",
    `<p style="margin:0;">Your Ownashop free trial on the <strong>${escapeHtml(planName)}</strong> plan ends in <strong>${daysLeft} day${daysLeft === 1 ? "" : "s"}</strong>.</p>
      <p style="margin:16px 0 0;">Choose a plan to keep adding products, customers, and invoices without interruption. Your data stays safe either way.</p>`,
    billingLink,
    "Choose a plan",
    "You can still view your data after the trial; a plan is needed to add or change things.",
  );

export const trialEndedTemplate = (billingLink: string) =>
  baseLayout(
    "Your free trial has ended",
    "Hello,",
    `<p style="margin:0;">Your Ownashop trial is over. You can still view your products, customers, and invoices, but you cannot add or change anything until you choose a plan.</p>`,
    billingLink,
    "Choose a plan",
  );

export const dunningTemplate = (
  attempt: number,
  planName: string,
  billingLink: string,
) =>
  baseLayout(
    attempt <= 1
      ? "We couldn't renew your plan"
      : "Your Ownashop payment is still pending",
    "Hello,",
    `<p style="margin:0;">The payment for your Ownashop <strong>${escapeHtml(planName)}</strong> plan did not go through${attempt > 1 ? " again" : ""}.</p>
      <p style="margin:16px 0 0;">Update your payment method to keep adding and changing stock. Nothing has been deleted - your data is safe.</p>`,
    billingLink,
    "Update payment",
    `Reminder ${attempt}. If the payment keeps failing, paid access may end.`,
  );

export const invoiceReminderTemplate = ({
  businessName,
  customerName,
  invoiceNumber,
  balanceKobo,
  dueDate,
  payLink,
}: {
  businessName: string;
  customerName: string;
  invoiceNumber: string;
  balanceKobo: number;
  dueDate?: Date | null;
  payLink: string;
}) =>
  baseLayout(
    `Reminder: invoice ${invoiceNumber}`,
    `Hello ${escapeHtml(customerName)},`,
    `<p style="margin:0;">This is a friendly reminder that invoice <strong>${escapeHtml(invoiceNumber)}</strong> from <strong>${escapeHtml(businessName)}</strong> is still open.</p>
      <table role="presentation" width="100%" style="margin:16px 0 0;border-collapse:collapse;font-size:14px;">
        <tr>
          <td style="padding:8px 0;color:#555;">Balance due</td>
          <td align="right" style="padding:8px 0;font-weight:700;">${formatNaira(balanceKobo)}</td>
        </tr>
        ${
          dueDate
            ? `<tr><td style="padding:8px 0;color:#555;border-top:1px solid #eee;">Due</td><td align="right" style="padding:8px 0;border-top:1px solid #eee;">${dueDate.toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })}</td></tr>`
            : ""
        }
      </table>
      <p style="margin:16px 0 0;">If you have already paid, please ignore this message.</p>`,
    payLink,
    "View and pay invoice",
    "No account is needed - the link opens your bill.",
  );

const shortDate = (date: Date): string =>
  date.toLocaleDateString("en-NG", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

/**
 * Sent the moment a customer disputes a payment. This is time-critical: the
 * trader has to send evidence before the bank's deadline or they lose by
 * default, so the email says that plainly and nothing else.
 */
export const chargebackOpenedTemplate = ({
  invoiceNumber,
  amountKobo,
  dueDate,
  dashboardLink,
}: {
  invoiceNumber: string;
  amountKobo: number;
  dueDate?: Date | null;
  dashboardLink: string;
}) =>
  baseLayout(
    "A customer disputed a payment",
    "Hello,",
    `<p style="margin:0;">The customer who paid invoice <strong>${escapeHtml(invoiceNumber)}</strong> has asked their bank to reverse <strong>${formatNaira(amountKobo)}</strong>.</p>
      <p style="margin:16px 0 0;">The money is on hold while the dispute is decided. Open your Paystack dashboard and send proof of the sale - a receipt, delivery note, or your chat with the customer${dueDate ? ` - before <strong>${shortDate(dueDate)}</strong>` : ""}.</p>
      <p style="margin:16px 0 0;">If no evidence is sent, the bank usually refunds the customer and the invoice reopens in Ownashop.</p>`,
    dashboardLink,
    "Respond in Paystack",
    "Nothing is deducted from your Ownashop account for this.",
  );

/** Sent when the bank decides a dispute. */
export const chargebackResolvedTemplate = ({
  invoiceNumber,
  amountKobo,
  outcome,
  suspended,
  dashboardLink,
}: {
  invoiceNumber: string;
  amountKobo: number;
  outcome: "won" | "lost";
  suspended: boolean;
  dashboardLink: string;
}) =>
  outcome === "won"
    ? baseLayout(
        "The chargeback went your way",
        "Hello,",
        `<p style="margin:0;">The bank decided the dispute on invoice <strong>${escapeHtml(invoiceNumber)}</strong> in your favour. The ${formatNaira(amountKobo)} stays with you and the invoice keeps its paid status.</p>`,
        dashboardLink,
        "Open Ownashop",
      )
    : baseLayout(
        "You lost a chargeback",
        "Hello,",
        `<p style="margin:0;">The bank decided the dispute on invoice <strong>${escapeHtml(invoiceNumber)}</strong> in the customer's favour. ${formatNaira(amountKobo)} has gone back to the customer, and the invoice balance is open again in Ownashop.</p>
         <p style="margin:16px 0 0;">Any dispute fee Paystack applies is taken from your settlement balance, not from Ownashop.</p>
         ${
           suspended
             ? `<p style="margin:16px 0 0;">This is your ${MAX_LOST_DISPUTES}${MAX_LOST_DISPUTES === 2 ? "nd" : "th"} lost chargeback in ${SUSPENSION_WINDOW_DAYS} days, so new online payments are paused on your account. Bank transfer on your invoices still works, and none of your records were touched.</p>`
             : ""
         }
         <p style="margin:16px 0 0;">You can still collect what you are owed by bank transfer, and contact support any time.</p>`,
        dashboardLink,
        "Open Ownashop",
      );
