import {
  accountExistsTemplate,
  invoiceTemplate,
  receiptTemplate,
  resetPasswordTemplate,
  tenantInviteTemplate,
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
    await queueEmail(user.email, "Verify your OjaHub account", htmlBody);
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
    await queueEmail(user.email, "Reset your OjaHub password", htmlBody);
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
    await queueEmail(email, "You already have an OjaHub account", htmlBody);
    return { success: true, queued: true };
  }

  static async sendTenantInviteEmail({
    email,
    inviteLink,
    inviterName,
    tenantName,
    role,
  }: {
    email: string;
    inviteLink: string;
    inviterName: string;
    tenantName: string;
    role: string;
  }): Promise<{ success: boolean; queued: boolean }> {
    const htmlBody = tenantInviteTemplate(
      inviteLink,
      inviterName,
      tenantName,
      role,
    );
    await queueEmail(
      email,
      `Join ${tenantName} on OjaHub`,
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
  }: {
    to: string;
    businessName: string;
    customerName: string;
    invoiceNumber: string;
    totalKobo: number;
    balanceKobo: number;
    dueDate?: Date;
    payLink: string;
  }): Promise<{ success: boolean; queued: boolean }> {
    const htmlBody = invoiceTemplate({
      businessName,
      customerName,
      invoiceNumber,
      totalKobo,
      balanceKobo,
      dueDate,
      payLink,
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
  }: {
    to: string;
    businessName: string;
    customerName: string;
    invoiceNumber: string;
    amountKobo: number;
    balanceKobo: number;
    paidAt: Date;
    payLink: string;
  }): Promise<{ success: boolean; queued: boolean }> {
    const htmlBody = receiptTemplate({
      businessName,
      customerName,
      invoiceNumber,
      amountKobo,
      balanceKobo,
      paidAt,
      payLink,
    });
    await queueEmail(
      to,
      `Receipt for ${invoiceNumber} - ${businessName}`,
      htmlBody,
    );
    return { success: true, queued: true };
  }
}

export const emailService = new EmailService();
