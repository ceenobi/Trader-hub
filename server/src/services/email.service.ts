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
  verificationOutcomeTemplate,
  verificationWarningTemplate,
  verifyAccountTemplate,
} from "../libs/email-templates.js";
import { env } from "../config/keys.js";
import { triggerImmediateDelivery } from "../jobs/emailcron.js";
import EmailQueue from "../models/email.model.js";
import type { Types } from "mongoose";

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
  options: { tenantId?: string | Types.ObjectId } = {},
): Promise<void> => {
  await EmailQueue.create({
    to,
    subject,
    html,
    ...(options.tenantId && { tenantId: options.tenantId }),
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
    tenantId,
  }: {
    email: string;
    inviteLink: string;
    inviterName: string;
    tenantName: string;
    role: string;
    storeNames?: string[];
    tenantId: string;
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
      { tenantId },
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
    tenantId,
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
    tenantId: string;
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
      { tenantId },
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
    tenantId,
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
    tenantId: string;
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
      { tenantId },
    );
    return { success: true, queued: true };
  }

  static async sendChargebackOpenedEmail({
    to,
    invoiceNumber,
    amountKobo,
    dueDate,
    link,
    tenantId,
  }: {
    to: string;
    invoiceNumber: string;
    amountKobo: number;
    dueDate?: Date | null;
    link: string;
    tenantId: string;
  }): Promise<{ success: boolean; queued: boolean }> {
    await queueEmail(
      to,
      `A customer disputed invoice ${invoiceNumber}`,
      chargebackOpenedTemplate({ invoiceNumber, amountKobo, dueDate, dashboardLink: link }),
      { tenantId },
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
    tenantId,
  }: {
    to: string;
    invoiceNumber: string;
    amountKobo: number;
    outcome: "won" | "lost";
    suspended: boolean;
    link: string;
    tenantId: string;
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
      { tenantId },
    );
    return { success: true, queued: true };
  }

  static async sendVerificationWarningEmail({
    to,
    businessName,
    collectedKobo,
    thresholdKobo,
    capped,
    tenantId,
  }: {
    to: string;
    businessName: string;
    collectedKobo: number;
    thresholdKobo: number;
    capped: boolean;
    tenantId: string;
  }): Promise<{ success: boolean; queued: boolean }> {
    await queueEmail(
      to,
      capped
        ? "Online checkout is paused until you verify your business"
        : "You’re close to the online payments limit",
      verificationWarningTemplate({
        businessName,
        collectedKobo,
        thresholdKobo,
        capped,
        verificationLink: `${env.CLIENT_URL}/dashboard/settings/verification`,
      }),
      { tenantId },
    );
    return { success: true, queued: true };
  }

  static async sendVerificationOutcomeEmail({
    to,
    outcome,
    idType,
    idLast4,
    detail,
    tenantId,
  }: {
    to: string;
    outcome: "approved" | "rejected" | "in_review";
    idType: string;
    idLast4: string;
    detail?: string;
    tenantId: string;
  }): Promise<{ success: boolean; queued: boolean }> {
    const subject =
      outcome === "approved"
        ? "Your business is verified"
        : outcome === "rejected"
          ? "We couldn’t confirm your identity"
          : "Your verification is being reviewed";
    await queueEmail(
      to,
      subject,
      verificationOutcomeTemplate({
        outcome,
        idType,
        idLast4,
        detail,
        verificationLink: `${env.CLIENT_URL}/dashboard/settings/verification`,
      }),
      { tenantId },
    );
    return { success: true, queued: true };
  }

  static async sendTrialEndingEmail({
    to,
    daysLeft,
    planName,
    tenantId,
  }: {
    to: string;
    daysLeft: number;
    planName: string;
    tenantId: string;
  }): Promise<{ success: boolean; queued: boolean }> {
    const billingLink = `${env.CLIENT_URL}/dashboard/settings/billing`;
    await queueEmail(
      to,
      "Your Ownashop trial is ending",
      trialEndingTemplate(daysLeft, planName, billingLink),
      { tenantId },
    );
    return { success: true, queued: true };
  }

  static async sendTrialEndedEmail({
    to,
    tenantId,
  }: {
    to: string;
    tenantId: string;
  }): Promise<{ success: boolean; queued: boolean }> {
    await queueEmail(
      to,
      "Your Ownashop trial has ended",
      trialEndedTemplate(`${env.CLIENT_URL}/dashboard/settings/billing`),
      { tenantId },
    );
    return { success: true, queued: true };
  }

  static async sendDunningEmail({
    to,
    attempt,
    planName,
    tenantId,
  }: {
    to: string;
    attempt: number;
    planName: string;
    tenantId: string;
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
      { tenantId },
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
    tenantId,
  }: {
    to: string;
    businessName: string;
    customerName: string;
    invoiceNumber: string;
    balanceKobo: number;
    dueDate?: Date | null;
    payLink: string;
    tenantId: string;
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
      { tenantId },
    );
    return { success: true, queued: true };
  }
}

export const emailService = new EmailService();
