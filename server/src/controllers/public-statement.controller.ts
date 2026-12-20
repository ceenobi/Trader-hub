import type { Request, Response } from "express";
import tryCatchFn from "../libs/tryCatchFn.js";
import {
  renderStatementNotFound,
  renderStatementPage,
} from "../libs/customer-statement.js";
import { getPublicStatementService } from "../services/customer-statement.service.js";

export const publicStatementPageController = tryCatchFn(
  async (req: Request, res: Response) => {
    const customerId = req.params.customerId as string;
    const token = req.params.token as string;
    const statement = await getPublicStatementService(customerId, token);

    res.set("Cache-Control", "no-store");
    res.type("html");
    if (!statement) {
      return res.status(404).send(renderStatementNotFound());
    }
    return res.send(renderStatementPage(statement));
  },
);
