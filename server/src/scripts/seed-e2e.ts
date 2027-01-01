import "dotenv/config";
import fs from "node:fs";
import { Types } from "mongoose";
import { connectToDB } from "../config/database.js";
import { auth, authDb } from "../config/auth.js";
import authUserModel from "../models/auth-user.model.js";
import tenantModel from "../models/tenant.model.js";
import subscriptionModel from "../models/subscription.model.js";

/**
 * Seeds the data the Playwright smoke tests rely on and writes
 * `client/.e2e-seed.json` with the credentials and invoice link.
 *
 * Run from `server/` with the API already listening:
 *   yarn tsx src/scripts/seed-e2e.ts
 * It is idempotent: a repeat run reuses the owner, store, product and customer
 * and adds one more invoice.
 */

const EMAIL = process.env.E2E_EMAIL ?? "e2e.owner@ownashop.test";
const PASSWORD = process.env.E2E_PASSWORD ?? "StrongPass123!";
const API = process.env.E2E_API_URL ?? `http://localhost:${process.env.PORT ?? 3800}`;
const SEED_FILE = new URL("../../../client/.e2e-seed.json", import.meta.url);

const request = async (
  path: string,
  { method = "GET", body, cookie }: { method?: string; body?: unknown; cookie: string },
) => {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      cookie,
      ...(body !== undefined && { "content-type": "application/json" }),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${method} ${path} failed ${response.status}: ${text}`);
  }
  return text ? JSON.parse(text) : null;
};

const run = async () => {
  await connectToDB();

  let user = await authDb.collection("user").findOne({ email: EMAIL });
  if (!user) {
    const signUp = await auth.api.signUpEmail({
      body: {
        name: "E2E Owner",
        email: EMAIL,
        password: PASSWORD,
        phone: `+2348${String(Date.now()).slice(-9)}`,
      },
    });
    user = await authDb.collection("user").findOne({ _id: new Types.ObjectId(signUp.user.id) });
  }
  if (!user) throw new Error("could not create the e2e owner");

  const userId = user._id as Types.ObjectId;
  await authUserModel.updateOne(
    { _id: userId },
    { $set: { emailVerified: true, isOnboarded: true } },
  );

  let member = await authDb.collection("member").findOne({ userId });
  if (!member) {
    const tenantId = new Types.ObjectId();
    await authDb.collection("organization").insertOne({
      _id: tenantId,
      name: "E2E Textiles",
      slug: `e2e-textiles-${tenantId.toString().slice(-6)}`,
      createdAt: new Date(),
    });
    await authDb.collection("member").insertOne({
      _id: new Types.ObjectId(),
      organizationId: tenantId,
      userId,
      role: "owner",
      status: "active",
      createdAt: new Date(),
    });
    await tenantModel.create({ _id: tenantId, name: "E2E Textiles", owner: userId });
    member = await authDb.collection("member").findOne({ userId });
  }
  if (!member) throw new Error("could not create the e2e membership");
  const tenantId = member.organizationId as Types.ObjectId;

  // A live trial keeps subscription-gated writes open for repeat runs.
  await subscriptionModel.updateOne(
    { tenant: tenantId },
    {
      $set: {
        provider: "seed",
        planId: "monthly",
        status: "trialing",
        providerSubscriptionCode: `seed-${tenantId.toString()}`,
        trialStartedAt: new Date(),
        trialEndsAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        willRenew: true,
      },
    },
    { upsert: true },
  );

  const signIn = await auth.api.signInEmail({
    body: { email: EMAIL, password: PASSWORD },
    asResponse: true,
  });
  if (!signIn.ok) throw new Error(`e2e owner sign-in failed with ${signIn.status}`);
  const cookie = signIn.headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0])
    .join("; ");

  const stores = (await request("/v1/stores", { cookie })).body ?? [];
  const storeLocation = stores[0]?.store?.location ?? "E2E Shop";
  const storeId =
    stores[0]?._id ??
    (
      await request("/v1/stores", {
        method: "POST",
        cookie,
        body: {
          businessName: "E2E Textiles",
          category: ["fabrics"],
          address: "1 E2E Road, Lagos",
          store: { shop: "shop", location: "E2E Shop", landmark: "Near the roundabout" },
          lowStockThreshold: 10,
          leadTimeDays: 3,
        },
      })
    ).body._id;

  const products = (await request("/v1/products?limit=50", { cookie })).body.items ?? [];
  const productName = products[0]?.name ?? "E2E Ankara";
  const productId =
    products[0]?._id ??
    (
      await request("/v1/products", {
        method: "POST",
        cookie,
        body: {
          name: "E2E Ankara",
          category: "fabrics",
          sellingUnit: "bundle",
          prices: { retailPriceKobo: 1800000 },
          costPriceKobo: 1100000,
          stockByLocation: [{ storeId, quantity: 20 }],
        },
      })
    ).body._id;

  const customers = (await request("/v1/customers?limit=50", { cookie })).body.items ?? [];
  const customerId =
    customers[0]?._id ??
    (
      await request("/v1/customers", {
        method: "POST",
        cookie,
        body: { name: "E2E Customer", phone: "+2348011122233" },
      })
    ).body._id;
  const customerName = customers[0]?.name ?? "E2E Customer";

  // Top up stock so repeat smoke runs keep enough units to create invoices
  // and to resolve an offline stock conflict down to one unit.
  await request(`/v1/products/${productId}`, {
    method: "PATCH",
    cookie,
    body: {
      stockByLocation: [{ storeId, quantity: 50 }],
    },
  });

  const invoice = await request("/v1/invoices", {
    method: "POST",
    cookie,
    body: {
      customerId,
      storeId,
      items: [{ productId, quantity: 2, unitPriceKobo: 1800000 }],
      carryPreviousBalance: false,
      overrideCreditLimit: false,
    },
  });
  const invoiceBody = invoice.body;

  await request(`/v1/invoices/${invoiceBody.invoice._id}/payments`, {
    method: "POST",
    cookie,
    body: { amountKobo: 1000000, method: "cash", note: "E2E part payment" },
  });

  const seed = {
    email: EMAIL,
    password: PASSWORD,
    tenantId: tenantId.toString(),
    invoiceId: invoiceBody.invoice._id,
    invoiceNumber: invoiceBody.invoice.number,
    customerName,
    productName,
    storeLocation,
    apiOrigin: API,
    payPath: `/pay/${invoiceBody.token}`,
  };
  fs.writeFileSync(SEED_FILE, JSON.stringify(seed, null, 2));
  console.log("e2e seed ready:", {
    email: seed.email,
    invoiceNumber: seed.invoiceNumber,
    payPath: seed.payPath,
    file: SEED_FILE.pathname,
  });

  const mongoose = (await import("mongoose")).default;
  await mongoose.disconnect();
};

await run();
process.exit(0);
