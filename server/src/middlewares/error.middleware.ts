import { randomUUID } from "crypto";
import type { NextFunction, Request, Response } from "express";
import pinoHttpModule, { pinoHttp } from "pino-http";
import { env } from "../config/keys.js";
import logger from "../config/logger.js";
import { captureServerException } from "../config/sentry.js";
import { sendErrorResponse } from "../libs/response-handlers.js";

// const pinoHttp = pinoHttpModule.default || pinoHttpModule

//determine if we're in dev mode
const isDev = env.NODE_ENV === "development";
const isProduction = env.NODE_ENV === "production";

// Query values that grant access or identify an account must not reach logs.
// The same applies to bearer tokens carried in a path (public bill, customer
// statement, invite acceptance), which are just as powerful as a query token.
const sanitizeUrl = (url: string | undefined): string | undefined => {
  if (!url) return url;
  return url
    .replace(/(\/pay\/)[^/?#]+/gi, "$1[redacted]")
    .replace(/(\/statement\/[^/?#]+\/)[^/?#]+/gi, "$1[redacted]")
    .replace(/(\/invites\/)[^/?#]+/gi, "$1[redacted]")
    .replace(
      /([?&](?:token|reference|email|otp)=)[^&]*/gi,
      "$1[redacted]",
    );
};

class ErrorResponse extends Error {
  statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.statusCode = statusCode;
    //capture stack trace of where error comes from
    Error.captureStackTrace(this, this.constructor);
  }
}

//middleware for request logging and error handling
export const createExpressLogger = () => {
  return pinoHttp({
    logger,
    //log request id for tracing
    genReqId: () => randomUUID(),
    //custom  serializers for sensitive data
    serializers: {
      req: (req: any) => ({
        method: req.method,
        url: sanitizeUrl(req.url),
        headers: {
          "user-agent": req.headers["user-agent"],
          host: req.headers.host,
        },
        remoteAddress: req.raw.socket?.remoteAddress,
      }),
      res: (res: any) => ({
        statusCode: res.statusCode,
      }),
    },
    // Health checks and static assets would dominate the log; everything
    // else is logged in every environment.
    autoLogging: {
      ignore: (req: any) =>
        req.url === "/health" ||
        req.url?.startsWith("/health/") ||
        req.url?.startsWith("/assets"),
    },
  });
};

//global unhandled errors
export const globalErrorHandlers = (): void => {
  process.on("uncaughtException", (error) => {
    logger.fatal({ err: error }, "Uncaught exception");
    setTimeout(() => process.exit(1), 1000);
  });
  //unhandled promise rejections
  process.on("unhandledRejection", (reason, promise) => {
    logger.error({ reason, promise }, "Uhandled Rejection");
  });
};

export const appErrorHandler = (
  err: Error | ErrorResponse,
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  let error = { ...err } as ErrorResponse;
  error.message = err.message;

  logger.error(err);

  //catch mongoose errors for bad objectId
  if (err.name === "CastError") {
    const message = "Resource not found";
    error = new ErrorResponse(message, 404);
  }
  //mongoose duplicate keys
  if ((err as any).code === 11000) {
    const message = "Duplicate field value entered";
    error = new ErrorResponse(message, 400);
  }

  //mongoose validation error
  if (err.name === "ValidationError") {
    const message = Object.values(
      (err as any).errors.map((val: any) => val.message),
    );
    error = new ErrorResponse(message.join(","), 400);
  }
  // Send the status and message. Unexpected 5xx details stay in the server log
  // so Mongo/Cloudinary/provider internals are never exposed to clients.
  const statusCode = (error as ErrorResponse).statusCode || 500;
  // Only server faults are worth an error report; 4xx are expected outcomes.
  if (statusCode >= 500) captureServerException(err);
  const clientMessage =
    statusCode >= 500 && isProduction
      ? "Something went wrong. Please try again later."
      : error.message;
  sendErrorResponse(res, statusCode, clientMessage);
};

//404 not found route handler
export const notFoundRoutes = (req: Request, res: Response) => {
  sendErrorResponse(
    res,
    404,
    `Cannot find route - ${req.originalUrl} on this server. Please check the url and try again`,
  );
};
