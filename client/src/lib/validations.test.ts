import { describe, expect, it } from "vitest";
import {
  businessProfileFormSchema,
  cancelTransferFormSchema,
  createProductSchema,
  createStoreSchema,
  customerFormSchema,
  deleteAccountSchema,
  dispatchTransferFormSchema,
  forgotPasswordSchema,
  invoiceFormSchema,
  invoiceItemFormSchema,
  invoicePaymentFormSchema,
  loginSchema,
  payoutAccountFormSchema,
  paymentRefundFormSchema,
  receiveTransferFormSchema,
  resendOtpSchema,
  resetPasswordSchema,
  signUpSchema,
  teamInviteFormSchema,
  teamMemberAccessSchema,
  variantAxisSchema,
  variantPayloadSchema,
  verifyEmailSchema,
} from "./validations";

const storeId = "0123456789abcdef01234567";

const validStore = {
  businessName: "Ada Fabrics",
  category: ["fabrics"],
  address: "12 Balogun Street, Lagos",
  store: {
    shop: "shop",
    location: "Balogun",
    landmark: "Beside the bank",
  },
};

const validProduct = {
  name: "Ankara fabric",
  category: "fabrics",
  sellingUnit: "yard",
  retailPrice: 2500,
  stockByLocation: [{ storeId, quantity: 10 }],
};

const validVariant = {
  key: "color:red",
  options: { color: "red" },
  prices: { retailPriceKobo: 250_000 },
  priceBreaks: [],
  stockByLocation: [{ storeId, quantity: 4 }],
  images: [],
};

describe("account and auth schemas", () => {
  it("requires DELETE confirmation and a password", () => {
    expect(deleteAccountSchema.safeParse({ password: "x", confirmation: "DELETE" }).success).toBe(true);
    const wrong = deleteAccountSchema.safeParse({ password: "x", confirmation: "delete" });
    expect(wrong.success).toBe(false);
    if (!wrong.success) {
      expect(wrong.error.issues[0].message).toContain("DELETE");
    }
    expect(deleteAccountSchema.safeParse({ password: "", confirmation: "DELETE" }).success).toBe(false);
  });

  it("validates login identifiers as email or Nigerian phone format", () => {
    expect(loginSchema.safeParse({ identifier: "owner@example.com", password: "pass" }).success).toBe(true);
    expect(loginSchema.safeParse({ identifier: "+2348012345678", password: "pass" }).success).toBe(true);
    expect(loginSchema.safeParse({ identifier: "not-an-email", password: "pass" }).success).toBe(false);
    expect(loginSchema.safeParse({ identifier: "owner@example.com", password: "" }).success).toBe(false);
  });

  it("enforces password strength on sign-up and reset", () => {
    const base = {
      name: "Ada Obi",
      email: "ada@example.com",
      password: "StrongPass1!",
      phone: "+2348012345678",
    };
    expect(signUpSchema.safeParse(base).success).toBe(true);
    expect(signUpSchema.safeParse({ ...base, betaAgreementVersion: "beta-2027-01" }).success).toBe(true);
    const blankVersion = signUpSchema.safeParse({ ...base, betaAgreementVersion: "   " });
    expect(blankVersion.success).toBe(true);
    if (blankVersion.success) {
      expect(blankVersion.data.betaAgreementVersion).toBe("");
    }
    expect(signUpSchema.safeParse({ ...base, betaAgreementVersion: "x".repeat(65) }).success).toBe(false);
    expect(signUpSchema.safeParse({ ...base, password: "weakpass" }).success).toBe(false);
    expect(signUpSchema.safeParse({ ...base, phone: "08012345678" }).success).toBe(false);
    expect(signUpSchema.safeParse({ ...base, email: "not-email" }).success).toBe(false);
    expect(resetPasswordSchema.safeParse({ password: "StrongPass1!" }).success).toBe(true);
    expect(resetPasswordSchema.safeParse({ password: "weak" }).success).toBe(false);
    expect(forgotPasswordSchema.safeParse({ email: "ada@example.com" }).success).toBe(true);
    expect(
      forgotPasswordSchema.safeParse({ email: "ada@example.com", portal: "admin" }).success,
    ).toBe(true);
    expect(
      forgotPasswordSchema.safeParse({ email: "ada@example.com", portal: "trader" }).success,
    ).toBe(false);
    expect(forgotPasswordSchema.safeParse({ email: "bad" }).success).toBe(false);
    expect(resendOtpSchema.safeParse({ email: "ada@example.com" }).success).toBe(true);
    expect(verifyEmailSchema.safeParse({ otp: "123456" }).success).toBe(true);
    expect(verifyEmailSchema.safeParse({ otp: "123" }).success).toBe(false);
  });
});

describe("business, product and variant schemas", () => {
  it("validates store creation and rejects unknown or out-of-range fields", () => {
    expect(createStoreSchema.safeParse(validStore).success).toBe(true);
    expect(
      createStoreSchema.safeParse({
        ...validStore,
        category: [],
      }).success,
    ).toBe(false);
    expect(
      createStoreSchema.safeParse({
        ...validStore,
        store: { ...validStore.store, shop: "kiosk" },
      }).success,
    ).toBe(false);
    expect(
      createStoreSchema.safeParse({
        ...validStore,
        leadTimeDays: 0,
      }).success,
    ).toBe(false);
    expect(
      createStoreSchema.safeParse({
        ...validStore,
        lowStockThreshold: -1,
      }).success,
    ).toBe(false);
    expect(
      createStoreSchema.safeParse({ ...validStore, extra: "nope" }).success,
    ).toBe(false);
  });

  it("validates product prices, breaks and opening stock", () => {
    expect(createProductSchema.safeParse(validProduct).success).toBe(true);
    expect(
      createProductSchema.safeParse({ ...validProduct, retailPrice: -1 }).success,
    ).toBe(false);
    expect(
      createProductSchema.safeParse({ ...validProduct, retailPrice: 10.123 }).success,
    ).toBe(false);
    expect(
      createProductSchema.safeParse({
        ...validProduct,
        priceBreaks: [
          { minimumQuantity: 2, unitPrice: 2400 },
          { minimumQuantity: 2, unitPrice: 2300 },
        ],
      }).success,
    ).toBe(false);
    expect(
      createProductSchema.safeParse({
        ...validProduct,
        stockByLocation: [],
      }).success,
    ).toBe(false);
    expect(
      createProductSchema.safeParse({
        ...validProduct,
        stockByLocation: [{ storeId, quantity: 1.5 }],
      }).success,
    ).toBe(false);
    expect(
      createProductSchema.safeParse({ ...validProduct, sellingUnit: "cup" }).success,
    ).toBe(false);
  });

  it("validates variant axes and rejects duplicate values case-insensitively", () => {
    expect(
      variantAxisSchema.safeParse({ name: "Color", values: ["Red", "Blue"] }).success,
    ).toBe(true);
    const duplicated = variantAxisSchema.safeParse({
      name: "Color",
      values: ["Red", "red"],
    });
    expect(duplicated.success).toBe(false);
    if (!duplicated.success) {
      expect(duplicated.error.issues[0].message).toContain("unique");
    }
  });

  it("validates variant payloads and caps generated combinations", () => {
    expect(
      variantPayloadSchema.safeParse({
        variantAxes: [{ name: "Size", values: ["S", "M"] }],
        variants: [validVariant],
      }).success,
    ).toBe(true);
    expect(
      variantPayloadSchema.safeParse({ variantAxes: [], variants: [] }).success,
    ).toBe(false);
    expect(
      variantPayloadSchema.safeParse({
        variantAxes: [{ name: "Size", values: ["S"] }],
        variants: [{ ...validVariant, stockByLocation: [] }],
      }).success,
    ).toBe(false);

    const manyAxes = Array.from({ length: 3 }, (_, index) => ({
      name: `Axis${index}`,
      values: Array.from({ length: 10 }, (_, value) => `v${value}`),
    }));
    const tooMany = variantPayloadSchema.safeParse({
      variantAxes: manyAxes,
      variants: [validVariant],
    });
    expect(tooMany.success).toBe(false);
    if (!tooMany.success) {
      expect(tooMany.error.issues[0].message).toContain("50");
    }
  });

  it("validates transfer payloads", () => {
    expect(dispatchTransferFormSchema.safeParse({}).success).toBe(true);
    expect(
      dispatchTransferFormSchema.safeParse({
        carrier: "dispatch_rider",
        courierName: "Tunde",
        note: "Fragile",
      }).success,
    ).toBe(true);
    expect(
      dispatchTransferFormSchema.safeParse({ carrier: "plane" }).success,
    ).toBe(false);
    expect(
      receiveTransferFormSchema.safeParse({
        receivedQuantity: 5,
        damagedQuantity: 1,
        note: "One torn",
      }).success,
    ).toBe(true);
    expect(
      receiveTransferFormSchema.safeParse({
        receivedQuantity: -1,
        damagedQuantity: 0,
      }).success,
    ).toBe(false);
    expect(cancelTransferFormSchema.safeParse({ reason: "Wrong branch" }).success).toBe(
      true,
    );
    expect(
      cancelTransferFormSchema.safeParse({ reason: "x".repeat(281) }).success,
    ).toBe(false);
  });
});

describe("team access schemas", () => {
  it("requires at least one location when inviting or reassigning", () => {
    expect(
      teamInviteFormSchema.safeParse({
        email: "ada@example.com",
        role: "staff",
        storeIds: [storeId],
      }).success,
    ).toBe(true);
    const noLocations = teamInviteFormSchema.safeParse({
      email: "ada@example.com",
      role: "staff",
      storeIds: [],
    });
    expect(noLocations.success).toBe(false);
    expect(
      teamMemberAccessSchema.safeParse({ storeIds: [] }).success,
    ).toBe(false);
    expect(
      teamMemberAccessSchema.safeParse({ storeIds: [storeId] }).success,
    ).toBe(true);
  });
});

describe("customer, invoice, payment and settings schemas", () => {
  const validCustomer = {
    name: "Ada Obi",
    phone: "+2348012345678",
    email: "ada@example.com",
    notes: "",
    priceProfile: "retail",
    creditLimit: "50000",
  };

  it("validates customer details and optional email/limit", () => {
    expect(customerFormSchema.safeParse(validCustomer).success).toBe(true);
    expect(
      customerFormSchema.safeParse({ ...validCustomer, email: "", creditLimit: "" })
        .success,
    ).toBe(true);
    expect(
      customerFormSchema.safeParse({ ...validCustomer, email: "not-email" }).success,
    ).toBe(false);
    expect(
      customerFormSchema.safeParse({ ...validCustomer, creditLimit: "-1" }).success,
    ).toBe(false);
    expect(
      customerFormSchema.safeParse({ ...validCustomer, priceProfile: "vip" }).success,
    ).toBe(false);
  });

  it("validates invoice items and forms", () => {
    const item = {
      productId: storeId,
      variantKey: "default",
      quantity: "2",
      unitPrice: "2500",
    };
    expect(invoiceItemFormSchema.safeParse(item).success).toBe(true);
    expect(invoiceItemFormSchema.safeParse({ ...item, quantity: "0" }).success).toBe(false);
    expect(invoiceItemFormSchema.safeParse({ ...item, quantity: "1.5" }).success).toBe(false);
    expect(invoiceItemFormSchema.safeParse({ ...item, productId: "bad" }).success).toBe(false);
    expect(invoiceItemFormSchema.safeParse({ ...item, unitPrice: "-5" }).success).toBe(false);

    const invoice = {
      customerId: storeId,
      storeId,
      items: [item],
      discount: "0",
      dueDate: "2026-12-31",
      note: "",
      carryPreviousBalance: false,
      overrideCreditLimit: false,
      overrideReason: "",
    };
    expect(invoiceFormSchema.safeParse(invoice).success).toBe(true);
    expect(
      invoiceFormSchema.safeParse({ ...invoice, items: [] }).success,
    ).toBe(false);
    expect(
      invoiceFormSchema.safeParse({
        ...invoice,
        overrideCreditLimit: true,
        overrideReason: "",
      }).success,
    ).toBe(false);
    expect(
      invoiceFormSchema.safeParse({
        ...invoice,
        overrideCreditLimit: true,
        overrideReason: "Long-standing customer",
      }).success,
    ).toBe(true);
    expect(
      invoiceFormSchema.safeParse({ ...invoice, discount: "-1" }).success,
    ).toBe(false);
  });

  it("validates payment and refund amounts and methods", () => {
    expect(
      invoicePaymentFormSchema.safeParse({
        amount: "1000",
        method: "cash",
        note: "",
      }).success,
    ).toBe(true);
    expect(
      invoicePaymentFormSchema.safeParse({
        amount: "0",
        method: "cash",
        note: "",
      }).success,
    ).toBe(false);
    expect(
      invoicePaymentFormSchema.safeParse({
        amount: "1000",
        method: "card",
        note: "",
      }).success,
    ).toBe(false);
    expect(
      paymentRefundFormSchema.safeParse({
        amount: "500",
        method: "bank-transfer",
        note: "Overpayment",
      }).success,
    ).toBe(true);
    expect(
      paymentRefundFormSchema.safeParse({
        amount: "abc",
        method: "cash",
        note: "",
      }).success,
    ).toBe(false);
  });

  it("validates business profile and payout account", () => {
    expect(
      businessProfileFormSchema.safeParse({
        businessName: "Ada Fabrics",
        address: "12 Balogun Street, Lagos",
        category: ["fabrics"],
      }).success,
    ).toBe(true);
    expect(
      businessProfileFormSchema.safeParse({
        businessName: "A",
        address: "12 Balogun Street, Lagos",
        category: ["fabrics"],
      }).success,
    ).toBe(false);
    expect(
      payoutAccountFormSchema.safeParse({
        bankCode: "058",
        accountNumber: "0123456789",
      }).success,
    ).toBe(true);
    expect(
      payoutAccountFormSchema.safeParse({
        bankCode: "",
        accountNumber: "12345",
      }).success,
    ).toBe(false);
  });
});
