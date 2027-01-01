import { z } from "zod";
import {
  DEFAULT_PRODUCT_PAGE_SIZE,
  MAX_PRODUCT_IMAGES,
  MAX_PRODUCT_PAGE_SIZE,
  MAX_PRODUCT_PRICE_KOBO,
  MAX_PRODUCT_PRICE_BREAKS,
  PRODUCT_SELLING_UNITS,
  PRODUCT_SORT_FIELDS,
  PRODUCT_STOCK_FILTERS,
  PRODUCT_UPLOAD_FOLDER,
  PRODUCT_STOCK_CONDITIONS,
  MAX_PRODUCT_VARIANTS,
  MAX_VARIANT_AXES,
  MAX_VARIANT_VALUES_PER_AXIS,
  STOCK_ADJUSTMENT_REASONS,
  STOCK_TRANSFER_CARRIERS,
} from "../types/product.js";
import {
  CATEGORY_TYPES,
  DEFAULT_LEAD_TIME_DAYS,
  DEFAULT_LOW_STOCK_THRESHOLD,
  MAX_LEAD_TIME_DAYS,
  MAX_LOW_STOCK_THRESHOLD,
  STORE_TYPES,
} from "../types/store.js";
import { BILLING_PLAN_IDS, SUBSCRIPTION_STATUSES } from "../types/subscription.js";
import { WEBHOOK_OUTCOMES } from "../types/webhook.js";
import { INVITABLE_TENANT_ROLES } from "../types/tenant.js";
import {
  CUSTOMER_PRICE_PROFILES,
} from "../types/customer.js";
import {
  MAX_PURCHASE_ORDER_LINES,
  MAX_PURCHASE_ORDER_QUANTITY,
  PURCHASE_ORDER_STATUSES,
  SUPPLIER_STATUS_FILTERS,
} from "../types/purchase-order.js";
import { INVOICE_STATUSES, PAYMENT_METHODS, PAYMENT_STATUSES, REFUND_METHODS } from "../types/invoice.js";
import { NOTIFICATION_CATEGORIES } from "./notification-types.js";
import { PAYMENT_RANGES } from "./payment-metrics.js";
import { VERIFICATION_ID_TYPES } from "./kyc.js";
import { AUDIT_ACTIONS, AUDIT_GROUP_IDS } from "../types/audit.js";
import { STAFF_ROLES } from "../types/auth.js";

export const subscriptionCheckoutSchema = z.strictObject({
  planId: z.enum(BILLING_PLAN_IDS, {
    message: "Choose a valid subscription plan.",
  }),
  // Relative path to return to after checkout (never an open redirect).
  returnTo: z
    .string()
    .trim()
    .max(200)
    .regex(/^\/(?!\/)/, { message: "Return path must be a relative path" })
    .optional(),
});

export const leadTimeDaysField = z
  .number({ message: "Enter a valid restock lead time" })
  .int({ message: "Restock lead time must be a whole number of days" })
  .min(1, { message: "Restock lead time must be at least 1 day" })
  .max(MAX_LEAD_TIME_DAYS, { message: "Restock lead time is too long" })
  .default(DEFAULT_LEAD_TIME_DAYS);

export const createStoreSchema = z.strictObject({
  businessName: z
    .string({ message: "Business name is required" })
    .trim()
    .min(2, { message: "Business name must be at least 2 characters" })
    .max(120, { message: "Business name must be at most 120 characters" }),
  category: z
    .array(z.enum(CATEGORY_TYPES))
    .min(1, { message: "Select at least one valid business category" }),
  address: z
    .string({ message: "Address is required" })
    .trim()
    .min(3, { message: "Address must be at least 3 characters" })
    .max(250, { message: "Address must be at most 250 characters" }),
  store: z.strictObject({
    shop: z.enum(STORE_TYPES, {
      message: "Select shop or warehouse",
    }),
    location: z
      .string({ message: "Location is required" })
      .trim()
      .min(2, { message: "Location must be at least 2 characters" })
      .max(120, { message: "Location must be at most 120 characters" }),
    landmark: z
      .string({ message: "Landmark is required" })
      .trim()
      .min(2, { message: "Landmark must be at least 2 characters" })
      .max(120, { message: "Landmark must be at most 120 characters" }),
  }),
  lowStockThreshold: z
    .number({ message: "Enter a valid low-stock threshold" })
    .int({ message: "Low-stock threshold must be a whole number" })
    .min(0, { message: "Low-stock threshold cannot be negative" })
    .max(MAX_LOW_STOCK_THRESHOLD, {
      message: "Low-stock threshold is too large",
    })
    .default(DEFAULT_LOW_STOCK_THRESHOLD),
  leadTimeDays: leadTimeDaysField,
});
export const storeIdParamSchema = z.strictObject({
  storeId: z
    .string()
    .regex(/^[a-f\d]{24}$/i, { message: "Invalid location" }),
});

export const listStoresQuerySchema = z.strictObject({
  archived: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
});

export const archiveStoreSchema = z.strictObject({
  archived: z.boolean({ message: "Choose whether to archive the location" }),
});

export const adjustStockSchema = z.strictObject({
  productId: z
    .string()
    .regex(/^[a-f\d]{24}$/i, { message: "Invalid product" }),
  variantKey: z.string().trim().min(1).max(200).optional(),
  newQuantity: z
    .number({ message: "Enter the counted quantity" })
    .int({ message: "Quantity must be a whole number" })
    .min(0, { message: "Quantity cannot be negative" })
    .max(1_000_000_000, { message: "Quantity is too large" }),
  reason: z.enum(STOCK_ADJUSTMENT_REASONS),
  note: z.string().trim().max(280).optional(),
});

export const stocktakeSchema = z.strictObject({
  items: z
    .array(
      z.strictObject({
        productId: z
          .string()
          .regex(/^[a-f\d]{24}$/i, { message: "Invalid product" }),
        variantKey: z.string().trim().min(1).max(200).optional(),
        countedQuantity: z
          .number({ message: "Enter the counted quantity" })
          .int({ message: "Quantity must be a whole number" })
          .min(0, { message: "Quantity cannot be negative" })
          .max(1_000_000_000, { message: "Quantity is too large" }),
      }),
    )
    .min(1, { message: "Count at least one product." })
    .max(200, { message: "Count at most 200 rows at a time." }),
});

export const activityLimitQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

export const notificationInboxQuerySchema = z.strictObject({
  unread: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const notificationIdParamSchema = z.strictObject({
  notificationId: z
    .string()
    .regex(/^[a-f\d]{24}$/i, { message: "Invalid notification" }),
});

export const notificationPreferencesSchema = z.strictObject({
  mutedCategories: z
    .array(z.enum(NOTIFICATION_CATEGORIES), {
      message: "Choose valid notification types",
    })
    .max(NOTIFICATION_CATEGORIES.length),
});

const emptyToUndefined = (value: unknown) =>
  value === "" || value === null ? undefined : value;

const optionalEmailSchema = z.preprocess(
  emptyToUndefined,
  z
    .string({ message: "Enter a valid email" })
    .trim()
    .toLowerCase()
    .email({ message: "Enter a valid email" })
    .max(160)
    .optional(),
);

const creditLimitSchema = z.preprocess(
  emptyToUndefined,
  z
    .number({ message: "Enter a valid credit limit" })
    .int({ message: "Credit limit must be a whole number" })
    .min(0, { message: "Credit limit cannot be negative" })
    .max(1_000_000_000_000, { message: "Credit limit is too large" })
    .nullable()
    .optional(),
);

export const createCustomerSchema = z.strictObject({
  name: z
    .string({ message: "Customer name is required" })
    .trim()
    .min(2, { message: "Customer name must be at least 2 characters" })
    .max(120, { message: "Customer name must be at most 120 characters" }),
  phone: z
    .string({ message: "Phone number is required" })
    .trim()
    .min(7, { message: "Enter a valid phone number" })
    .max(30, { message: "Phone number is too long" }),
  email: optionalEmailSchema,
  notes: z.string().trim().max(500).optional(),
  priceProfile: z.enum(CUSTOMER_PRICE_PROFILES).default("retail"),
  creditLimitKobo: creditLimitSchema,
});

export const updateCustomerSchema = createCustomerSchema
  .extend({ priceProfile: z.enum(CUSTOMER_PRICE_PROFILES).optional() })
  .partial()
  .extend({ isActive: z.boolean().optional() })
  .refine((body) => Object.keys(body).length > 0, {
    message: "Provide at least one field to update.",
  });

export const customerIdParamSchema = z.strictObject({
  customerId: z
    .string()
    .regex(/^[a-f\d]{24}$/i, { message: "Invalid customer" }),
});

export const listCustomersQuerySchema = z.strictObject({
  search: z.string().trim().max(120).optional(),
  profile: z.enum(CUSTOMER_PRICE_PROFILES).optional(),
  balance: z.enum(["all", "owing", "settled"]).default("all"),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const createSupplierSchema = z.strictObject({
  name: z
    .string({ message: "Supplier name is required" })
    .trim()
    .min(2, { message: "Supplier name must be at least 2 characters" })
    .max(120, { message: "Supplier name must be at most 120 characters" }),
  phone: z
    .string({ message: "Phone number is required" })
    .trim()
    .min(7, { message: "Enter a valid phone number" })
    .max(30, { message: "Phone number is too long" }),
  email: optionalEmailSchema,
  address: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(500).optional(),
});

export const updateSupplierSchema = createSupplierSchema
  .partial()
  .extend({ isActive: z.boolean().optional() })
  .refine((body) => Object.keys(body).length > 0, {
    message: "Provide at least one field to update.",
  });

export const supplierIdParamSchema = z.strictObject({
  supplierId: z
    .string()
    .regex(/^[a-f\d]{24}$/i, { message: "Invalid supplier" }),
});

export const listSuppliersQuerySchema = z.strictObject({
  search: z.string().trim().max(120).optional(),
  status: z.enum(SUPPLIER_STATUS_FILTERS).default("all"),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const purchaseOrderItemSchema = z.strictObject({
  productId: z
    .string({ message: "Choose a product" })
    .regex(/^[a-f\d]{24}$/i, { message: "Invalid product" }),
  variantKey: z.string().trim().min(1).max(200).optional(),
  quantity: z
    .number({ message: "Enter a quantity" })
    .int({ message: "Quantity must be a whole number" })
    .min(1, { message: "Quantity must be at least 1" })
    .max(MAX_PURCHASE_ORDER_QUANTITY, { message: "Quantity is too large" }),
  unitCostKobo: z
    .number({ message: "Enter a valid cost" })
    .int()
    .min(0)
    .max(MAX_PRODUCT_PRICE_KOBO)
    .optional(),
});

export const createPurchaseOrderSchema = z.strictObject({
  supplierId: z
    .string({ message: "Choose a supplier" })
    .regex(/^[a-f\d]{24}$/i, { message: "Invalid supplier" }),
  storeId: z
    .string({ message: "Choose a delivery location" })
    .regex(/^[a-f\d]{24}$/i, { message: "Invalid location" }),
  items: z
    .array(purchaseOrderItemSchema)
    .min(1, { message: "Add at least one product." })
    .max(MAX_PURCHASE_ORDER_LINES, {
      message: `Add at most ${MAX_PURCHASE_ORDER_LINES} lines.`,
    }),
  note: z.string().trim().max(500).optional(),
  expectedAt: z.coerce.date().optional(),
  status: z.enum(["draft", "ordered"]).default("draft"),
});

export const updatePurchaseOrderSchema = z
  .strictObject({
    supplierId: z
      .string()
      .regex(/^[a-f\d]{24}$/i, { message: "Invalid supplier" })
      .optional(),
    storeId: z
      .string()
      .regex(/^[a-f\d]{24}$/i, { message: "Invalid location" })
      .optional(),
    items: z
      .array(purchaseOrderItemSchema)
      .min(1, { message: "Add at least one product." })
      .max(MAX_PURCHASE_ORDER_LINES)
      .optional(),
    note: z.string().trim().max(500).optional(),
    expectedAt: z.coerce.date().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, {
    message: "Provide at least one field to update.",
  });

const purchaseOrderQuantityLineSchema = z.strictObject({
  index: z
    .number({ message: "Invalid order line" })
    .int()
    .min(0)
    .max(MAX_PURCHASE_ORDER_LINES - 1),
  quantity: z
    .number({ message: "Enter a quantity" })
    .int({ message: "Quantity must be a whole number" })
    .min(1, { message: "Quantity must be at least 1" })
    .max(MAX_PURCHASE_ORDER_QUANTITY),
});

export const receivePurchaseOrderSchema = z.strictObject({
  items: z
    .array(purchaseOrderQuantityLineSchema)
    .min(1, { message: "Enter at least one quantity received." })
    .max(MAX_PURCHASE_ORDER_LINES),
  note: z.string().trim().max(280).optional(),
});

export const returnPurchaseOrderSchema = z.strictObject({
  items: z
    .array(purchaseOrderQuantityLineSchema)
    .min(1, { message: "Enter at least one quantity to return." })
    .max(MAX_PURCHASE_ORDER_LINES),
  reason: z.string().trim().max(280).optional(),
});

export const cancelPurchaseOrderSchema = z.strictObject({
  reason: z.string().trim().max(280).optional(),
  items: z
    .array(purchaseOrderQuantityLineSchema)
    .min(1, { message: "Enter at least one quantity to cancel." })
    .max(MAX_PURCHASE_ORDER_LINES)
    .optional(),
});

export const purchaseOrderIdParamSchema = z.strictObject({
  purchaseOrderId: z
    .string()
    .regex(/^[a-f\d]{24}$/i, { message: "Invalid purchase order" }),
});

export const listPurchaseOrdersQuerySchema = z.strictObject({
  search: z.string().trim().max(120).optional(),
  status: z.enum(PURCHASE_ORDER_STATUSES).optional(),
  supplierId: z
    .string()
    .regex(/^[a-f\d]{24}$/i, { message: "Invalid supplier" })
    .optional(),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const createInvoiceSchema = z.strictObject({
  customerId: z
    .string({ message: "Choose a customer" })
    .regex(/^[a-f\d]{24}$/i, { message: "Invalid customer" }),
  storeId: z
    .string({ message: "Choose a location" })
    .regex(/^[a-f\d]{24}$/i, { message: "Invalid location" }),
  items: z
    .array(
      z.strictObject({
        productId: z
          .string()
          .regex(/^[a-f\d]{24}$/i, { message: "Invalid product" }),
        variantKey: z.string().trim().min(1).max(200).optional(),
        quantity: z
          .number({ message: "Enter a quantity" })
          .int({ message: "Quantity must be a whole number" })
          .min(1, { message: "Quantity must be at least 1" })
          .max(1_000_000, { message: "Quantity is too large" }),
        unitPriceKobo: z
          .number({ message: "Enter a valid price" })
          .int()
          .min(0)
          .max(MAX_PRODUCT_PRICE_KOBO)
          .optional(),
      }),
    )
    .min(1, { message: "Add at least one product." })
    .max(100, { message: "Add at most 100 lines." }),
  discountKobo: z
    .number()
    .int()
    .min(0)
    .max(MAX_PRODUCT_PRICE_KOBO)
    .optional(),
  carryPreviousBalance: z.boolean().default(false),
  dueDate: z.coerce.date().optional(),
  note: z.string().trim().max(500).optional(),
  overrideCreditLimit: z.boolean().default(false),
  overrideReason: z.string().trim().max(280).optional(),
  /** Set by the offline outbox; replaying the same key returns the first invoice. */
  idempotencyKey: z.string().trim().min(8).max(64).optional(),
});

export const invoiceIdParamSchema = z.strictObject({
  invoiceId: z
    .string()
    .regex(/^[a-f\d]{24}$/i, { message: "Invalid invoice" }),
});

export const listInvoicesQuerySchema = z.strictObject({
  search: z.string().trim().max(120).optional(),
  customerId: z
    .string()
    .regex(/^[a-f\d]{24}$/i, { message: "Invalid customer" })
    .optional(),
  storeId: z
    .string()
    .regex(/^[a-f\d]{24}$/i, { message: "Invalid location" })
    .optional(),
  status: z.enum(INVOICE_STATUSES).optional(),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const recordInvoicePaymentSchema = z.strictObject({
  amountKobo: z
    .number({ message: "Enter the amount" })
    .int({ message: "Amount must be a whole number of kobo" })
    .min(1, { message: "Amount must be at least 1 kobo" })
    .max(1_000_000_000_000),
  method: z.enum(["cash", "manual"]),
  note: z.string().trim().max(280).optional(),
  /** Set by the offline queue; replaying the same key returns the first result. */
  idempotencyKey: z.string().trim().min(8).max(64).optional(),
});

/** A refund the trader already sent back; Ownashop records it, never moves it. */
export const recordRefundSchema = z.strictObject({
  amountKobo: z
    .number({ message: "Enter the amount" })
    .int({ message: "Amount must be a whole number of kobo" })
    .min(1, { message: "Amount must be at least 1 kobo" })
    .max(1_000_000_000_000),
  method: z.enum(REFUND_METHODS, {
    message: "Choose how you sent the money back",
  }),
  note: z.string().trim().max(280).optional(),
});

export const paymentIdParamSchema = z.strictObject({
  paymentId: z
    .string()
    .regex(/^[a-f\d]{24}$/i, { message: "Invalid payment" }),
});

export const listPaymentsQuerySchema = z
  .strictObject({
    search: z.string().trim().max(120).optional(),
    status: z.enum(PAYMENT_STATUSES).optional(),
    provider: z.enum(PAYMENT_METHODS).optional(),
    storeId: z
      .string()
      .regex(/^[a-f\d]{24}$/i, { message: "Invalid location" })
      .optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    message: "The start date must be before the end date",
    path: ["to"],
  });

export const paymentRangeQuerySchema = z.strictObject({
  range: z.enum(PAYMENT_RANGES).default("today"),
});

export const profitReportQuerySchema = z.strictObject({
  range: z.enum(PAYMENT_RANGES).default("month"),
});

export const reportExportQuerySchema = z.strictObject({
  dataset: z.enum(["invoices", "payments"]).default("invoices"),
  range: z.enum(PAYMENT_RANGES).default("month"),
});

export const updateStoreSchema = z
  .strictObject({
    businessName: createStoreSchema.shape.businessName.optional(),
    category: createStoreSchema.shape.category.optional(),
    address: createStoreSchema.shape.address.optional(),
    store: createStoreSchema.shape.store.optional(),
    lowStockThreshold: createStoreSchema.shape.lowStockThreshold
      .unwrap()
      .optional(),
    leadTimeDays: leadTimeDaysField.unwrap().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, {
    message: "Provide at least one field to update.",
  });

export const updateBusinessProfileSchema = z  .strictObject({
    businessName: createStoreSchema.shape.businessName.optional(),
    category: createStoreSchema.shape.category.optional(),
    address: createStoreSchema.shape.address.optional(),
    // null removes the logo
    logo: z
      .strictObject({
        url: z.url({ message: "Upload a valid logo" }),
        publicId: z.string().trim().min(1),
      })
      .nullable()
      .optional(),
  })
  .refine((body) => Object.keys(body).length > 0, {
    message: "Provide at least one field to update.",
  });

const isSupportedImageDataUrl = (value: string): boolean => {
  const prefix = [
    "data:image/jpeg;base64,",
    "data:image/png;base64,",
    "data:image/webp;base64,",
  ].find((candidate) => value.startsWith(candidate));
  if (!prefix) return false;

  const payload = value.slice(prefix.length);
  const padding = payload.endsWith("==") ? 2 : payload.endsWith("=") ? 1 : 0;
  const decodedSize = Math.floor((payload.length * 3) / 4) - padding;
  if (
    payload.length === 0 ||
    payload.length % 4 !== 0 ||
    decodedSize > 5 * 1024 * 1024
  ) {
    return false;
  }

  const contentLength = payload.length - padding;
  if (
    (padding === 2 && contentLength % 4 !== 2) ||
    (padding === 1 && contentLength % 4 !== 3)
  ) {
    return false;
  }

  return /^[A-Za-z\d+/]+={0,2}$/.test(payload);
};

const productImageDataUrlSchema = z
  .string()
  .max(7_000_000, { message: "Product image must be 5 MB or smaller." })
  .refine(isSupportedImageDataUrl, {
    message: "Use a JPEG, PNG, or WebP image up to 5 MB.",
  });

const productPublicIdPattern = new RegExp(
  `^${PRODUCT_UPLOAD_FOLDER}/[a-f\\d]{24}/[A-Za-z0-9_-]+/\\d+$`,
  "i",
);

const productImageReferenceSchema = z.strictObject({
  url: z.url({ message: "Invalid product image URL." }),
  publicId: z.string().regex(productPublicIdPattern, {
    message: "Invalid product image reference.",
  }),
  position: z.number().int().min(0).max(MAX_PRODUCT_IMAGES - 1),
  srcSet: z.string().max(4_000, { message: "Invalid image srcset." }).optional(),
  thumbnailUrl: z.url({ message: "Invalid thumbnail URL." }).optional(),
});

const productPriceSchema = z
  .number({ message: "Enter a valid product price" })
  .int({ message: "Product price must be a whole number of kobo" })
  .min(0, { message: "Product price cannot be negative" })
  .max(MAX_PRODUCT_PRICE_KOBO, { message: "Product price is too large" });

const productPriceBreakSchema = z.strictObject({
  minimumQuantity: z
    .number({ message: "Enter a valid quantity" })
    .int({ message: "Break quantity must be a whole number" })
    .min(2, { message: "A price break must start at 2 or more units" })
    .max(1_000_000, { message: "Break quantity is too large" }),
  unitPriceKobo: productPriceSchema,
});

const productPricesSchema = z.strictObject({
  retailPriceKobo: productPriceSchema,
  semiWholesalePriceKobo: productPriceSchema.optional(),
  bulkImporterPriceKobo: productPriceSchema.optional(),
});

const productPriceBreaksSchema = z
  .array(productPriceBreakSchema)
  .max(MAX_PRODUCT_PRICE_BREAKS, {
    message: `Add at most ${MAX_PRODUCT_PRICE_BREAKS} quantity price breaks.`,
  })
  .superRefine((breaks, context) => {
    const quantities = new Set<number>();
    breaks.forEach((priceBreak, index) => {
      if (quantities.has(priceBreak.minimumQuantity)) {
        context.addIssue({
          code: "custom",
          path: [index, "minimumQuantity"],
          message: "Each price break must use a different quantity.",
        });
      }
      quantities.add(priceBreak.minimumQuantity);
    });
  });

const productStockByLocationSchema = z
  .array(
    z.strictObject({
      storeId: z.string().regex(/^[a-f\d]{24}$/i, {
        message: "Invalid location",
      }),
      quantity: z
        .number({ message: "Enter a valid stock quantity" })
        .int({ message: "Stock quantity must be a whole number" })
        .min(0, { message: "Stock quantity cannot be negative" })
        .max(1_000_000_000, { message: "Stock quantity is too large" }),
      condition: z.enum(PRODUCT_STOCK_CONDITIONS).optional(),
      binLocation: z
        .string()
        .trim()
        .max(40, { message: "Shelf or bin can be at most 40 characters" })
        .optional(),
    }),
  )
  .min(1, { message: "Add opening stock for at least one location." })
  .superRefine((stocks, context) => {
    const keys = stocks.map(
      (stock) => `${stock.storeId.toLowerCase()}:${stock.condition ?? "new"}`,
    );
    if (new Set(keys).size !== keys.length) {
      context.addIssue({
        code: "custom",
        message: "Stock must have one row per location and condition.",
      });
    }
  });

const productReorderPointsSchema = z
  .array(
    z.strictObject({
      storeId: z.string().regex(/^[a-f\d]{24}$/i, {
        message: "Invalid location",
      }),
      value: z
        .number({ message: "Enter a valid reorder point" })
        .int({ message: "Reorder point must be a whole number" })
        .min(0, { message: "Reorder point cannot be negative" })
        .max(1_000_000_000, { message: "Reorder point is too large" }),
    }),
  )
  .max(500)
  .superRefine((points, context) => {
    const storeIds = points.map((point) => point.storeId.toLowerCase());
    if (new Set(storeIds).size !== storeIds.length) {
      context.addIssue({
        code: "custom",
        message: "Set one reorder point per location.",
      });
    }
  });

const productImagesSchema = z
  .array(productImageReferenceSchema)
  .max(MAX_PRODUCT_IMAGES, {
    message: `A product can have at most ${MAX_PRODUCT_IMAGES} images.`,
  })
  .optional();

const productVariantAxisSchema = z
  .strictObject({
    name: z
      .string({ message: "Variant option name is required" })
      .trim()
      .min(1, { message: "Variant option name is required" })
      .max(40),
    values: z
      .array(
        z
          .string({ message: "Variant option value is required" })
          .trim()
          .min(1, { message: "Variant option value is required" })
          .max(60),
      )
      .min(1, { message: "Add at least one value for each option" })
      .max(MAX_VARIANT_VALUES_PER_AXIS, {
        message: `At most ${MAX_VARIANT_VALUES_PER_AXIS} values per option.`,
      }),
  })
  .superRefine((axis, context) => {
    const values = axis.values.map((value) => value.toLowerCase());
    if (new Set(values).size !== values.length) {
      context.addIssue({
        code: "custom",
        path: ["values"],
        message: "Variant option values must be unique.",
      });
    }
  });

const productVariantSchema = z.strictObject({
  key: z
    .string({ message: "Variant key is required" })
    .trim()
    .min(1)
    .max(200),
  options: z.record(z.string().trim().min(1), z.string().trim().min(1)),
  sku: z.string().trim().max(80).optional(),
  prices: productPricesSchema,
  priceBreaks: productPriceBreaksSchema.default([]),
  stockByLocation: productStockByLocationSchema,
  images: productImagesSchema,
  costPriceKobo: z
    .number({ message: "Enter a valid cost price" })
    .int({ message: "Cost price must be in kobo" })
    .min(0, { message: "Cost price cannot be negative" })
    .max(MAX_PRODUCT_PRICE_KOBO, { message: "Cost price is too large" })
    .optional(),
});

const createProductBaseSchema = z.strictObject({
  name: z
    .string({ message: "Product name is required" })
    .trim()
    .min(2, { message: "Product name must be at least 2 characters" })
    .max(120, { message: "Product name must be at most 120 characters" }),
  category: z
    .string({ message: "Product category is required" })
    .trim()
    .min(1, { message: "Product category is required" })
    .max(80, { message: "Product category must be at most 80 characters" }),
  sellingUnit: z.enum(PRODUCT_SELLING_UNITS, {
    message: "Select a selling unit",
  }),
  prices: productPricesSchema.optional(),
  priceBreaks: productPriceBreaksSchema.optional(),
  costPriceKobo: z
    .number({ message: "Enter a valid cost price" })
    .int({ message: "Cost price must be in kobo" })
    .min(0, { message: "Cost price cannot be negative" })
    .max(MAX_PRODUCT_PRICE_KOBO, { message: "Cost price is too large" })
    .optional(),
  stockByLocation: productStockByLocationSchema.optional(),
  reorderPoints: productReorderPointsSchema.optional(),
  images: productImagesSchema,
  variantAxes: z
    .array(productVariantAxisSchema)
    .max(MAX_VARIANT_AXES, {
      message: `A product can have at most ${MAX_VARIANT_AXES} variant options.`,
    })
    .optional(),
  variants: z
    .array(productVariantSchema)
    .max(MAX_PRODUCT_VARIANTS, {
      message: `A product can have at most ${MAX_PRODUCT_VARIANTS} variants.`,
    })
    .optional(),
});

export const createProductSchema = createProductBaseSchema
  .extend({ priceBreaks: productPriceBreaksSchema.default([]) })
  .superRefine(
  (body, context) => {
    const hasVariants = Boolean(body.variants && body.variants.length > 0);
    const hasLegacy = Boolean(body.prices && body.stockByLocation);
    if (!hasVariants && !hasLegacy) {
      context.addIssue({
        code: "custom",
        path: ["variants"],
        message: "Add prices and opening stock, or define variants.",
      });
    }
    if (body.variantAxes && body.variantAxes.length > 0) {
      const combinations = body.variantAxes.reduce(
        (total, axis) => total * axis.values.length,
        1,
      );
      if (combinations > MAX_PRODUCT_VARIANTS) {
        context.addIssue({
          code: "custom",
          path: ["variantAxes"],
          message: `Option values produce more than ${MAX_PRODUCT_VARIANTS} variants.`,
        });
      }
    }
  },
);

export const updateProductSchema = z
  .strictObject({
    name: createProductBaseSchema.shape.name.optional(),
    category: createProductBaseSchema.shape.category.optional(),
    sellingUnit: createProductBaseSchema.shape.sellingUnit.optional(),
    prices: createProductBaseSchema.shape.prices.optional(),
    priceBreaks: createProductBaseSchema.shape.priceBreaks.optional(),
    costPriceKobo: createProductBaseSchema.shape.costPriceKobo,
    stockByLocation: createProductBaseSchema.shape.stockByLocation.optional(),
    reorderPoints: createProductBaseSchema.shape.reorderPoints.optional(),
    images: createProductBaseSchema.shape.images.optional(),
    variantAxes: createProductBaseSchema.shape.variantAxes.optional(),
    variants: createProductBaseSchema.shape.variants.optional(),
  })
  .refine((body) => Object.keys(body).length > 0, {
    message: "Provide at least one field to update.",
  });

export const listProductsQuerySchema = z
  .strictObject({
    page: z.coerce
      .number({ message: "Enter a valid page number" })
      .int()
      .min(1, { message: "Page must be 1 or greater" })
      .max(1_000_000, { message: "Page number is too large" })
      .default(1),
    limit: z.coerce
      .number({ message: "Enter a valid page size" })
      .int()
      .min(1, { message: "Page size must be 1 or greater" })
      .max(MAX_PRODUCT_PAGE_SIZE, {
        message: `Page size cannot exceed ${MAX_PRODUCT_PAGE_SIZE}`,
      })
      .default(DEFAULT_PRODUCT_PAGE_SIZE),
    search: z.string().trim().max(120, { message: "Search is too long" }).optional(),
    category: z.string().trim().max(80).optional(),
    sellingUnit: z.enum(PRODUCT_SELLING_UNITS).optional(),
    storeId: z
      .string()
      .regex(/^[a-f\d]{24}$/i, { message: "Invalid location" })
      .optional(),
    minPriceKobo: z.coerce
      .number()
      .int()
      .min(0)
      .max(MAX_PRODUCT_PRICE_KOBO)
      .optional(),
    maxPriceKobo: z.coerce
      .number()
      .int()
      .min(0)
      .max(MAX_PRODUCT_PRICE_KOBO)
      .optional(),
    archived: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
    stockStatus: z.enum(PRODUCT_STOCK_FILTERS).default("all"),
    sort: z.enum(PRODUCT_SORT_FIELDS).default("createdAt"),
    order: z.enum(["asc", "desc"]).default("desc"),
  })
  .refine(
    (query) =>
      query.minPriceKobo === undefined ||
      query.maxPriceKobo === undefined ||
      query.minPriceKobo <= query.maxPriceKobo,
    {
      message: "Minimum price cannot be greater than maximum price",
      path: ["maxPriceKobo"],
    },
  );

export const productIdParamSchema = z.strictObject({
  productId: z
    .string()
    .regex(/^[a-f\d]{24}$/i, { message: "Invalid product" }),
});

export const transferIdParamSchema = z.strictObject({
  transferId: z
    .string()
    .regex(/^[a-f\d]{24}$/i, { message: "Invalid transfer" }),
});

export const createTransferSchema = z
  .strictObject({
    productId: z
      .string()
      .regex(/^[a-f\d]{24}$/i, { message: "Invalid product" }),
    variantKey: z.string().trim().min(1).max(200).optional(),
    fromStoreId: z
      .string()
      .regex(/^[a-f\d]{24}$/i, { message: "Invalid source location" }),
    toStoreId: z
      .string()
      .regex(/^[a-f\d]{24}$/i, { message: "Invalid destination location" }),
    quantity: z
      .number({ message: "Enter a valid quantity" })
      .int({ message: "Quantity must be a whole number" })
      .min(1, { message: "Quantity must be at least 1" })
      .max(1_000_000_000, { message: "Quantity is too large" }),
    condition: z.enum(PRODUCT_STOCK_CONDITIONS).default("new"),
  })
  .refine(
    (transfer) =>
      transfer.fromStoreId.toLowerCase() !== transfer.toStoreId.toLowerCase(),
    {
      message: "Source and destination locations must be different",
      path: ["toStoreId"],
    },
  );

export const dispatchTransferSchema = z.strictObject({
  expectedArrivalAt: z.coerce
    .date({ message: "Enter a valid expected arrival date" })
    .optional(),
  carrier: z.enum(STOCK_TRANSFER_CARRIERS).optional(),
  courierName: z.string().trim().max(80).optional(),
  courierPhone: z.string().trim().max(30).optional(),
  trackingNumber: z.string().trim().max(80).optional(),
  note: z.string().trim().max(280).optional(),
});

export const receiveTransferSchema = z.strictObject({
  receivedQuantity: z
    .number({ message: "Enter how many units arrived" })
    .int({ message: "Arrived quantity must be a whole number" })
    .min(0, { message: "Arrived quantity cannot be negative" })
    .max(1_000_000_000, { message: "Arrived quantity is too large" }),
  damagedQuantity: z
    .number({ message: "Enter how many units arrived damaged" })
    .int({ message: "Damaged quantity must be a whole number" })
    .min(0, { message: "Damaged quantity cannot be negative" })
    .max(1_000_000_000, { message: "Damaged quantity is too large" })
    .default(0),
  note: z.string().trim().max(280).optional(),
});

export const cancelTransferSchema = z.strictObject({
  reason: z.string().trim().max(280).optional(),
});

export const betaAgreementVersionField = z
  .string()
  .trim()
  .max(64, { message: "Invalid Beta Agreement version" })
  .optional();

export const signUpSchema = z.object({
  name: z
    .string({ message: "Full name is required" })
    .min(3, { message: "Full name must be at least 3 characters long" }),
  email: z.email({ message: "Complete this field to continue" }),
  password: z
    .string({
      message: "Complete this field to continue",
    })
    .min(8, {
      message: "Password must be at least 8 characters long",
    })
    .regex(/[A-Z]/, {
      message: "Password must contain at least one uppercase letter",
    })
    .regex(/[a-z]/, {
      message: "Password must contain at least one lowercase letter",
    })
    .regex(/[!@#$%^&*(),.?":{}|<>]/, {
      message: "Password must contain at least one special character",
    })
    .regex(/\d/, {
      message: "Password must contain at least one number",
    }),
  phone: z
    .string()
    .min(1, { message: "Phone is required" })
    .refine((num) => /^\+\d{10,15}$/.test(num), {
      message: "Phone number must start with + and contain 10-15 digits",
    }),
  betaAgreementVersion: betaAgreementVersionField,
});

const loginIdentifierSchema = z
  .string({ message: "Email or phone is required" })
  .trim()
  .min(1, { message: "Email or phone is required" })
  .refine(
    (value) =>
      z.email().safeParse(value).success || /^\+\d{10,15}$/.test(value),
    { message: "Enter a valid email address or phone number" },
  );

const loginCredentialsSchema = z.object({
  identifier: loginIdentifierSchema,
  password: z.string().min(1, { message: "Password is required" }),
  portal: z.literal("admin").optional(),
});

export const loginSchema = z.preprocess(
  (input: unknown) => {
    if (
      typeof input === "object" &&
      input !== null &&
      !Array.isArray(input) &&
      "email" in input &&
      !("identifier" in input)
    ) {
      return { ...input, identifier: input.email };
    }

    return input;
  },
  loginCredentialsSchema,
);

export const verifyEmailSchema = z.object({
  otp: z.string({ message: "OTP is required" }).min(6, {
    message: "OTP must be 6 digits",
  }),
});

export const resendOtpSchema = z.object({
  email: z.email({ message: "Enter a valid email address" }),
});

const passwordSchema = z
  .string({ message: "Password is required" })
  .min(8, {
    message: "Password must be at least 8 characters long",
  })
  .regex(/[A-Z]/, {
    message: "Password must contain at least one uppercase letter",
  })
  .regex(/[a-z]/, {
    message: "Password must contain at least one lowercase letter",
  })
  .regex(/[!@#$%^&*(),.?":{}|<>]/, {
    message: "Password must contain at least one special character",
  })
  .regex(/\d/, {
    message: "Password must contain at least one number",
  });

export const forgotPasswordSchema = z.object({
  email: z.email({ message: "Enter a valid email address" }),
  /** Marks admin-portal recovery; only eligible staff receive a reset link. */
  portal: z.literal("admin").optional(),
});

export const resetPasswordSchema = z.object({
  password: passwordSchema,
});

export const deleteAccountSchema = z.strictObject({
  password: z.string({ message: "Password is required" }).min(1, {
    message: "Password is required",
  }),
  confirmation: z.string().refine((value) => value === "DELETE", {
    message: "Type DELETE to confirm account deletion.",
  }),
});

const storeIdsField = z
  .array(
    z
      .string({ message: "Invalid location" })
      .regex(/^[a-f\d]{24}$/i, { message: "Invalid location" }),
    { message: "Choose at least one location" },
  )
  .min(1, { message: "Choose at least one location" })
  .max(100, { message: "Too many locations" });

export const createTenantInviteSchema = z.strictObject({
  email: z.email({ message: "Enter a valid email address" }),
  role: z.enum(INVITABLE_TENANT_ROLES, {
    message: "Choose a valid team role",
  }),
  storeIds: storeIdsField,
});

export const acceptTenantInviteSchema = z.strictObject({
  token: z
    .string({ message: "Invitation token is required" })
    .trim()
    .min(32, { message: "Invalid invitation link" }),
  name: z
    .string()
    .trim()
    .min(3, { message: "Full name must be at least 3 characters long" })
    .max(120, { message: "Full name must be at most 120 characters" })
    .optional(),
  phone: z
    .string()
    .refine((num) => /^\+\d{10,15}$/.test(num), {
      message: "Phone number must start with + and contain 10-15 digits",
    })
    .optional(),
  password: passwordSchema.optional(),
  betaAgreementVersion: betaAgreementVersionField,
});

export const updateTenantMemberSchema = z
  .strictObject({
    role: z
      .enum(["manager", "staff"], {
        message: "Choose a valid team role",
      })
      .optional(),
    storeIds: storeIdsField.optional(),
  })
  .refine(
    (body) => body.role !== undefined || body.storeIds !== undefined,
    { message: "Choose a role or at least one location to update." },
  );

export const setAiOrderCaptureSchema = z.strictObject({
  enabled: z.boolean({ message: "Choose whether order capture is on" }),
});

/** Trader's message for the AI order draft. The model never receives ids. */
export const orderDraftSchema = z.strictObject({
  text: z
    .string({ message: "Paste the order first" })
    .trim()
    .min(1, { message: "Paste the order first" })
    .max(2000, { message: "Keep the order under 2000 characters" }),
  storeId: z
    .string()
    .regex(/^[a-f\d]{24}$/i, { message: "Choose a valid location" }),
});

/**
 * A photo of an order is read once and never stored, so it is capped tightly
 * (about 2 MB of image) and must be a real image data URL.
 */
const orderPhotoDataUrlSchema = z
  .string()
  .max(3_000_000, { message: "The photo must be 2 MB or smaller." })
  .refine(isSupportedImageDataUrl, {
    message: "Use a JPEG, PNG, or WebP photo.",
  });

export const orderPhotoDraftSchema = z.strictObject({
  photo: orderPhotoDataUrlSchema,
  storeId: z
    .string()
    .regex(/^[a-f\d]{24}$/i, { message: "Choose a valid location" }),
});

/**
 * A recorded order note (MediaRecorder output). Also read once and never
 * stored; the cap keeps a long recording from becoming a large request.
 */
const orderAudioDataUrlSchema = z
  .string()
  .max(5_000_000, { message: "Keep the recording under about 3 minutes." })
  .refine(
    (value) =>
      [
        "data:audio/webm;base64,",
        "data:audio/mp4;base64,",
        "data:audio/ogg;base64,",
        "data:audio/wav;base64,",
        "data:audio/x-wav;base64,",
        "data:audio/mpeg;base64,",
      ].some((prefix) => value.startsWith(prefix)) &&
      /^[A-Za-z\d+/]+={0,2}$/.test(value.slice(value.indexOf(",") + 1)),
    { message: "Record the order again (unsupported audio)." },
  );

export const orderVoiceDraftSchema = z.strictObject({
  audio: orderAudioDataUrlSchema,
  storeId: z
    .string()
    .regex(/^[a-f\d]{24}$/i, { message: "Choose a valid location" }),
});

/** A photo of a supplier's paper invoice, read into the receive form. */
export const purchaseReceiptDraftSchema = z.strictObject({
  purchaseOrderId: z
    .string()
    .regex(/^[a-f\d]{24}$/i, { message: "Invalid purchase order" }),
  photo: orderPhotoDataUrlSchema,
});

/** Confirmed draft lines, sent back so the business's vocabulary improves. */
export const orderFeedbackSchema = z.strictObject({
  matches: z
    .array(
      z.strictObject({
        rawName: z.string().trim().min(1).max(160),
        productId: z
          .string()
          .regex(/^[a-f\d]{24}$/i, { message: "Invalid product" }),
      }),
    )
    .min(1)
    .max(10),
});

export const UploadSchema = z.strictObject({
  draftId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, {
    message: "Invalid upload session.",
  }),
  files: z
    .array(productImageDataUrlSchema)
    .min(1, { message: "At least one image is required." })
    .max(MAX_PRODUCT_IMAGES, {
      message: `Upload at most ${MAX_PRODUCT_IMAGES} images.`,
    }),
});

export const DeleteMediaSchema = z.strictObject({
  mediaIds: z
    .array(z.string())
    .min(1, { message: "At least one media id is required." })
    .max(MAX_PRODUCT_IMAGES * 4, {
      message: "Too many media ids in one request.",
    }),
});

export const payoutAccountSchema = z.strictObject({
  bankName: z
    .string({ message: "Bank name is required" })
    .trim()
    .min(2, { message: "Bank name must be at least 2 characters" })
    .max(80, { message: "Bank name is too long" }),
  bankCode: z
    .string({ message: "Choose a bank" })
    .trim()
    .min(1, { message: "Choose a bank" })
    .max(10),
  accountNumber: z
    .string({ message: "Account number is required" })
    .trim()
    .regex(/^\d{10}$/, { message: "Enter a 10-digit account number" }),
});


export const updateProfileSchema = z
  .strictObject({
    name: z
      .string({ message: "Enter your name" })
      .trim()
      .min(2, { message: "Name must be at least 2 characters" })
      .max(120, { message: "Name must be at most 120 characters" })
      .optional(),
    phone: z
      .string({ message: "Enter a valid phone number" })
      .trim()
      .regex(/^\+\d{10,15}$/, {
        message: "Use a country code, e.g. +2348012345678",
      })
      .optional(),
  })
  .refine((body) => Object.keys(body).length > 0, {
    message: "Change a field to save.",
  });

export const twoFactorPasswordSchema = z.strictObject({
  password: z.string({ message: "Password is required" }).min(1, {
    message: "Password is required",
  }),
});

export const twoFactorCodeSchema = z.strictObject({
  code: z
    .string({ message: "Enter the 6-digit code" })
    .trim()
    .regex(/^\d{6}$/, { message: "Enter the 6-digit code" }),
});

export const sessionIdParamSchema = z.strictObject({
  sessionId: z
    .string()
    .min(1, { message: "Invalid session" })
    .max(200, { message: "Invalid session" }),
});

export const twoFactorLoginCodeSchema = z.strictObject({
  code: z
    .string({ message: "Enter the 6-digit code" })
    .trim()
    .regex(/^\d{6}$/, { message: "Enter the 6-digit code" }),
  method: z.enum(["totp", "otp"]).default("totp"),
});

export const backupCodeSchema = z.strictObject({
  code: z
    .string({ message: "Enter a backup code" })
    .trim()
    .min(6, { message: "Enter a backup code" })
    .max(40, { message: "Enter a backup code" }),
});

export const listAuditQuerySchema = z
  .strictObject({
    // Group is the coarse filter a trader sees in the UI; action is the
    // precise one the page uses when a row is clicked.
    group: z.enum(AUDIT_GROUP_IDS).optional(),
    action: z.enum(AUDIT_ACTIONS).optional(),
    actorId: z
      .string({ message: "Choose a team member" })
      .regex(/^[a-f\d]{24}$/i, { message: "Invalid team member" })
      .optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .refine((query) => !(query.from && query.to && query.from > query.to), {
    message: "The start of the range must come before the end.",
  });

/** Admin reads without filters still reject unknown query keys. */
export const adminEmptyQuerySchema = z.strictObject({});

export const adminTenantIdParamSchema = z.strictObject({
  tenantId: z
    .string({ message: "Choose a business" })
    .regex(/^[a-f\d]{24}$/i, { message: "Choose a valid business" }),
});

/** Shared reason/confirmation rules for the super-admin business controls. */
const ADMIN_CONTROL_REASON_MESSAGE =
  "Enter a reason of up to 300 characters.";

const adminControlRequiredReasonSchema = z
  .string({ message: ADMIN_CONTROL_REASON_MESSAGE })
  .trim()
  .min(1, { message: ADMIN_CONTROL_REASON_MESSAGE })
  .max(300, { message: ADMIN_CONTROL_REASON_MESSAGE });

const adminControlOptionalReasonSchema = z
  .string({ message: ADMIN_CONTROL_REASON_MESSAGE })
  .trim()
  .min(1, { message: ADMIN_CONTROL_REASON_MESSAGE })
  .max(300, { message: ADMIN_CONTROL_REASON_MESSAGE })
  .optional();

const adminControlConfirmationSchema = (phrase: string) =>
  z
    .string({ message: `Type ${phrase} to confirm.` })
    .refine((value) => value === phrase, {
      message: `Type ${phrase} to confirm.`,
    });

export const adminSuspendBusinessSchema = z.strictObject({
  reason: adminControlRequiredReasonSchema,
  confirmation: adminControlConfirmationSchema("SUSPEND"),
});

export const adminRestoreBusinessSchema = z.strictObject({
  reason: adminControlOptionalReasonSchema,
  confirmation: adminControlConfirmationSchema("RESTORE"),
});

export const adminPausePaymentsSchema = z.strictObject({
  reason: adminControlRequiredReasonSchema,
  confirmation: adminControlConfirmationSchema("PAUSE"),
});

export const adminResumePaymentsSchema = z.strictObject({
  reason: adminControlOptionalReasonSchema,
  confirmation: adminControlConfirmationSchema("RESUME"),
});

/** Phase 3 support actions: local-only retries and subscription repair. */
export const adminWebhookEventIdParamSchema = z.strictObject({
  eventId: z
    .string({ message: "Choose a webhook event" })
    .regex(/^[a-f\d]{24}$/i, { message: "Choose a valid webhook event" }),
});

export const adminEmailQueueEntryIdParamSchema = z.strictObject({
  emailId: z
    .string({ message: "Choose an email" })
    .regex(/^[a-f\d]{24}$/i, { message: "Choose a valid email" }),
});

export const adminRetryWebhookEventSchema = z.strictObject({
  reason: adminControlRequiredReasonSchema,
  confirmation: adminControlConfirmationSchema("RETRY"),
});

export const adminRetryEmailQueueEntrySchema = z.strictObject({
  reason: adminControlRequiredReasonSchema,
  confirmation: adminControlConfirmationSchema("RETRY"),
});

export const adminReconcileSubscriptionSchema = z.strictObject({
  reason: adminControlRequiredReasonSchema,
  confirmation: adminControlConfirmationSchema("RECONCILE"),
});

export const adminApplySubscriptionPaymentSchema = z.strictObject({
  reason: adminControlRequiredReasonSchema,
  confirmation: adminControlConfirmationSchema("APPLY"),
});

/** Platform staff directory and super-admin staff management. */
export const adminListStaffQuerySchema = z.strictObject({
  search: z
    .string()
    .trim()
    .min(1, { message: "Enter at least one character to search." })
    .max(100, { message: "Search is limited to 100 characters." })
    .optional(),
  role: z.enum(STAFF_ROLES).optional(),
  status: z.enum(["active", "suspended"]).optional(),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const adminCreateStaffSchema = z.strictObject({
  name: z
    .string({ message: "Enter the staff member's name." })
    .trim()
    .min(2, { message: "Name must be at least 2 characters." })
    .max(120, { message: "Name must be at most 120 characters." }),
  email: z.email({ message: "Enter a valid email address" }),
  role: z.enum(STAFF_ROLES, { message: "Choose admin or super_admin." }),
});

export const adminStaffUserIdParamSchema = z.strictObject({
  userId: z
    .string({ message: "Choose a staff account" })
    .regex(/^[a-f\d]{24}$/i, { message: "Choose a valid staff account" }),
});

export const adminPromoteStaffSchema = z.strictObject({
  reason: adminControlOptionalReasonSchema,
  confirmation: adminControlConfirmationSchema("PROMOTE"),
});

export const adminDemoteStaffSchema = z.strictObject({
  reason: adminControlOptionalReasonSchema,
  confirmation: adminControlConfirmationSchema("DEMOTE"),
});

export const adminSuspendStaffSchema = z.strictObject({
  reason: adminControlRequiredReasonSchema,
  confirmation: adminControlConfirmationSchema("SUSPEND"),
});

export const adminRestoreStaffSchema = z.strictObject({
  reason: adminControlOptionalReasonSchema,
  confirmation: adminControlConfirmationSchema("RESTORE"),
});

export const adminRevokeStaffSessionsSchema = z.strictObject({
  reason: adminControlOptionalReasonSchema,
  confirmation: adminControlConfirmationSchema("REVOKE"),
});

export const adminResetStaffTwoFactorSchema = z.strictObject({
  reason: adminControlRequiredReasonSchema,
  confirmation: adminControlConfirmationSchema("RESET"),
});

export const adminListBusinessesQuerySchema = z.strictObject({
  search: z
    .string()
    .trim()
    .min(1, { message: "Enter at least one character to search." })
    .max(100, { message: "Search is limited to 100 characters." })
    .optional(),
  status: z
    .enum(["active", "suspended", "payments_paused"])
    .optional(),
  subscriptionStatus: z.enum(SUBSCRIPTION_STATUSES).optional(),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const adminListWebhookEventsQuerySchema = z
  .strictObject({
    outcome: z.enum(WEBHOOK_OUTCOMES).optional(),
    eventType: z.string().trim().min(1).max(80).optional(),
    tenantId: z
      .string()
      .regex(/^[a-f\d]{24}$/i, { message: "Choose a valid business" })
      .optional(),
    reference: z.string().trim().min(1).max(100).optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .refine((query) => !(query.from && query.to && query.from > query.to), {
    message: "The start of the range must come before the end.",
  });

const isoBirthDateSchema = z
  .string({ message: "Enter your date of birth." })
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, {
    message: "Use the date picker to choose your date of birth.",
  })
  .refine(
    (value) => {
      const [year, month, day] = value.split("-").map(Number);
      const date = new Date(Date.UTC(year, month - 1, day));
      if (
        date.getUTCFullYear() !== year ||
        date.getUTCMonth() !== month - 1 ||
        date.getUTCDate() !== day
      ) {
        return false;
      }
      return date.getTime() <= Date.now();
    },
    { message: "Enter a valid date of birth." },
  );

/** Tier 1 identity verification submission (raw BVN/NIN is never stored). */
export const verificationSubmitSchema = z.strictObject({
  idType: z.enum(VERIFICATION_ID_TYPES, {
    message: "Choose BVN or NIN.",
  }),
  idNumber: z
    .string({ message: "Enter your 11-digit number." })
    .trim()
    .regex(/^\d{11}$/, { message: "Enter the 11-digit number." }),
  fullName: z
    .string({ message: "Enter your full name as it appears on your ID." })
    .trim()
    .min(3, { message: "Enter your full name." })
    .max(120, { message: "Full name is too long." }),
  dateOfBirth: isoBirthDateSchema,
});

export const adminVerificationIdParamSchema = z.strictObject({
  submissionId: z
    .string({ message: "Choose a verification" })
    .regex(/^[a-f\d]{24}$/i, { message: "Choose a valid verification" }),
});

export const adminListVerificationsQuerySchema = z.strictObject({
  status: z
    .enum(["manual_review", "pending", "verified", "rejected", "all"])
    .default("manual_review"),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const adminApproveVerificationSchema = z.strictObject({
  reason: adminControlOptionalReasonSchema,
  confirmation: adminControlConfirmationSchema("APPROVE"),
});

export const adminRejectVerificationSchema = z.strictObject({
  reason: adminControlRequiredReasonSchema,
  confirmation: adminControlConfirmationSchema("REJECT"),
});

/** The same filters, plus an optional business (present = per-business). */
export const adminListAuditQuerySchema = z
  .strictObject({
    tenantId: z
      .string({ message: "Choose a business" })
      .regex(/^[a-f\d]{24}$/i, { message: "Choose a valid business" })
      .optional(),
    group: z.enum(AUDIT_GROUP_IDS).optional(),
    action: z.enum(AUDIT_ACTIONS).optional(),
    actorId: z
      .string({ message: "Choose a user" })
      .regex(/^[a-f\d]{24}$/i, { message: "Invalid user" })
      .optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .refine((query) => !(query.from && query.to && query.from > query.to), {
    message: "The start of the range must come before the end.",
  });
