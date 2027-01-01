import { z } from "zod";
import { STAFF_ROLES } from "./admin";

export const STORE_CATEGORY_TYPES = [
  "fabrics",
  "electronics",
  "phones",
  "provision",
  "fashion",
  "footwear",
  "bags",
  "cosmetics",
  "jewelry",
  "foodstuff",
  "beverages",
  "home",
  "furniture",
  "hardware",
  "building",
  "automotive",
  "pharmacy",
  "stationery",
  "agriculture",
  "services",
] as const;

export const STORE_TYPES = ["shop", "warehouse"] as const;

export const PRODUCT_SELLING_UNITS = [
  "piece",
  "bundle",
  "carton",
  "pack",
  "yard",
  "bag",
] as const;

export const MAX_PRODUCT_IMAGES = 5;
export const MAX_PRODUCT_PRICE_BREAKS = 20;

export const deleteAccountSchema = z.strictObject({
  password: z.string().min(1, { message: "Password is required" }),
  confirmation: z.string().superRefine((value, context) => {
    if (value !== "DELETE") {
      context.addIssue({
        code: "custom",
        message: "Type DELETE to confirm account deletion.",
      });
    }
  }),
});

export const createStoreSchema = z.strictObject({
  businessName: z
    .string({ message: "Business name is required" })
    .trim()
    .min(2, { message: "Business name must be at least 2 characters" })
    .max(120, { message: "Business name must be at most 120 characters" }),
  category: z
    .array(z.enum(STORE_CATEGORY_TYPES))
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
    .max(1_000_000, { message: "Low-stock threshold is too large" })
    .optional(),
  leadTimeDays: z
    .number({ message: "Enter a valid restock lead time" })
    .int({ message: "Restock lead time must be a whole number of days" })
    .min(1, { message: "Restock lead time must be at least 1 day" })
    .max(365, { message: "Restock lead time is too long" })
    .optional(),
});

// The form collects naira; the API stores integer kobo.
const productPriceSchema = z
  .number({ message: "Enter a valid product price" })
  .min(0, { message: "Product price cannot be negative" })
  .max(10_000_000, { message: "Product price is too large" })
  .refine(
    (value) =>
      Number.isFinite(value) &&
      Math.abs(value * 100 - Math.round(value * 100)) < 1e-6,
    { message: "Use at most 2 decimal places" },
  );

const productPriceBreakSchema = z.strictObject({
  minimumQuantity: z
    .number({ message: "Enter a valid quantity" })
    .int({ message: "Break quantity must be a whole number" })
    .min(2, { message: "A price break must start at 2 or more units" })
    .max(1_000_000, { message: "Break quantity is too large" }),
  unitPrice: productPriceSchema,
});

export const MAX_VARIANT_AXES = 3;
export const MAX_VARIANT_VALUES_PER_AXIS = 10;
export const MAX_PRODUCT_VARIANTS = 50;

export const variantAxisSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(40),
    values: z
      .array(z.string().trim().min(1).max(60))
      .min(1)
      .max(MAX_VARIANT_VALUES_PER_AXIS),
  })
  .superRefine((axis, context) => {
    const values = axis.values.map((value) => value.toLowerCase());
    if (new Set(values).size !== values.length) {
      context.addIssue({
        code: "custom",
        path: ["values"],
        message: "Option values must be unique.",
      });
    }
  });

const koboPriceSchema = z
  .number({ message: "Enter a valid price" })
  .int()
  .min(0)
  .max(10_000_000);

export const variantRequestSchema = z.strictObject({
  key: z.string().trim().min(1).max(200),
  options: z.record(z.string().trim().min(1), z.string().trim().min(1)),
  sku: z.string().trim().max(80).optional(),
  prices: z.strictObject({
    retailPriceKobo: koboPriceSchema,
    semiWholesalePriceKobo: koboPriceSchema.optional(),
    bulkImporterPriceKobo: koboPriceSchema.optional(),
  }),
  priceBreaks: z
    .array(
      z.strictObject({
        minimumQuantity: z.number().int().min(2).max(1_000_000),
        unitPriceKobo: koboPriceSchema,
      }),
    )
    .max(MAX_PRODUCT_PRICE_BREAKS),
  stockByLocation: z
    .array(
      z.strictObject({
        storeId: z.string().regex(/^[a-f\d]{24}$/i),
        quantity: z.number().int().min(0),
        condition: z.enum(["new", "damaged"]).optional(),
        binLocation: z.string().trim().max(40).optional(),
      }),
    )
    .min(1),
  images: z
    .array(
      z.strictObject({
        url: z.url(),
        publicId: z.string().min(1),
        position: z.number().int().min(0),
        srcSet: z.string().optional(),
        thumbnailUrl: z.url().optional(),
      }),
    )
    .max(MAX_PRODUCT_IMAGES),
  costPriceKobo: koboPriceSchema.optional(),
});

export const variantPayloadSchema = z
  .strictObject({
    variantAxes: z.array(variantAxisSchema).max(MAX_VARIANT_AXES),
    variants: z
      .array(variantRequestSchema)
      .min(1)
      .max(MAX_PRODUCT_VARIANTS),
  })
  .superRefine((payload, context) => {
    const combinations = payload.variantAxes.reduce(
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
  });

export const createProductSchema = z.strictObject({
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
  retailPrice: productPriceSchema,
  semiWholesalePrice: productPriceSchema.optional(),
  bulkImporterPrice: productPriceSchema.optional(),
  // What the product costs to stock; shown as profit beside each price.
  costPrice: productPriceSchema.optional(),
  priceBreaks: z
    .array(productPriceBreakSchema)
    .max(MAX_PRODUCT_PRICE_BREAKS, {
      message: `Add at most ${MAX_PRODUCT_PRICE_BREAKS} quantity price breaks.`,
    })
    .default([])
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
    }),
  stockByLocation: z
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
        condition: z.enum(["new", "damaged"]).optional(),
        binLocation: z.string().trim().max(40).optional(),
      }),
    )
    .min(1, { message: "Add opening stock for at least one location." }),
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
  betaAgreementVersion: z
    .string()
    .trim()
    .max(64, { message: "Invalid Beta Agreement version" })
    .optional(),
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

export const loginSchema = z.object({
  identifier: loginIdentifierSchema,
  password: z.string().min(1, { message: "Password is required" }),
});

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

export const dispatchTransferFormSchema = z.strictObject({
  expectedArrivalAt: z.string().optional(),
  carrier: z.enum(["own_staff", "dispatch_rider"]).optional(),
  courierName: z.string().trim().max(80).optional(),
  courierPhone: z.string().trim().max(30).optional(),
  trackingNumber: z.string().trim().max(80).optional(),
  note: z.string().trim().max(280).optional(),
});

export const receiveTransferFormSchema = z.strictObject({
  receivedQuantity: z
    .number({ message: "Enter how many units arrived" })
    .int({ message: "Arrived quantity must be a whole number" })
    .min(0, { message: "Arrived quantity cannot be negative" }),
  damagedQuantity: z
    .number({ message: "Enter how many units arrived damaged" })
    .int({ message: "Damaged quantity must be a whole number" })
    .min(0, { message: "Damaged quantity cannot be negative" }),
  note: z.string().trim().max(280).optional(),
});

export const cancelTransferFormSchema = z.strictObject({
  reason: z.string().trim().max(280).optional(),
});

export const customerFormSchema = z.strictObject({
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
  email: z
    .string()
    .trim()
    .max(160)
    .refine((value) => !value || z.email().safeParse(value).success, {
      message: "Enter a valid email address",
    }),
  notes: z.string().trim().max(500),
  priceProfile: z.enum(["retail", "semiWholesale", "bulkImporter"]),
  creditLimit: z
    .string()
    .trim()
    .refine(
      (value) =>
        !value || (Number.isFinite(Number(value)) && Number(value) >= 0),
      { message: "Enter a valid credit limit" },
    ),
});

export const invoiceItemFormSchema = z.strictObject({
  productId: z
    .string()
    .regex(/^[a-f\d]{24}$/i, { message: "Choose a product" }),
  variantKey: z.string(),
  quantity: z
    .string()
    .trim()
    .min(1, { message: "Enter a quantity" })
    .refine((value) => Number.isInteger(Number(value)) && Number(value) > 0, {
      message: "Quantity must be a whole number of at least 1",
    }),
  unitPrice: z
    .string()
    .trim()
    .refine(
      (value) =>
        !value || (Number.isFinite(Number(value)) && Number(value) >= 0),
      { message: "Enter a valid price" },
    ),
});

export const invoiceFormSchema = z
  .strictObject({
    customerId: z
      .string()
      .regex(/^[a-f\d]{24}$/i, { message: "Choose a customer" }),
    storeId: z
      .string()
      .regex(/^[a-f\d]{24}$/i, { message: "Choose a location" }),
    items: z
      .array(invoiceItemFormSchema)
      .min(1, { message: "Add at least one product" })
      .max(10, { message: "Add at most 10 items" }),
    discount: z
      .string()
      .trim()
      .refine(
        (value) =>
          !value || (Number.isFinite(Number(value)) && Number(value) >= 0),
        { message: "Enter a valid discount" },
      ),
    dueDate: z.string(),
    note: z.string().trim().max(500),
    carryPreviousBalance: z.boolean(),
    overrideCreditLimit: z.boolean(),
    overrideReason: z.string().trim().max(280),
  })
  .superRefine((values, context) => {
    if (values.overrideCreditLimit && !values.overrideReason) {
      context.addIssue({
        code: "custom",
        path: ["overrideReason"],
        message: "Give a reason for overriding the credit limit",
      });
    }
  });

export const invoicePaymentFormSchema = z.strictObject({
  amount: z
    .string()
    .trim()
    .min(1, { message: "Enter the amount" })
    .refine((value) => Number.isFinite(Number(value)) && Number(value) > 0, {
      message: "Enter a valid amount",
    }),
  method: z.enum(["cash", "manual"]),
  note: z.string().trim().max(280),
});

export const paymentRefundFormSchema = z.strictObject({
  amount: z
    .string()
    .trim()
    .min(1, { message: "Enter the amount" })
    .refine((value) => Number.isFinite(Number(value)) && Number(value) > 0, {
      message: "Enter a valid amount",
    }),
  method: z.enum(["bank-transfer", "cash", "paystack"]),
  note: z.string().trim().max(280),
});

export const businessProfileFormSchema = z.strictObject({
  businessName: createStoreSchema.shape.businessName,
  address: createStoreSchema.shape.address,
  category: createStoreSchema.shape.category,
});

export const payoutAccountFormSchema = z.strictObject({
  bankCode: z
    .string({ message: "Choose a bank" })
    .min(1, { message: "Choose a bank" }),
  accountNumber: z
    .string({ message: "Account number is required" })
    .trim()
    .regex(/^\d{10}$/, { message: "Enter a 10-digit account number" }),
});

export const supplierFormSchema = z.strictObject({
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
  email: z
    .string()
    .trim()
    .max(160)
    .refine((value) => !value || z.email().safeParse(value).success, {
      message: "Enter a valid email address",
    }),
  address: z.string().trim().max(200),
  notes: z.string().trim().max(500),
});

export const purchaseOrderItemFormSchema = z.strictObject({
  productId: z
    .string()
    .regex(/^[a-f\d]{24}$/i, { message: "Choose a product" }),
  variantKey: z.string(),
  quantity: z
    .string()
    .trim()
    .min(1, { message: "Enter a quantity" })
    .refine(
      (value) =>
        Number.isInteger(Number(value)) &&
        Number(value) > 0 &&
        Number(value) <= 1_000_000,
      { message: "Quantity must be a whole number of at least 1" },
    ),
  unitCost: z
    .string()
    .trim()
    .refine(
      (value) =>
        !value || (Number.isFinite(Number(value)) && Number(value) >= 0),
      { message: "Enter a valid cost" },
    ),
});

export const teamInviteFormSchema = z.strictObject({
  email: z.email({ message: "Enter a valid email address" }),
  role: z.enum(["manager", "staff"]),
  storeIds: z
    .array(z.string().min(1))
    .min(1, { message: "Choose at least one location" })
    .max(100),
});

export const teamMemberAccessSchema = z.strictObject({
  storeIds: z
    .array(z.string().min(1))
    .min(1, { message: "Choose at least one location" })
    .max(100),
});

export const purchaseOrderFormSchema = z.strictObject({
  supplierId: z
    .string()
    .regex(/^[a-f\d]{24}$/i, { message: "Choose a supplier" }),
  storeId: z
    .string()
    .regex(/^[a-f\d]{24}$/i, { message: "Choose a delivery location" }),
  items: z
    .array(purchaseOrderItemFormSchema)
    .min(1, { message: "Add at least one product" })
    .max(100, { message: "Add at most 100 items" }),
  expectedDate: z.string(),
  note: z.string().trim().max(500),
});

export const adminTwoFactorCodeSchema = z.strictObject({
  code: z
    .string({ message: "Enter the 6-digit code" })
    .trim()
    .regex(/^\d{6}$/, { message: "Enter the 6-digit code" }),
});

export const adminBackupCodeSchema = z.strictObject({
  code: z
    .string({ message: "Enter a backup code" })
    .trim()
    .min(6, { message: "Enter a backup code" })
    .max(40, { message: "Enter a backup code" }),
});

export const adminSetupPasswordSchema = z.strictObject({
  password: z
    .string({ message: "Password is required" })
    .min(1, { message: "Password is required" }),
});

/** Shared reason/confirmation rules for the super-admin business controls. */
const ADMIN_CONTROL_REASON_MESSAGE = "Enter a reason of up to 300 characters.";

const adminControlRequiredReasonSchema = z
  .string({ message: ADMIN_CONTROL_REASON_MESSAGE })
  .trim()
  .min(1, { message: ADMIN_CONTROL_REASON_MESSAGE })
  .max(300, { message: ADMIN_CONTROL_REASON_MESSAGE });

// Optional reason may start blank in the form; the request builder omits a
// blank value so the server never receives `reason: ""`.
const adminControlOptionalReasonSchema = z
  .string({ message: ADMIN_CONTROL_REASON_MESSAGE })
  .trim()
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

/** Platform staff management schemas (mirror server validations). */
export const adminCreateStaffSchema = z.strictObject({
  name: z
    .string({ message: "Enter the staff member's name." })
    .trim()
    .min(2, { message: "Name must be at least 2 characters." })
    .max(120, { message: "Name must be at most 120 characters." }),
  email: z.email({ message: "Enter a valid email address" }),
  role: z.enum(STAFF_ROLES, { message: "Choose admin or super_admin." }),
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

/** Phase 3 support action schemas (mirror server validations). */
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

/** Tier 1 identity verification (mirror server validation). */
export const verificationSubmitSchema = z.strictObject({
  idType: z.enum(["BVN", "NIN"], { message: "Choose BVN or NIN." }),
  idNumber: z
    .string({ message: "Enter your 11-digit number." })
    .trim()
    .regex(/^\d{11}$/, { message: "Enter the 11-digit number." }),
  fullName: z
    .string({ message: "Enter your full name as it appears on your ID." })
    .trim()
    .min(3, { message: "Enter your full name." })
    .max(120, { message: "Full name is too long." }),
  dateOfBirth: z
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
    ),
});

export const adminApproveVerificationSchema = z.strictObject({
  reason: adminControlOptionalReasonSchema,
  confirmation: adminControlConfirmationSchema("APPROVE"),
});

export const adminRejectVerificationSchema = z.strictObject({
  reason: adminControlRequiredReasonSchema,
  confirmation: adminControlConfirmationSchema("REJECT"),
});
