// import path from "node:path";
import cors from "cors";
import express, { type NextFunction, Response, Request } from "express";
import compression from "compression";
import helmet from "helmet";
import type {} from "./types/express.js";
import { env } from "./config/keys.js";
import { createSessionMiddleware } from "./config/session.js";
import {
  appErrorHandler,
  createExpressLogger,
  notFoundRoutes,
  globalErrorHandlers,
} from "./middlewares/error.middleware.js";
import { compressionOptions, helmetOptions } from "./libs/options.js";
import { globalLimiter } from "./middlewares/ratelimit.middleware.js";
import {
  requireTenant,
  requireVerifiedEmail,
  verifySession,
} from "./middlewares/auth.middleware.js";
import emailRoutes from "./routes/email.routes.js";
import cronRoutes from "./routes/cron.routes.js";
import lowStockCronRoutes from "./routes/lowstock-cron.routes.js";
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
import invoiceRoutes from "./routes/invoice.routes.js";
import publicInvoiceRoutes from "./routes/public-invoice.routes.js";
import { paystackWebhookController } from "./controllers/subscription.controller.js";

declare global {
  namespace Express {
    interface Request {
      requestTime?: string;
      rawBody?: Buffer;
    }
  }
}

const app = express();
// Trust exactly one reverse-proxy hop so req.ip is the client address (rate
// limiting) and req.secure reflects X-Forwarded-Proto. Trusting every hop would
// let clients spoof X-Forwarded-For.
app.set("trust proxy", 1);

//set up global error handler - (node process level)
globalErrorHandlers();

// Cron routes (before other middleware)
app.use("/cron-email", emailRoutes);
app.use("/cron-subscriptions", cronRoutes);
app.use("/cron-uploads", uploadCronRoutes);
app.use("/cron-low-stock", lowStockCronRoutes);

//cors configuration
const allowedOrigins: string[] = [env.CLIENT_URL].filter(Boolean) as string[];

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

//health check - no logs, session, or rate limiter required
app.use("/health", (req: Request, res: Response) => {
  res.status(200).json({
    status: "success",
    message: "Server is running",
    environment: env.NODE_ENV,
    timestamp: req.requestTime,
    uptime: process.uptime(),
  });
});

app.use(createExpressLogger());
app.use(cors(corsOptions));
app.use(helmet(helmetOptions));

app.use(createSessionMiddleware());
// Rate-limit API traffic only
app.use("/v1", globalLimiter);

// Up to 5 images, each up to 5 MB, arrive as base64 (~35 MB worst case).
// Authenticate first so anonymous requests cannot force 40 MB JSON parsing.
app.use("/v1/upload", verifySession, requireVerifiedEmail, requireTenant);
app.use("/v1/upload", express.json({ limit: "40mb" }));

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
app.use("/v1/invoices", invoiceRoutes);
app.use("/pay", publicInvoiceRoutes);
app.post("/webhooks/paystack", paystackWebhookController);

//handle 404 and global app error
app.use(notFoundRoutes);
app.use(appErrorHandler);

export default app;
