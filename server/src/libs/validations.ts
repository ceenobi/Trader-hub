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
  DEFAULT_LOW_STOCK_THRESHOLD,
  MAX_LOW_STOCK_THRESHOLD,
  STORE_TYPES,
} from "../types/store.js";
import { BILLING_PLAN_IDS } from "../types/subscription.js";
import { INVITABLE_TENANT_ROLES } from "../types/tenant.js";
import {
  CUSTOMER_PRICE_PROFILES,
} from "../types/customer.js";
import { INVOICE_STATUSES } from "../types/invoice.js";

export const subscriptionCheckoutSchema = z.strictObject({
  planId: z.enum(BILLING_PLAN_IDS, {
    message: "Choose a valid subscription plan.",
  }),
});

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
  })
  .refine((body) => Object.keys(body).length > 0, {
    message: "Provide at least one field to update.",
  });

const isSupportedProductImage = (value: string): boolean => {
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
  .refine(isSupportedProductImage, {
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

export const createTenantInviteSchema = z.strictObject({
  email: z.email({ message: "Enter a valid email address" }),
  role: z.enum(INVITABLE_TENANT_ROLES, {
    message: "Choose a valid team role",
  }),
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
});

export const updateTenantMemberSchema = z.strictObject({
  role: z.enum(["manager", "staff"], {
    message: "Choose a valid team role",
  }),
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
