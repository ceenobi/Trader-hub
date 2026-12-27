import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { randomBytes } from "node:crypto";
import { Types } from "mongoose";
import { initAuthIndexes, initTestModels } from "./test-db.js";

export type HttpResult = {
  status: number;
  headers: Headers;
  text: string;
  json: any;
};

export type RequestOptions = {
  method?: string;
  body?: unknown;
  cookie?: string;
  headers?: Record<string, string>;
};

/**
 * Boots the real Express app on an ephemeral port so tests exercise the whole
 * request pipeline - middleware, validation, controllers, and services.
 * Must be imported dynamically after `connectTestDb()` (config/keys caches
 * env at import time).
 */
export const startTestServer = async (): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> => {
  const { default: app } = await import("../app.js");
  // Importing the app registers every model. Let Mongoose and Better Auth
  // finish their collection/index builds before requests can open an auth
  // transaction on the fresh test DB.
  await initTestModels();
  await initAuthIndexes();
  const server = await new Promise<Server>((resolve) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
  });
  const address = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
};

export const request = async (
  baseUrl: string,
  path: string,
  options: RequestOptions = {},
): Promise<HttpResult> => {
  const { method = "GET", body, cookie, headers = {} } = options;
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(cookie && { cookie }),
      ...(body !== undefined && { "content-type": "application/json" }),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return {
    status: response.status,
    headers: response.headers,
    text,
    json,
  };
};

export type TestActor = {
  userId: string;
  tenantId: string;
  email: string;
  password: string;
  cookie: string;
  request: (path: string, options?: Omit<RequestOptions, "cookie">) => Promise<HttpResult>;
};

const initAuthCollections = async () => {
  // Register the auth-adjacent models and auth config, then wait for every
  // Mongoose model and Better Auth field index so no background build can
  // invalidate a sign-up transaction.
  await Promise.all([
    import("../config/auth.js"),
    import("../models/audit-log.model.js"),
    import("../models/member.model.js"),
    import("../models/auth-user.model.js"),
    import("../models/tenant.model.js"),
  ]);
  await initTestModels();
  await initAuthIndexes();
};

const uniquePhone = () =>
  `+234${Math.floor(100_000_0000 + Math.random() * 8_999_999_999)}`.slice(0, 14);

/**
 * Creates a real Better Auth account, a membership in a fresh tenant, and a
 * signed-in session cookie. Matches the row shapes production writes.
 */
export const createTestActor = async ({
  role = "owner",
  isOnboarded = false,
  name = "Test Owner",
  email,
  phone,
  tenantName = "Test Business",
}: {
  role?: "owner" | "manager" | "staff";
  isOnboarded?: boolean;
  name?: string;
  email?: string;
  phone?: string;
  tenantName?: string;
} = {}): Promise<TestActor> => {
  await initAuthCollections();
  const [{ auth, authDb }, { default: authUserModel }, { default: tenantModel }] =
    await Promise.all([
      import("../config/auth.js"),
      import("../models/auth-user.model.js"),
      import("../models/tenant.model.js"),
    ]);

  const password = "StrongPass123!";
  const resolvedEmail =
    email ?? `http-${randomBytes(6).toString("hex")}@example.com`;
  const resolvedPhone = phone ?? uniquePhone();

  const signUp = await auth.api.signUpEmail({
    body: { name, email: resolvedEmail, password, phone: resolvedPhone },
  });
  const userId = signUp.user.id;
  const userObjectId = new Types.ObjectId(userId);
  const tenantId = new Types.ObjectId();

  if (isOnboarded) {
    await authUserModel.updateOne(
      { _id: userObjectId },
      { $set: { isOnboarded: true } },
    );
  }
  // Test actors represent accounts that have already verified their inbox, so
  // verified-only routes (account export, writes) are reachable.
  await authUserModel.updateOne(
    { _id: userObjectId },
    { $set: { emailVerified: true } },
  );

  await authDb.collection("organization").insertOne({
    _id: tenantId,
    name: tenantName,
    slug: `${tenantName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${randomBytes(3).toString("hex")}`,
    createdAt: new Date(),
  });
  await authDb.collection("member").insertOne({
    _id: new Types.ObjectId(),
    organizationId: tenantId,
    userId: userObjectId,
    role,
    status: "active",
    createdAt: new Date(),
  });
  await tenantModel.create({
    _id: tenantId,
    name: tenantName,
    owner: userObjectId,
  });

  const signIn = await auth.api.signInEmail({
    body: { email: resolvedEmail, password },
    asResponse: true,
    headers: new Headers({
      "cf-connecting-ip": "198.51.100.20",
      "user-agent": "http-test-harness",
    }),
  });
  if (!signIn.ok) {
    throw new Error(`test actor sign-in failed with ${signIn.status}`);
  }
  const cookie = signIn.headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0])
    .join("; ");

  return {
    userId,
    tenantId: tenantId.toString(),
    email: resolvedEmail,
    password,
    cookie,
    request: (path, options = {}) =>
      request(baseUrlHolder.baseUrl, path, { ...options, cookie }),
  };
};

export type TestStaffActor = TestActor & {
  role: "admin" | "super_admin";
};

/**
 * Creates a platform staff account with no membership or tenant rows, matching
 * what `npm run admin:grant` produces. The session cookie is minted before
 * `twoFactorEnabled` is raised so tests can exercise both the gate (2FA off)
 * and an enrolled staff member (2FA on) without a live TOTP challenge.
 */
export const createTestStaffActor = async ({
  role = "admin",
  twoFactorEnabled = true,
  name = "Test Staff",
  email,
}: {
  role?: "admin" | "super_admin";
  twoFactorEnabled?: boolean;
  name?: string;
  email?: string;
} = {}): Promise<TestStaffActor> => {
  await initAuthCollections();
  const [{ auth }, { default: authUserModel }] = await Promise.all([
    import("../config/auth.js"),
    import("../models/auth-user.model.js"),
  ]);

  const password = "StrongPass123!";
  const resolvedEmail =
    email ?? `staff-${randomBytes(6).toString("hex")}@ownashop.example`;
  const signUp = await auth.api.signUpEmail({
    body: {
      name,
      email: resolvedEmail,
      password,
      phone: uniquePhone(),
    },
  });
  const userId = signUp.user.id;
  const userObjectId = new Types.ObjectId(userId);

  await authUserModel.updateOne(
    { _id: userObjectId },
    {
      $set: {
        role,
        emailVerified: true,
        isOnboarded: false,
        twoFactorEnabled: false,
      },
    },
  );

  const signIn = await auth.api.signInEmail({
    body: { email: resolvedEmail, password },
    asResponse: true,
    headers: new Headers({
      "cf-connecting-ip": "198.51.100.21",
      "user-agent": "http-test-harness",
    }),
  });
  if (!signIn.ok) {
    throw new Error(`test staff sign-in failed with ${signIn.status}`);
  }
  const cookie = signIn.headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0])
    .join("; ");

  if (twoFactorEnabled) {
    await authUserModel.updateOne(
      { _id: userObjectId },
      { $set: { twoFactorEnabled: true } },
    );
  }

  return {
    userId,
    tenantId: "",
    email: resolvedEmail,
    password,
    cookie,
    role,
    request: (path, options = {}) =>
      request(baseUrlHolder.baseUrl, path, { ...options, cookie }),
  };
};

/**
 * Moves an existing signed-in actor into another tenant with a team role.
 * Updates both the membership row and the Better Auth session's active
 * organization so tenant-scoped middleware resolves the new business.
 */
export const moveActorToTenant = async (
  actor: TestActor,
  tenantId: string,
  role: "owner" | "manager" | "staff",
  storeIds?: string[],
): Promise<void> => {
  const [{ default: memberModel }, { authDb }] = await Promise.all([
    import("../models/member.model.js"),
    import("../config/auth.js"),
  ]);
  const userObjectId = new Types.ObjectId(actor.userId);
  await memberModel.updateOne(
    { userId: userObjectId },
    {
      $set: {
        organizationId: new Types.ObjectId(tenantId),
        role,
        status: "active",
        ...(storeIds !== undefined && {
          storeIds: storeIds.map((id) => new Types.ObjectId(id)),
        }),
      },
    },
  );
  await authDb.collection("session").updateMany(
    {
      $or: [{ userId: actor.userId }, { userId: userObjectId }],
    },
    { $set: { activeOrganizationId: tenantId } },
  );
};

/** Set by tests so actor.request can bind the running server URL. */
export const baseUrlHolder: { baseUrl: string } = { baseUrl: "" };

export const withServer = async <T>(
  fn: (baseUrl: string) => Promise<T>,
): Promise<T> => {
  const server = await startTestServer();
  baseUrlHolder.baseUrl = server.baseUrl;
  try {
    return await fn(server.baseUrl);
  } finally {
    await server.close();
  }
};
