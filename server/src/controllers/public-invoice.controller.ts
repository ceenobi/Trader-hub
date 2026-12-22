import type { Request, Response } from "express";
import tryCatchFn from "../libs/tryCatchFn.js";
import {
  renderCheckoutRedirect,
  renderInvoiceError,
  renderInvoiceNotFound,
  renderInvoicePage,
} from "../libs/invoice-page.js";
import {
  getPublicInvoiceService,
  initializeInvoicePaymentService,
} from "../services/invoice-payment.service.js";
import { publicApiUrl } from "../libs/invoice-token.js";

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
    // The callback URL is configured, not taken from the Host header, which a
    // client can forge.
    const origin = publicApiUrl().replace(/\/$/, "");
    const result = await initializeInvoicePaymentService(token, origin);

    res.set("Cache-Control", "no-store");
    res.type("html");
    if (!result.success) {
      return res.status(result.status).send(renderInvoiceError(result.message));
    }
    // A 303 from a form POST is subject to form-action CSP, so hand off with a
    // normal navigation instead.
    return res
      .status(200)
      .send(renderCheckoutRedirect(result.authorizationUrl, result.amountKobo));
  },
);
