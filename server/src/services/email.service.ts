import {
  accountExistsTemplate,
  chargebackOpenedTemplate,
  chargebackResolvedTemplate,
  dunningTemplate,
  invoiceReminderTemplate,
  invoiceTemplate,
  receiptTemplate,
  resetPasswordTemplate,
  tenantInviteTemplate,
  trialEndedTemplate,
  trialEndingTemplate,
  verifyAccountTemplate,
} from "../libs/email-templates.js";
import { env } from "../config/keys.js";
import { triggerImmediateDelivery } from "../jobs/emailcron.js";
import EmailQueue from "../models/email.model.js";

/**
 * Auth emails are queue-first: persist immediately (due now), then attempt
 * delivery in the background without blocking the API response. The
 * scheduled cron is the backstop; the atomic claim prevents double-sends
 * when both paths overlap.
 */
export const queueEmail = async (
  to: string,
  subject: string,
  html: string,
): Promise<void> => {
  await EmailQueue.create({
    to,
    subject,
    html,
    priority: "high",
    status: "queued",
    retryCount: 0,
    nextRetryAt: new Date(),
  });
  triggerImmediateDelivery();
};

export class EmailService {
  static async sendVerifyAccountEmail({
    user,
    otp,
    link,
  }: {
    user: any;
    otp: string;
    link: string;
  }): Promise<{ success: boolean; queued: boolean }> {
    const greeting = user.name;
    const htmlBody = verifyAccountTemplate(otp, link, greeting);
    await queueEmail(user.email, "Verify your Ownashop account", htmlBody);
    return { success: true, queued: true };
  }

  static async sendPasswordResetEmail({
    user,
    resetLink,
  }: {
    user: any;
    resetLink: string;
  }): Promise<{ success: boolean; queued: boolean }> {
    const greeting = user.name
    const htmlBody = resetPasswordTemplate(resetLink, greeting);
    await queueEmail(user.email, "Reset your Ownashop password", htmlBody);
    return { success: true, queued: true };
  }

  static async sendAccountExistsEmail({
    email,
    name,
  }: {
    email: string;
    name?: string;
  }): Promise<{ success: boolean; queued: boolean }> {
    const loginLink = `${env.CLIENT_URL}/auth/login`;
    const htmlBody = accountExistsTemplate(loginLink, name);
    await queueEmail(email, "You already have an Ownashop account", htmlBody);
    return { success: true, queued: true };
  }

  static async sendTenantInviteEmail({
    email,
    inviteLink,
    inviterName,
    tenantName,
    role,
    storeNames,
  }: {
    email: string;
    inviteLink: string;
    inviterName: string;
    tenantName: string;
    role: string;
    storeNames?: string[];
  }): Promise<{ success: boolean; queued: boolean }> {
    const htmlBody = tenantInviteTemplate(
      inviteLink,
      inviterName,
      tenantName,
      role,
      storeNames,
    );
    await queueEmail(
      email,
      `Join ${tenantName} on Ownashop`,
      htmlBody,
    );
    return { success: true, queued: true };
  }

  static async sendInvoiceEmail({
    to,
    businessName,
    customerName,
    invoiceNumber,
    totalKobo,
    balanceKobo,
    dueDate,
    payLink,
    bankAccount,
  }: {
    to: string;
    businessName: string;
    customerName: string;
    invoiceNumber: string;
    totalKobo: number;
    balanceKobo: number;
    dueDate?: Date;
    payLink: string;
    bankAccount?: {
      bankName: string;
      accountNumber: string;
      accountName: string;
    } | null;
  }): Promise<{ success: boolean; queued: boolean }> {
    const htmlBody = invoiceTemplate({
      businessName,
      customerName,
      invoiceNumber,
      totalKobo,
      balanceKobo,
      dueDate,
      payLink,
      bankAccount,
    });
    await queueEmail(
      to,
      `Invoice ${invoiceNumber} from ${businessName}`,
      htmlBody,
    );
    return { success: true, queued: true };
  }

  static async sendReceiptEmail({
    to,
    businessName,
    customerName,
    invoiceNumber,
    amountKobo,
    balanceKobo,
    paidAt,
    payLink,
    logoUrl,
  }: {
    to: string;
    businessName: string;
    customerName: string;
    invoiceNumber: string;
    amountKobo: number;
    balanceKobo: number;
    paidAt: Date;
    payLink: string;
    logoUrl?: string;
  }): Promise<{ success: boolean; queued: boolean }> {
    const htmlBody = receiptTemplate({
      businessName,
      customerName,
      invoiceNumber,
      amountKobo,
      balanceKobo,
      paidAt,
      payLink,
      logoUrl,
    });
    await queueEmail(
      to,
      `Receipt for ${invoiceNumber} - ${businessName}`,
      htmlBody,
    );
    return { success: true, queued: true };
  }

  static async sendChargebackOpenedEmail({
    to,
    invoiceNumber,
    amountKobo,
    dueDate,
    link,
  }: {
    to: string;
    invoiceNumber: string;
    amountKobo: number;
    dueDate?: Date | null;
    link: string;
  }): Promise<{ success: boolean; queued: boolean }> {
    await queueEmail(
      to,
      `A customer disputed invoice ${invoiceNumber}`,
      chargebackOpenedTemplate({ invoiceNumber, amountKobo, dueDate, dashboardLink: link }),
    );
    return { success: true, queued: true };
  }

  static async sendChargebackResolvedEmail({
    to,
    invoiceNumber,
    amountKobo,
    outcome,
    suspended,
    link,
  }: {
    to: string;
    invoiceNumber: string;
    amountKobo: number;
    outcome: "won" | "lost";
    suspended: boolean;
    link: string;
  }): Promise<{ success: boolean; queued: boolean }> {
    await queueEmail(
      to,
      outcome === "won"
        ? `Chargeback on ${invoiceNumber} went your way`
        : `You lost the chargeback on ${invoiceNumber}`,
      chargebackResolvedTemplate({
        invoiceNumber,
        amountKobo,
        outcome,
        suspended,
        dashboardLink: link,
      }),
    );
    return { success: true, queued: true };
  }

  static async sendTrialEndingEmail({
    to,
    daysLeft,
    planName,
  }: {
    to: string;
    daysLeft: number;
    planName: string;
  }): Promise<{ success: boolean; queued: boolean }> {
    const billingLink = `${env.CLIENT_URL}/dashboard/settings/billing`;
    await queueEmail(
      to,
      "Your Ownashop trial is ending",
      trialEndingTemplate(daysLeft, planName, billingLink),
    );
    return { success: true, queued: true };
  }

  static async sendTrialEndedEmail({
    to,
  }: {
    to: string;
  }): Promise<{ success: boolean; queued: boolean }> {
    await queueEmail(
      to,
      "Your Ownashop trial has ended",
      trialEndedTemplate(`${env.CLIENT_URL}/dashboard/settings/billing`),
    );
    return { success: true, queued: true };
  }

  static async sendDunningEmail({
    to,
    attempt,
    planName,
  }: {
    to: string;
    attempt: number;
    planName: string;
  }): Promise<{ success: boolean; queued: boolean }> {
    await queueEmail(
      to,
      attempt <= 1
        ? "We couldn't renew your Ownashop plan"
        : "Your Ownashop payment is still pending",
      dunningTemplate(
        attempt,
        planName,
        `${env.CLIENT_URL}/dashboard/settings/billing`,
      ),
    );
    return { success: true, queued: true };
  }

  static async sendInvoiceReminderEmail({
    to,
    businessName,
    customerName,
    invoiceNumber,
    balanceKobo,
    dueDate,
    payLink,
  }: {
    to: string;
    businessName: string;
    customerName: string;
    invoiceNumber: string;
    balanceKobo: number;
    dueDate?: Date | null;
    payLink: string;
  }): Promise<{ success: boolean; queued: boolean }> {
    await queueEmail(
      to,
      `Reminder: invoice ${invoiceNumber} from ${businessName}`,
      invoiceReminderTemplate({
        businessName,
        customerName,
        invoiceNumber,
        balanceKobo,
        dueDate,
        payLink,
      }),
    );
    return { success: true, queued: true };
  }
}

export const emailService = new EmailService();
