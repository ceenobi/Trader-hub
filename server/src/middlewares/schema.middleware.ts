import { ZodError } from "zod";
import { NextFunction, Request, Response } from "express";
import { logError } from "../config/logger.js";
import { sendErrorResponse } from "../libs/response-handlers.js";

export const validateFormData =
  (schema: any) =>
  (req: Request<any, any, any, any>, res: Response, next: NextFunction) => {
    try {
      const parsedData = schema.parse(req.body);
      req.body = parsedData;
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        const details = error.issues.map((issue) => ({
          message: issue.message,
          path: issue.path.map(String),
        }));
        logError(new Error("Validation failed"), "Form validation failed", {
          details,
        });
        return sendErrorResponse(res, 400, "Validation error", {
          success: false,
          message: "Validation failed",
          details,
        });
      }
      next(error);
    }
  };

/**
 * Validates query-string parameters and replaces req.query with the parsed
 * values. Express 5 exposes query as a getter, so define the parsed value on
 * the request instance instead of assigning to it.
 */
export const validateQuery =
  (schema: any) =>
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = schema.parse(req.query);
      Object.defineProperty(req, "query", {
        value: parsed,
        writable: true,
        configurable: true,
        enumerable: true,
      });
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        const details = error.issues.map((issue) => ({
          message: issue.message,
          path: issue.path.map(String),
        }));
        logError(new Error("Validation failed"), "Query validation failed", {
          details,
        });
        return sendErrorResponse(res, 400, "Validation error", {
          success: false,
          message: "Validation failed",
          details,
        });
      }
      next(error);
    }
  };

/** Validates route parameters, mirroring validateFormData/validateQuery. */
export const validateParams =
  (schema: any) =>
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = schema.parse(req.params);
      Object.defineProperty(req, "params", {
        value: parsed,
        writable: true,
        configurable: true,
        enumerable: true,
      });
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        const details = error.issues.map((issue) => ({
          message: issue.message,
          path: issue.path.map(String),
        }));
        logError(new Error("Validation failed"), "Param validation failed", {
          details,
        });
        return sendErrorResponse(res, 400, "Validation error", {
          success: false,
          message: "Validation failed",
          details,
        });
      }
      next(error);
    }
  };
