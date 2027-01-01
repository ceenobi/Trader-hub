// Sentry must initialise before Express is imported: the Express integration
// hooks the router at module load, so a later init silently loses route names
// and per-middleware spans. Keep this the first import in the file.
import "./config/sentry.js";
// import path from "node:path";
import cors from "cors";
import express, { type NextFunction, Response, Request } from "express";
import compression from "compression";
import helmet from "helmet";
import mongoose from "mongoose";
import type {} from "./types/express.js";
import { env } from "./config/keys.js";
import {
  appErrorHandler,
  createExpressLogger,
  notFoundRoutes,
  globalErrorHandlers,
} from "./middlewares/error.middleware.js";
import { compressionOptions, helmetOptions } from "./libs/options.js";
import { globalLimiter } from "./middlewares/ratelimit.middleware.js";
import {
  attachAuthSession,
  requireTenant,
  requireVerifiedEmail,
  verifySession,
} from "./middlewares/auth.middleware.js";
import emailRoutes from "./routes/email.routes.js";
import cronRoutes from "./routes/cron.routes.js";
import lowStockCronRoutes from "./routes/lowstock-cron.routes.js";
import notificationCronRoutes from "./routes/notification-cron.routes.js";
import authRoutes from "./routes/auth.routes.js";
import storeRoutes from "./routes/store.routes.js";
import productRoutes from "./routes/product.routes.js";
import stockTransferRoutes from "./routes/stock-transfer.routes.js";
import uploadRoutes from "./routes/upload.routes.js";
import uploadCronRoutes from "./routes/upload-cron.routes.js";
import subscriptionRoutes from "./routes/subscription.routes.js";
import tenantRoutes from "./routes/tenant.routes.js";
import inviteRoutes from "./routes/invite.routes.js";
import customerRoutes from "./routes/customer.routes.js";
import supplierRoutes from "./routes/supplier.routes.js";
import purchaseOrderRoutes from "./routes/purchase-order.routes.js";
import invoiceRoutes from "./routes/invoice.routes.js";
import paymentRoutes from "./routes/payment.routes.js";
import notificationRoutes from "./routes/notification.routes.js";
import reportRoutes from "./routes/report.routes.js";
import auditRoutes from "./routes/audit.routes.js";
import adminRoutes from "./routes/admin.routes.js";
import legalRoutes from "./routes/legal.routes.js";
import aiRoutes from "./routes/ai.routes.js";
import publicInvoiceRoutes from "./routes/public-invoice.routes.js";
import publicStatementRoutes from "./routes/public-statement.routes.js";
import workflowRoutes from "./workflows/routes.js";
import { isWorkflowConfigured } from "./workflows/client.js";
import { paystackWebhookController } from "./controllers/subscription.controller.js";
import { toNodeHandler } from "better-auth/node";
import { auth } from "./config/auth.js";
import { createBetaAgreementAuthGuard } from "./middlewares/beta-agreement-auth.middleware.js";

declare global {
  namespace Express {
    interface Request {
      requestTime?: string;
      rawBody?: Buffer;
    }
  }
}

const app = express();
// Trust exactly one reverse-proxy hop so req.secure reflects
// X-Forwarded-Proto and req.ip is the rightmost forwarded hop. Note that the
// rightmost hop is NOT the client on Render's chain - anything that needs the
// client address (rate limits, audit rows) uses libs/client-ip.ts, which reads
// the edge-set header. Trusting every hop would let clients spoof
// X-Forwarded-For.
app.set("trust proxy", 1);

//set up global error handler - (node process level)
globalErrorHandlers();

// Cron routes (before other middleware)
app.use("/cron-email", emailRoutes);
app.use("/cron-subscriptions", cronRoutes);
app.use("/cron-uploads", uploadCronRoutes);
app.use("/cron-low-stock", lowStockCronRoutes);
app.use("/cron-notifications", notificationCronRoutes);

//cors configuration
// The API also serves pages (the public invoice page) that post back to
// itself, so its own origin must be allowed alongside the SPA.
const allowedOrigins: string[] = [
  env.CLIENT_URL,
  env.PUBLIC_API_URL,
  env.SERVER_URL,
  // Extra origins (e.g. a local Vite server testing against this API).
  ...(env.ALLOWED_ORIGINS ? env.ALLOWED_ORIGINS.split(",") : []),
]
  .filter(Boolean)
  .map((origin) => origin.replace(/\/$/, ""));

// Local dev origins for the Vite client. Never allow them in production.
if (env.NODE_ENV !== "production") {
  allowedOrigins.push("https://localhost:5173", "http://127.0.0.1:5174");
  allowedOrigins.push("https://localhost:5175", "http://127.0.0.1:5176");
}

const corsOptions: cors.CorsOptions = {
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.indexOf(origin) !== -1) {
      callback(null, true);
    } else {
      callback(new Error("Not allowed by CORS"));
    }
  },
  credentials: true,
  methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
  optionsSuccessStatus: 200,
  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "Access-Control-Allow-Origin",
    "Access-Control-Allow-Credentials",
  ],
  exposedHeaders: [
    "Content-Range",
    "X-Content-Range",
    "X-refresh-token",
    "set-cookie",
  ],
};

app.use((req: Request, res: Response, next: NextFunction) => {
  req.requestTime = new Date().toISOString();
  next();
});

// API root: root probes from Render, uptime monitors or visitors should get a
// simple 200 instead of the logged 404. Health checks stay on /health.
app.get("/", (_req: Request, res: Response) => {
  res.status(200).json({
    status: "success",
    message: "Ownashop API",
  });
});

//health check - no logs, session, or rate limiter required
app.get("/health", (req: Request, res: Response) => {
  // Liveness only: is the process answering? Render uses this to decide
  // whether to restart the service, so it must not fail on a database blip.
  res.status(200).json({
    status: "success",
    message: "Server is running",
    environment: env.NODE_ENV,
    timestamp: req.requestTime,
    uptime: process.uptime(),
  });
});

// Readiness: can this instance actually serve requests? Uptime monitors should
// watch this one, because a process that answers while MongoDB is gone is
// "up" in the worst way. 503 makes a monitor alert; /health would not.
app.get("/health/ready", (req: Request, res: Response) => {
  const databaseConnected = mongoose.connection.readyState === 1;
  res.status(databaseConnected ? 200 : 503).json({
    status: databaseConnected ? "success" : "error",
    message: databaseConnected
      ? "Server and database are ready"
      : "Database is not connected",
    database: databaseConnected ? "connected" : "disconnected",
    timestamp: req.requestTime,
  });
});

app.use(createExpressLogger());
app.use(cors(corsOptions));
app.use(helmet(helmetOptions));

// Better Auth reads the raw request stream, so its handler must run before
// express.json(). It also brings its own rate limiting for auth endpoints.
// The guard closes direct account-creation/social routes while the beta gate
// is active and permanently blocks Better Auth's unused organization plugin
// HTTP endpoints. Internal `auth.api.*` calls do not pass through this guard.
app.use(createBetaAgreementAuthGuard());
app.all("/api/auth/{*any}", toNodeHandler(auth));

// Rate-limit API traffic only. The session is resolved first so the limiter
// keys by user (falling back to IP for anonymous requests).
app.use("/v1", attachAuthSession, globalLimiter);

// Up to 5 images, each up to 5 MB, arrive as base64 (~35 MB worst case).
// Authenticate first so anonymous requests cannot force 40 MB JSON parsing.
app.use("/v1/upload", verifySession, requireVerifiedEmail, requireTenant);
app.use("/v1/upload", express.json({ limit: "40mb" }));

// An order photo is a single downscaled data URL (capped at 3 MB of text by
// validation); a voice note can be larger. Same rule: authenticate before
// parsing the larger body.
app.use(
  "/v1/ai/order-draft/photo",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  express.json({ limit: "4mb" }),
);
app.use(
  "/v1/ai/order-draft/voice",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  express.json({ limit: "6mb" }),
);
app.use(
  "/v1/ai/purchase-receipt-draft",
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  express.json({ limit: "4mb" }),
);

app.use(
  express.json({
    limit: "1mb",
    verify: (req, _res, buffer) => {
      const request = req as Request;
      if (request.originalUrl.split("?")[0] === "/webhooks/paystack") {
        request.rawBody = Buffer.from(buffer);
      }
    },
  }),
);
app.use(express.urlencoded({ extended: true, limit: "1mb" }));
app.use(compression(compressionOptions));
app.disable("x-powered-by");

// API routes
app.use("/v1/auth", authRoutes);
app.use("/v1/stores", storeRoutes);
app.use("/v1/products", productRoutes);
app.use("/v1/transfers", stockTransferRoutes);
app.use("/v1/upload", uploadRoutes);
app.use("/v1/subscriptions", subscriptionRoutes);
app.use("/v1/tenant", tenantRoutes);
app.use("/v1/invites", inviteRoutes);
app.use("/v1/customers", customerRoutes);
app.use("/v1/suppliers", supplierRoutes);
app.use("/v1/purchase-orders", purchaseOrderRoutes);
app.use("/v1/invoices", invoiceRoutes);
app.use("/v1/payments", paymentRoutes);
app.use("/v1/notifications", notificationRoutes);
app.use("/v1/reports", reportRoutes);
app.use("/v1/audit", auditRoutes);
app.use("/v1/ai", aiRoutes);
app.use("/v1/admin", adminRoutes);
app.use("/v1/legal", legalRoutes);
app.use("/pay", publicInvoiceRoutes);
app.use("/statement", publicStatementRoutes);
app.use(
  "/workflows",
  (req, res, next) => {
    if (!isWorkflowConfigured()) {
      return res.status(503).json({
        success: false,
        message: "Workflows are not configured on this server.",
      });
    }
    next();
  },
  workflowRoutes,
);
app.post("/webhooks/paystack", paystackWebhookController);

//handle 404 and global app error
app.use(notFoundRoutes);
app.use(appErrorHandler);

export default app;
