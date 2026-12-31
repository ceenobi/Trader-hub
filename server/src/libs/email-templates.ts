import {
  MAX_LOST_DISPUTES,
  SUSPENSION_WINDOW_DAYS,
} from "./chargeback.js";
import {
  lowStockAlertLines,
  type LowStockAlertLocation,
} from "./low-stock-alert.js";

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

/**
 * Ink & Lime tokens from DESIGN.md, repeated as literals: email clients need
 * inline values and cannot load the app stylesheet.
 */
const ink = {
  canvas: "#f4f5f1",
  card: "#ffffff",
  ink: "#14170f",
  inkSoft: "#3a4237",
  muted: "#626b60",
  border: "#e2e5dc",
  chrome: "#171b14",
  lime: "#c9f227",
  limeSoft: "#f0f7d8",
  limeBorder: "#dceba8",
  subtle: "#f3f5f0",
  warm: "#fbf3e3",
  warmBorder: "#f0e2c6",
  warmInk: "#7a4a16",
  low: "#b04a00",
  lowBg: "#fff0de",
  lowBorder: "#f3d9bd",
} as const;

const headingFont =
  "'Urbanist', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const bodyFont =
  "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

const DEFAULT_NOTE =
  "If you didn’t request this, you can safely ignore this email. Your account remains secure.";

/** Keeps the hidden preview text from spilling into the visible body. */
const preheaderPad = "&#847;&zwnj;&nbsp;".repeat(30);

const paragraph = (html: string, spaced = false): string =>
  `<p style="margin:${spaced ? "16px 0 0" : "0"};font-size:15px;line-height:25px;color:${ink.inkSoft};">${html}</p>`;

const strong = (html: string): string =>
  `<strong style="font-weight:600;color:${ink.ink};">${html}</strong>`;

const shortDate = (date: Date): string =>
  date.toLocaleDateString("en-NG", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

const formatNaira = (kobo: number): string =>
  `₦${(kobo / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;

/** A quiet ledger block; the emphasised row is the number that matters. */
const summaryTable = (
  rows: Array<{ label: string; value: string; emphasis?: boolean }>,
): string => `
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:20px 0 0;">
    <tr>
      <td style="padding:2px 16px;background-color:${ink.subtle};border:1px solid ${ink.border};border-radius:12px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
          ${rows
            .map(
              (row, index) => `<tr>
            <td style="padding:9px 0;${index > 0 ? `border-top:1px solid ${ink.border};` : ""}font-size:13px;line-height:20px;font-weight:${row.emphasis ? 600 : 400};color:${row.emphasis ? ink.ink : ink.muted};">${row.label}</td>
            <td align="right" style="padding:9px 0;${index > 0 ? `border-top:1px solid ${ink.border};` : ""}font-family:${headingFont};font-size:${row.emphasis ? "16px" : "14px"};line-height:20px;font-weight:${row.emphasis ? 800 : 600};color:${ink.ink};">${row.value}</td>
          </tr>`,
            )
            .join("")}
        </table>
      </td>
    </tr>
  </table>`;

const bankTransferBox = (
  account: { bankName: string; accountNumber: string; accountName: string },
  reference: string,
): string => `
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:16px 0 0;">
    <tr>
      <td style="padding:14px 16px;background-color:${ink.warm};border:1px solid ${ink.warmBorder};border-radius:12px;">
        <p style="margin:0;font-size:13px;line-height:18px;font-weight:700;color:${ink.warmInk};">Or pay by bank transfer</p>
        <p style="margin:6px 0 0;font-size:14px;line-height:20px;font-weight:600;color:${ink.ink};">${escapeHtml(account.bankName)} · ${escapeHtml(account.accountNumber)}</p>
        <p style="margin:2px 0 0;font-size:13px;line-height:18px;color:${ink.muted};">${escapeHtml(account.accountName)}</p>
        <p style="margin:8px 0 0;font-size:12px;line-height:18px;color:${ink.muted};">Use ${strong(escapeHtml(reference))} as the reference.</p>
      </td>
    </tr>
  </table>`;

const callout = ({
  tone,
  title,
  text,
}: {
  tone: "urgent" | "warm";
  title: string;
  text: string;
}): string => {
  const colors =
    tone === "urgent"
      ? { bg: ink.lowBg, border: ink.lowBorder, title: ink.low }
      : { bg: ink.warm, border: ink.warmBorder, title: ink.warmInk };
  return `
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:16px 0 0;">
    <tr>
      <td style="padding:12px 16px;background-color:${colors.bg};border:1px solid ${colors.border};border-radius:12px;">
        <p style="margin:0;font-size:13px;line-height:18px;font-weight:700;color:${colors.title};">${title}</p>
        <p style="margin:4px 0 0;font-size:13px;line-height:19px;color:${ink.muted};">${text}</p>
      </td>
    </tr>
  </table>`;
};

const locationChips = (names: string[]): string =>
  `<p style="margin:14px 0 0;font-size:13px;line-height:22px;color:${ink.muted};">Working from ${names
    .map(
      (name) =>
        `<span style="display:inline-block;margin:0 6px 6px 0;padding:3px 10px;border-radius:999px;background-color:${ink.limeSoft};border:1px solid ${ink.limeBorder};font-size:12px;line-height:16px;font-weight:600;color:${ink.ink};">${escapeHtml(name)}</span>`,
    )
    .join("")}</p>`;

type BaseEmail = {
  title: string;
  greeting: string;
  content: string;
  action?: { link: string; label: string };
  code?: string;
  expiryText?: string;
  /**
   * Small print above the footer. Omit for the account-security note, pass
   * `null` for customer-facing mail that has no account to secure.
   */
  note?: string | null;
};

const baseLayout = ({
  title,
  greeting,
  content,
  action,
  code,
  expiryText,
  note = DEFAULT_NOTE,
}: BaseEmail): string => {
  const safeTitle = escapeHtml(title);
  const preheader = escapeHtml(expiryText ?? title);
  const currentYear = new Date().getFullYear();

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta http-equiv="X-UA-Compatible" content="IE=edge">
    <meta name="color-scheme" content="light">
    <meta name="supported-color-schemes" content="light">
    <title>${safeTitle} | Ownashop</title>
    <style>
      @media only screen and (max-width: 480px) {
        .email-pad { padding-left: 22px !important; padding-right: 22px !important; }
        .email-title { font-size: 22px !important; line-height: 30px !important; }
        .email-code { font-size: 26px !important; letter-spacing: 6px !important; }
        .email-button-td { width: 100% !important; }
        .email-button-table { width: 100% !important; }
        .email-button { display: block !important; }
      }
    </style>
  </head>
  <body style="margin:0;padding:0;background-color:${ink.canvas};color:${ink.ink};font-family:${bodyFont};-webkit-font-smoothing:antialiased;">
    <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">${preheader}${preheaderPad}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:${ink.canvas};">
      <tr>
        <td align="center" style="padding:32px 16px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background-color:${ink.card};border:1px solid ${ink.border};border-radius:16px;overflow:hidden;">
            <tr>
              <td style="height:4px;background-color:${ink.lime};font-size:0;line-height:0;">&nbsp;</td>
            </tr>
            <tr>
              <td class="email-pad" style="padding:18px 32px;background-color:${ink.chrome};">
                <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                  <tr>
                    <td width="10" height="10" style="width:10px;height:10px;background-color:${ink.lime};border-radius:3px;font-size:0;line-height:0;">&nbsp;</td>
                    <td style="padding-left:9px;font-family:${headingFont};font-size:18px;line-height:22px;font-weight:800;letter-spacing:-0.3px;color:#ffffff;">Ownashop</td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td class="email-pad" style="padding:32px 32px 0;">
                <p style="margin:0 0 10px;font-size:13px;line-height:18px;font-weight:600;color:${ink.muted};">${greeting}</p>
                <h1 class="email-title" style="margin:0;font-family:${headingFont};font-size:24px;line-height:32px;font-weight:800;letter-spacing:-0.4px;color:${ink.ink};">${safeTitle}</h1>
              </td>
            </tr>
            <tr>
              <td class="email-pad" style="padding:20px 32px 32px;font-size:15px;line-height:25px;color:${ink.inkSoft};">
                ${content}
                ${
                  code
                    ? `<table role="presentation" align="center" cellspacing="0" cellpadding="0" border="0" style="margin:26px auto 22px;">
                  <tr>
                    <td class="email-code" style="padding:16px 26px;border:1px solid ${ink.limeBorder};border-radius:12px;background-color:${ink.limeSoft};font-family:${headingFont};font-size:30px;line-height:38px;font-weight:700;letter-spacing:10px;color:${ink.ink};text-align:center;">${escapeHtml(code)}</td>
                  </tr>
                </table>`
                    : ""
                }
                ${
                  action
                    ? `<table class="email-button-table" role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:28px 0 0;">
                  <tr>
                    <td class="email-button-td" align="center" style="border-radius:999px;background-color:${ink.ink};">
                      <a class="email-button" href="${escapeHtml(action.link)}" style="display:inline-block;padding:14px 30px;border:1px solid ${ink.ink};border-radius:999px;background-color:${ink.ink};color:#ffffff;font-family:${bodyFont};font-size:15px;line-height:20px;font-weight:600;text-decoration:none;">${escapeHtml(action.label)}</a>
                    </td>
                  </tr>
                </table>`
                    : ""
                }
                ${
                  action
                    ? `<p style="margin:24px 0 0;font-size:13px;line-height:21px;color:${ink.muted};">If the button doesn’t work, copy and paste this address into your browser:<br><a href="${escapeHtml(action.link)}" style="color:${ink.ink};text-decoration:underline;word-break:break-all;">${escapeHtml(action.link)}</a></p>`
                    : ""
                }
                ${
                  expiryText
                    ? `<p style="margin:20px 0 0;font-size:13px;line-height:21px;color:${ink.muted};">${escapeHtml(expiryText)}</p>`
                    : ""
                }
                ${
                  note === null
                    ? ""
                    : `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-top:30px;border-top:1px solid ${ink.border};">
                  <tr>
                    <td style="padding-top:18px;font-size:13px;line-height:21px;color:${ink.muted};">${escapeHtml(note)}</td>
                  </tr>
                </table>`
                }
              </td>
            </tr>
            <tr>
              <td class="email-pad" style="padding:18px 32px;background-color:${ink.subtle};border-top:1px solid ${ink.border};">
                <p style="margin:0;font-size:12px;line-height:18px;color:${ink.muted};">© ${currentYear} Ownashop. All rights reserved.</p>
                <p style="margin:4px 0 0;font-size:12px;line-height:18px;color:${ink.muted};">A simpler way to manage your business.</p>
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
  baseLayout({
    title: "Verify your email",
    greeting: `Welcome to Ownashop${name ? `, ${escapeHtml(name)}` : ""}.`,
    content: `${paragraph("We’re glad you’re here. Confirm your email address to activate your Ownashop account.")}
      ${paragraph("Enter this verification code in Ownashop:", true)}`,
    action: actionLink ? { link: actionLink, label: "Verify email" } : undefined,
    code,
    expiryText:
      "This code expires in 15 minutes. For your security, don’t share it with anyone.",
  });

export const resetPasswordTemplate = (resetLink: string, name?: string) =>
  baseLayout({
    title: "Reset your password",
    greeting: `Welcome back to Ownashop${name ? `, ${escapeHtml(name)}` : ""}.`,
    content: `${paragraph("We received a request to reset the password for your Ownashop account. Use the button below to choose a new password.")}
      ${paragraph("If you didn’t request a reset, you can ignore this message. Your password won’t change.", true)}`,
    action: { link: resetLink, label: "Reset password" },
    expiryText: "This link expires in 15 minutes and can only be used once.",
  });

export const accountExistsTemplate = (loginLink: string, name?: string) =>
  baseLayout({
    title: "You already have an account",
    greeting: `Hello${name ? `, ${escapeHtml(name)}` : ""}.`,
    content: `${paragraph("Someone tried to create an Ownashop account with these details, but an account already exists.")}
      ${paragraph("If this was you, log in to continue. If you forgot your password, choose “Forgot password” on the login page.", true)}`,
    action: { link: loginLink, label: "Log in to Ownashop" },
    expiryText:
      "If you didn’t try to create an account, you can safely ignore this email.",
  });

export const tenantInviteTemplate = (
  inviteLink: string,
  inviterName: string,
  tenantName: string,
  role: string,
  storeNames?: string[],
) => {
  const roleLabel = role.charAt(0).toUpperCase() + role.slice(1);
  return baseLayout({
    title: "You’re invited to join a team",
    greeting: "Hello,",
    content: `${paragraph(`<strong style="font-weight:600;color:${ink.ink};">${escapeHtml(inviterName)}</strong> invited you to join <strong style="font-weight:600;color:${ink.ink};">${escapeHtml(tenantName)}</strong> on Ownashop as a ${strong(escapeHtml(roleLabel))}.`)}
      ${storeNames && storeNames.length > 0 ? locationChips(storeNames) : ""}
      ${paragraph("Accept the invitation to work with your team. If you don’t have an Ownashop account yet, you’ll create one in the same step.", true)}`,
    action: { link: inviteLink, label: "Accept invitation" },
    expiryText:
      "This invitation expires in 7 days. If you weren’t expecting it, you can ignore this email.",
    note: null,
  });
};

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
  baseLayout({
    title: `Invoice ${invoiceNumber}`,
    greeting: `Hello ${escapeHtml(customerName)},`,
    content: `${paragraph(`${strong(escapeHtml(businessName))} sent you invoice ${strong(escapeHtml(invoiceNumber))}.`)}
      ${summaryTable([
        { label: "Total", value: formatNaira(totalKobo) },
        ...(dueDate ? [{ label: "Due", value: shortDate(dueDate) }] : []),
        { label: "Balance due", value: formatNaira(balanceKobo), emphasis: true },
      ])}
      ${paragraph("Open the link to see every item and pay online. You don’t need an account.", true)}
      ${bankAccount ? bankTransferBox(bankAccount, invoiceNumber) : ""}`,
    action: { link: payLink, label: "View and pay invoice" },
    expiryText:
      "If you have already paid, you can ignore this email. Contact the business if anything looks wrong.",
    note: null,
  });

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
  baseLayout({
    title: `Receipt for ${invoiceNumber}`,
    greeting: `Hello ${escapeHtml(customerName)},`,
    content: `${paragraph(`${strong(escapeHtml(businessName))} received your payment for invoice ${strong(escapeHtml(invoiceNumber))}.`)}
      ${logoUrl ? `<img src="${escapeHtml(logoUrl)}" alt="" width="48" height="48" style="display:block;margin:16px 0 0;border:1px solid ${ink.border};border-radius:12px;object-fit:contain;" />` : ""}
      ${summaryTable([
        { label: "Date", value: shortDate(paidAt) },
        { label: "Amount paid", value: formatNaira(amountKobo), emphasis: true },
        ...(balanceKobo > 0
          ? [{ label: "Remaining balance", value: formatNaira(balanceKobo) }]
          : []),
      ])}
      ${paragraph(
        balanceKobo > 0
          ? "Open the link to see the bill and pay the rest."
          : "This bill is fully paid. Thank you!",
        true,
      )}`,
    action: { link: payLink, label: "View invoice" },
    expiryText:
      "Keep this email as your receipt. Contact the business if anything looks wrong.",
    note: null,
  });

export const trialEndingTemplate = (
  daysLeft: number,
  planName: string,
  billingLink: string,
) =>
  baseLayout({
    title: "Your free trial is ending",
    greeting: "Hello,",
    content: `${paragraph(`Your Ownashop free trial on the ${strong(escapeHtml(planName))} plan ends in ${strong(`${daysLeft} day${daysLeft === 1 ? "" : "s"}`)}.`)}
      ${paragraph("Choose a plan to keep adding products, customers, and invoices without interruption. Your data stays safe either way.", true)}`,
    action: { link: billingLink, label: "Choose a plan" },
    expiryText:
      "You can still view your data after the trial; a plan is needed to add or change things.",
    note: null,
  });

export const trialEndedTemplate = (billingLink: string) =>
  baseLayout({
    title: "Your free trial has ended",
    greeting: "Hello,",
    content: paragraph(
      "Your Ownashop trial is over. You can still view your products, customers, and invoices, but you cannot add or change anything until you choose a plan.",
    ),
    action: { link: billingLink, label: "Choose a plan" },
    note: null,
  });

export const dunningTemplate = (
  attempt: number,
  planName: string,
  billingLink: string,
) =>
  baseLayout({
    title:
      attempt <= 1
        ? "We couldn’t renew your plan"
        : "Your Ownashop payment is still pending",
    greeting: "Hello,",
    content: `${paragraph(`The payment for your Ownashop ${strong(escapeHtml(planName))} plan did not go through${attempt > 1 ? " again" : ""}.`)}
      ${paragraph("Update your payment method to keep adding and changing stock. Nothing has been deleted - your data is safe.", true)}`,
    action: { link: billingLink, label: "Update payment" },
    expiryText: `Reminder ${attempt}. If the payment keeps failing, paid access may end.`,
    note: null,
  });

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
  baseLayout({
    title: `Reminder: invoice ${invoiceNumber}`,
    greeting: `Hello ${escapeHtml(customerName)},`,
    content: `${paragraph(`This is a friendly reminder that invoice ${strong(escapeHtml(invoiceNumber))} from ${strong(escapeHtml(businessName))} is still open.`)}
      ${summaryTable([
        ...(dueDate ? [{ label: "Due", value: shortDate(dueDate) }] : []),
        { label: "Balance due", value: formatNaira(balanceKobo), emphasis: true },
      ])}
      ${paragraph("If you have already paid, please ignore this message.", true)}`,
    action: { link: payLink, label: "View and pay invoice" },
    expiryText: "No account is needed - the link opens your bill.",
    note: null,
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
  baseLayout({
    title: "A customer disputed a payment",
    greeting: "Hello,",
    content: `${paragraph(`The customer who paid invoice ${strong(escapeHtml(invoiceNumber))} has asked their bank to reverse ${strong(formatNaira(amountKobo))}.`)}
      ${paragraph("The money is on hold while the dispute is decided. Open your Paystack dashboard and send proof of the sale - a receipt, delivery note, or your chat with the customer.", true)}
      ${
        dueDate
          ? callout({
              tone: "urgent",
              title: `Respond before ${shortDate(dueDate)}`,
              text: "That is the bank’s deadline. If no evidence is sent, the bank usually refunds the customer and the invoice reopens in Ownashop.",
            })
          : paragraph(
              "If no evidence is sent, the bank usually refunds the customer and the invoice reopens in Ownashop.",
              true,
            )
      }`,
    action: { link: dashboardLink, label: "Respond in Paystack" },
    expiryText: "Nothing is deducted from your Ownashop account for this.",
    note: null,
  });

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
    ? baseLayout({
        title: "The chargeback went your way",
        greeting: "Hello,",
        content: paragraph(
          `The bank decided the dispute on invoice ${strong(escapeHtml(invoiceNumber))} in your favour. The ${strong(formatNaira(amountKobo))} stays with you and the invoice keeps its paid status.`,
        ),
        action: { link: dashboardLink, label: "Open Ownashop" },
        note: null,
      })
    : baseLayout({
        title: "You lost a chargeback",
        greeting: "Hello,",
        content: `${paragraph(`The bank decided the dispute on invoice ${strong(escapeHtml(invoiceNumber))} in the customer’s favour. ${strong(formatNaira(amountKobo))} has gone back to the customer, and the invoice balance is open again in Ownashop.`)}
         ${paragraph("Any dispute fee Paystack applies is taken from your settlement balance, not from Ownashop.", true)}
         ${
           suspended
             ? callout({
                 tone: "urgent",
                 title: "New online payments are paused",
                 text: `This is your ${MAX_LOST_DISPUTES}${MAX_LOST_DISPUTES === 2 ? "nd" : "th"} lost chargeback in ${SUSPENSION_WINDOW_DAYS} days. Bank transfer on your invoices still works, and none of your records were touched.`,
               })
             : ""
         }
         ${paragraph("You can still collect what you are owed by bank transfer, and contact support any time.", true)}`,
        action: { link: dashboardLink, label: "Open Ownashop" },
        note: null,
      });

/** One-time codes for sign-in and verification from Better Auth. */
export const oneTimeCodeTemplate = ({
  code,
  title,
  intro,
  expiryText,
}: {
  code: string;
  title: string;
  intro: string;
  expiryText: string;
}) =>
  baseLayout({
    title,
    greeting: "Hello,",
    content: paragraph(intro),
    code,
    expiryText,
  });

/** The daily owner low-stock alert, one ledger row per affected location. */
export const lowStockAlertTemplate = ({
  productName,
  locations,
  dashboardLink,
}: {
  productName: string;
  locations: LowStockAlertLocation[];
  dashboardLink: string;
}) => {
  const lines = lowStockAlertLines(locations);
  const rows = lines
    .map(
      (line, index) => `<tr>
        <td style="padding:12px 0;${index > 0 ? `border-top:1px solid ${ink.border};` : ""}">
          <p style="margin:0;font-size:14px;line-height:20px;font-weight:600;color:${ink.ink};">${escapeHtml(line.locationName)}</p>
          <p style="margin:2px 0 0;font-size:13px;line-height:19px;color:${ink.muted};">${line.quantity} ${escapeHtml(line.sellingUnit)} left · ${escapeHtml(line.runOut)}</p>
          <p style="margin:2px 0 0;font-size:12px;line-height:18px;color:${ink.muted};">Threshold ${line.threshold} · restock takes ${line.leadTimeDays} day${line.leadTimeDays === 1 ? "" : "s"}</p>
        </td>
      </tr>`,
    )
    .join("");

  return baseLayout({
    title: "Stock is running low",
    greeting: "Hello,",
    content: `${paragraph(`${strong(escapeHtml(productName))} needs attention at ${lines.length} location${lines.length === 1 ? "" : "s"}.`)}
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:18px 0 0;">
        <tr>
          <td style="padding:2px 16px;background-color:${ink.subtle};border:1px solid ${ink.border};border-radius:12px;">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">${rows}</table>
          </td>
        </tr>
      </table>
      ${paragraph("Reorder before it runs out so you don’t lose sales.", true)}`,
    action: { link: dashboardLink, label: "Open stock" },
    note: null,
  });
};

/** Sent once when online collections reach 80% of the Tier 1 threshold. */
export const verificationWarningTemplate = ({
  businessName,
  collectedKobo,
  thresholdKobo,
  verificationLink,
  capped,
}: {
  businessName: string;
  collectedKobo: number;
  thresholdKobo: number;
  verificationLink: string;
  capped: boolean;
}) =>
  baseLayout({
    title: capped
      ? "Online checkout is paused until you verify"
      : "You’re close to the online payments limit",
    greeting: "Hello,",
    content: `${paragraph(`${strong(escapeHtml(businessName))} has collected ${strong(formatNaira(collectedKobo))} through online checkout.`)}
      ${
        capped
          ? callout({
              tone: "urgent",
              title: "Online checkout is now paused",
              text: `Unverified businesses can collect ${formatNaira(thresholdKobo)} online. New online checkouts are switched off until you verify, but bank transfer on your bills still works and none of your records were touched.`,
            })
          : callout({
              tone: "warm",
              title: `${formatNaira(thresholdKobo)} unverified limit`,
              text: "When you reach the limit, new online checkouts switch off automatically. Bank transfer keeps working and none of your records are touched.",
            })
      }
      ${paragraph("Verify your business with your BVN or NIN to keep online checkout open. It takes a minute.", true)}`,
    action: { link: verificationLink, label: "Verify your business" },
    expiryText:
      "We only store the result, a provider reference, and the last 4 digits of your ID.",
    note: null,
  });

/** Sent after a Tier 1 verification decision. */
export const verificationOutcomeTemplate = ({
  outcome,
  idType,
  idLast4,
  detail,
  verificationLink,
}: {
  outcome: "approved" | "rejected" | "in_review";
  idType: string;
  idLast4: string;
  detail?: string;
  verificationLink: string;
}) => {
  if (outcome === "approved") {
    return baseLayout({
      title: "Your business is verified",
      greeting: "Hello,",
      content: `${paragraph(`Tier 1 verification is complete for the ${strong(escapeHtml(idType))} ending ${strong(escapeHtml(idLast4))}.`)}
        ${paragraph("Online checkout is now open for your bills without the unverified limit.", true)}`,
      action: { link: verificationLink, label: "View verification" },
      expiryText: "We only store the result, a provider reference, and the last 4 digits of your ID.",
      note: null,
    });
  }
  if (outcome === "rejected") {
    return baseLayout({
      title: "We couldn’t confirm your identity",
      greeting: "Hello,",
      content: `${paragraph(escapeHtml(detail ?? "The details you entered did not match the record for that ID."))}
        ${paragraph("Check that your name and date of birth match your ID exactly, then try again. You have up to 3 attempts in 24 hours.", true)}`,
      action: { link: verificationLink, label: "Try again" },
      expiryText: "We only store the result, a provider reference, and the last 4 digits of your ID.",
      note: null,
    });
  }
  return baseLayout({
    title: "Your verification is being reviewed",
    greeting: "Hello,",
    content: `${paragraph(`We received your ${strong(escapeHtml(idType))} ending ${strong(escapeHtml(idLast4))} and our team is reviewing it.`)}
      ${paragraph("You don’t need to do anything else. We’ll notify you as soon as there is a decision, and online checkout stays open until your limit is reached.", true)}`,
    action: { link: verificationLink, label: "View verification" },
    expiryText: "We only store the result, a provider reference, and the last 4 digits of your ID.",
    note: null,
  });
};
