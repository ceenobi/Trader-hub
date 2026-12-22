import { serve } from "@upstash/workflow/express";
import {
  INVOICE_REMINDER_DAYS,
  invoiceReminderDue,
} from "../libs/workflow-logic.js";
import {
  createInvoiceToken,
  invoicePayUrl,
} from "../libs/invoice-token.js";
import invoiceModel from "../models/invoice.model.js";
import storeModel from "../models/store.model.js";
import { EmailService } from "../services/email.service.js";

type InvoicePayload = { invoiceId: string };

/**
 * Invoice reminders on day 3 and day 7 after issue. Each step re-reads the
 * invoice so a paid bill stops the run (payment also cancels it).
 */
export const invoiceReminderWorkflow = serve<InvoicePayload>(
  async (context) => {
    const { invoiceId } = context.requestPayload;
    let waited = 0;

    for (const [index, day] of INVOICE_REMINDER_DAYS.entries()) {
      const waitDays = day - waited;
      waited = day;

      await context.sleep(
        `wait ${waitDays} day(s) before reminder ${index + 1}`,
        waitDays * 24 * 60 * 60,
      );
      const outcome = await context.run(
        `invoice reminder ${index + 1}`,
        async () => {
          const invoice = await invoiceModel.findOne({ _id: invoiceId });
          if (!invoice || !invoiceReminderDue(invoice, new Date())) {
            return "stop";
          }

          if (invoice.customerSnapshot.email) {
            const store = await storeModel
              .findById(invoice.storeId)
              .select("businessName")
              .lean();
            const token = createInvoiceToken(
              invoice._id.toString(),
              invoice.tokenVersion,
            );
            await EmailService.sendInvoiceReminderEmail({
              to: invoice.customerSnapshot.email,
              businessName: store?.businessName ?? "Ownashop business",
              customerName: invoice.customerSnapshot.name,
              invoiceNumber: invoice.number,
              balanceKobo: invoice.balanceKobo,
              dueDate: invoice.dueDate ?? null,
              payLink: invoicePayUrl(token),
              tenantId: invoice.tenantId.toString(),
            });
          }

          invoice.lastReminderAt = new Date();
          invoice.events.push({
            type: "reminder",
            message: `Payment reminder ${index + 1} sent`,
            createdAt: new Date(),
          });
          await invoice.save();
          return "sent";
        },
      );

      if (outcome === "stop") return;
    }
  },
);
