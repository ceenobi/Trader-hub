import type { Request, Response } from "express";
import tryCatchFn from "../libs/tryCatchFn.js";
import {
  renderInvoiceError,
  renderInvoiceNotFound,
  renderInvoicePage,
} from "../libs/invoice-page.js";
import {
  getPublicInvoiceService,
  initializeInvoicePaymentService,
} from "../services/invoice-payment.service.js";

export const publicInvoicePageController = tryCatchFn(
  async (req: Request, res: Response) => {
    const token = req.params.token as string;
    const invoice = await getPublicInvoiceService(token);

    res.set("Cache-Control", "no-store");
    res.type("html");
    if (!invoice) {
      return res.status(404).send(renderInvoiceNotFound());
    }
    return res.send(renderInvoicePage(invoice, token));
  },
);

export const publicInvoicePaymentController = tryCatchFn(
  async (req: Request, res: Response) => {
    const token = req.params.token as string;
    const origin = `${req.protocol}://${req.get("host")}`;
    const result = await initializeInvoicePaymentService(token, origin);

    res.set("Cache-Control", "no-store");
    res.type("html");
    if (!result.success) {
      return res.status(result.status).send(renderInvoiceError(result.message));
    }
    // 303 so the browser follows with a GET to the provider checkout.
    return res.redirect(303, result.authorizationUrl);
  },
);
