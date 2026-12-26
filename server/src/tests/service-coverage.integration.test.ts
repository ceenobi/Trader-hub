import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { Types } from "mongoose";

const connectTestDb = async () => (await import("./test-db.js")).connectTestDb();

const baseStore = async (
  tenantId: Types.ObjectId,
  owner: Types.ObjectId,
  name = "Main Shop",
  isDefault = true,
) => {
  const { default: storeModel } = await import("../models/store.model.js");
  return storeModel.create({
    tenantId,
    owner,
    businessName: "Test Business",
    category: ["fabrics"],
    address: "12 Balogun Street, Lagos",
    store: { shop: "shop", location: name, landmark: "Near market" },
    lowStockThreshold: 10,
    leadTimeDays: 7,
    isDefault,
  });
};

const makeProduct = async ({
  tenantId,
  storeId,
  name = "Ankara",
  stock = [{ storeId, quantity: 10 }],
  reorderPoints = [],
  createdAt,
  variants = [],
  variantAxes = [],
}: {
  tenantId: Types.ObjectId;
  storeId: Types.ObjectId;
  name?: string;
  stock?: Array<{
    storeId: Types.ObjectId;
    quantity: number;
    condition?: "new" | "damaged";
  }>;
  reorderPoints?: Array<{ storeId: Types.ObjectId; value: number }>;
  createdAt?: Date;
  variants?: unknown[];
  variantAxes?: unknown[];
}) => {
  const { default: productModel } = await import("../models/product.model.js");
  const product = await productModel.create({
    tenantId,
    storeId,
    name,
    category: "fabrics",
    sellingUnit: "yard",
    prices: {
      retailPriceKobo: 250_000,
      semiWholesalePriceKobo: 230_000,
      bulkImporterPriceKobo: 210_000,
    },
    priceBreaks: [],
    stockByLocation: stock.map((row) => ({
      storeId: row.storeId,
      quantity: row.quantity,
      condition: row.condition ?? "new",
    })),
    reorderPoints,
    costPriceKobo: 100_000,
    unitPriceKobo: 250_000,
    quantityInStock: stock
      .filter((row) => (row.condition ?? "new") === "new")
      .reduce((total, row) => total + row.quantity, 0),
    damagedQuantity: stock
      .filter((row) => row.condition === "damaged")
      .reduce((total, row) => total + row.quantity, 0),
    images: [],
    variants,
    variantAxes,
  });
  if (createdAt) {
    await productModel.collection.updateOne(
      { _id: product._id },
      { $set: { createdAt } },
    );
  }
  return product;
};

const createSale = async ({
  tenantId,
  storeId,
  createdBy,
  customerId,
  customerName = "Ada Customer",
  items,
  status = "sent",
  createdAt,
}: {
  tenantId: Types.ObjectId;
  storeId: Types.ObjectId;
  createdBy: Types.ObjectId;
  customerId?: Types.ObjectId;
  customerName?: string;
  items: Array<{
    productId: Types.ObjectId;
    name: string;
    quantity: number;
    unitPriceKobo: number;
    costUnitPriceKobo?: number;
  }>;
  status?: "draft" | "sent" | "partial" | "paid" | "void";
  createdAt?: Date;
}) => {
  const { default: invoiceModel } = await import("../models/invoice.model.js");
  const lines = items.map((item) => ({
    productId: item.productId,
    name: item.name,
    quantity: item.quantity,
    catalogueUnitPriceKobo: item.unitPriceKobo,
    unitPriceKobo: item.unitPriceKobo,
    lineTotalKobo: item.unitPriceKobo * item.quantity,
    ...(item.costUnitPriceKobo !== undefined && {
      costUnitPriceKobo: item.costUnitPriceKobo,
    }),
  }));
  const totalKobo = lines.reduce((sum, line) => sum + line.lineTotalKobo, 0);
  const invoice = await invoiceModel.create({
    tenantId,
    ...(customerId && { customerId }),
    storeId,
    number: `INV-${randomUUID().slice(0, 8)}`,
    tokenHash: randomUUID(),
    createdBy,
    customerSnapshot: { name: customerName, phone: "+2348000000000" },
    items: lines,
    subtotalKobo: totalKobo,
    totalKobo,
    amountPaidKobo: status === "paid" ? totalKobo : 0,
    balanceKobo: status === "paid" ? 0 : totalKobo,
    status,
    events: [],
  });
  if (createdAt) {
    await invoiceModel.collection.updateOne(
      { _id: invoice._id },
      { $set: { createdAt } },
    );
  }
  return invoice;
};

test("service coverage: sales velocity, product/location performance, reports and notifications", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      fixtures,
      { default: productModel },
      { default: storeModel },
      { default: tenantModel },
      { default: customerModel },
      { default: invoiceModel },
      { default: paymentModel },
      {
        newStockByStore,
        getSoldIndex,
        estimateProductLocations,
      },
      { getProductSalesService },
      { getLocationPerformanceService },
      { getProfitReportService, exportReportCsvService },
      notificationFeed,
      { listNotificationsService },
      locationActivity,
      stockAdjustment,
      inviteService,
      invitationModule,
      { default: memberModel },
      { default: auditLogModel },
      { default: authUserModel },
      { hashToken },
      paymentService,
    ] = await Promise.all([
      import("./fixtures.js"),
      import("../models/product.model.js"),
      import("../models/store.model.js"),
      import("../models/tenant.model.js"),
      import("../models/customer.model.js"),
      import("../models/invoice.model.js"),
      import("../models/payment.model.js"),
      import("../services/sales-velocity.service.js"),
      import("../services/product-sales.service.js"),
      import("../services/location-performance.service.js"),
      import("../services/report.service.js"),
      import("../services/notification-feed.service.js"),
      import("../services/notification.service.js"),
      import("../services/location-activity.service.js"),
      import("../services/stock-adjustment.service.js"),
      import("../services/invite.service.js"),
      import("../models/invitation.model.js"),
      import("../models/member.model.js"),
      import("../models/audit-log.model.js"),
      import("../models/auth-user.model.js"),
      import("../libs/utils.js"),
      import("../services/payment.service.js"),
    ]);

    await t.test("sales velocity and per-location run-out estimates", async () => {
      const owner = await fixtures.makeUser();
      const tenant = await fixtures.makeTenant({ owner: owner._id });
      const shop = await baseStore(tenant._id, owner._id, "Shop");
      const warehouse = await baseStore(tenant._id, owner._id, "Warehouse", false);
      const customer = await fixtures.makeCustomer({
        tenantId: tenant._id,
        createdBy: owner._id,
      });
      const createdAt = new Date(Date.now() - 40 * 86_400_000);
      const product = await makeProduct({
        tenantId: tenant._id,
        storeId: shop._id,
        stock: [
          { storeId: shop._id, quantity: 4 },
          { storeId: shop._id, quantity: 3, condition: "damaged" },
          { storeId: warehouse._id, quantity: 100 },
        ],
        createdAt,
      });

      assert.equal(
        newStockByStore([
          { storeId: shop._id, quantity: 4 },
          { storeId: shop._id, quantity: 3, condition: "damaged" },
          { storeId: shop._id, quantity: 2 },
        ]).get(shop._id.toString()),
        6,
      );

      const now = new Date();
      const sales = await Promise.all([
        createSale({
          tenantId: tenant._id,
          storeId: shop._id,
          createdBy: owner._id,
          customerId: customer._id,
          items: [{ productId: product._id, name: "Ankara", quantity: 30, unitPriceKobo: 250_000 }],
        }),
        createSale({
          tenantId: tenant._id,
          storeId: shop._id,
          createdBy: owner._id,
          customerId: customer._id,
          items: [{ productId: product._id, name: "Ankara", quantity: 20, unitPriceKobo: 250_000 }],
        }),
        createSale({
          tenantId: tenant._id,
          storeId: shop._id,
          createdBy: owner._id,
          customerId: customer._id,
          items: [{ productId: product._id, name: "Ankara", quantity: 10, unitPriceKobo: 250_000 }],
        }),
        createSale({
          tenantId: tenant._id,
          storeId: shop._id,
          createdBy: owner._id,
          customerId: customer._id,
          items: [{ productId: product._id, name: "Ankara", quantity: 100, unitPriceKobo: 250_000 }],
          status: "void",
        }),
      ]);
      assert.equal(sales.length, 4);

      const since = new Date(now.getTime() - 30 * 86_400_000);
      const soldIndex = await getSoldIndex({ since, tenantId: tenant._id });
      assert.equal(soldIndex.get(product._id.toString())?.get(shop._id.toString()), 60);

      const estimates = estimateProductLocations({
        product: {
          _id: product._id,
          stockByLocation: product.stockByLocation,
          createdAt,
        },
        soldIndex,
        thresholds: new Map([[shop._id.toString(), 10]]),
        leadTimes: new Map([[shop._id.toString(), 7]]),
      });
      const shopEstimate = estimates.find((row) => row.storeId === shop._id.toString());
      const warehouseEstimate = estimates.find(
        (row) => row.storeId === warehouse._id.toString(),
      );
      assert.ok(shopEstimate && warehouseEstimate);
      assert.equal(shopEstimate.quantity, 4);
      assert.equal(shopEstimate.threshold, 10);
      assert.equal(shopEstimate.leadTimeDays, 7);
      assert.equal(shopEstimate.estimate.basis, "velocity");
      assert.equal(shopEstimate.estimate.perDay, 2);
      assert.equal(shopEstimate.estimate.daysOfStockLeft, 2);
      assert.equal(warehouseEstimate.estimate.basis, "no_sales");
      assert.equal(warehouseEstimate.estimate.daysOfStockLeft, null);

      const invalidProduct = await getProductSalesService(
        tenant._id.toString(),
        "not-an-id",
      );
      assert.equal(invalidProduct.success, false);
      if (!invalidProduct.success) assert.equal(invalidProduct.status, 400);

      const missingProduct = await getProductSalesService(
        tenant._id.toString(),
        new Types.ObjectId().toString(),
      );
      assert.equal(missingProduct.success, false);
      if (!missingProduct.success) assert.equal(missingProduct.status, 404);

      const productSales = await getProductSalesService(
        tenant._id.toString(),
        product._id.toString(),
      );
      assert.equal(productSales.success, true);
      if (!productSales.success) return;
      assert.equal(productSales.sales.product.name, "Ankara");
      assert.equal(productSales.sales.windowDays, 30);
      assert.equal(productSales.sales.daily.length, 30);
      assert.equal(
        productSales.sales.daily.reduce((sum, day) => sum + day.quantity, 0),
        60,
      );
      assert.equal(productSales.sales.totals.quantity, 60);
      assert.equal(productSales.sales.totals.revenueKobo, 15_000_000);
      assert.ok(productSales.sales.totals.lastSoldAt);
      assert.equal(productSales.sales.recent.length, 3);
      assert.equal(productSales.sales.velocity.basis, "velocity");
      assert.equal(productSales.sales.velocity.totalQuantity, 104);
      const byStore = new Map(
        productSales.sales.velocity.byStore.map((row) => [row.storeId, row]),
      );
      assert.equal(byStore.get(shop._id.toString())?.quantity, 4);
      assert.equal(byStore.get(shop._id.toString())?.perDay, 2);
      assert.equal(byStore.get(warehouse._id.toString())?.quantity, 100);
      assert.equal(byStore.get(warehouse._id.toString())?.basis, "no_sales");

      // Previous-period sale for the location comparison.
      await createSale({
        tenantId: tenant._id,
        storeId: shop._id,
        createdBy: owner._id,
        customerId: customer._id,
        items: [{ productId: product._id, name: "Ankara", quantity: 5, unitPriceKobo: 250_000 }],
        createdAt: new Date(Date.now() - 40 * 86_400_000),
      });

      const invalidLocation = await getLocationPerformanceService(
        tenant._id.toString(),
        "bad-id",
      );
      assert.equal(invalidLocation.success, false);
      if (!invalidLocation.success) assert.equal(invalidLocation.status, 400);

      const missingLocation = await getLocationPerformanceService(
        tenant._id.toString(),
        new Types.ObjectId().toString(),
      );
      assert.equal(missingLocation.success, false);
      if (!missingLocation.success) assert.equal(missingLocation.status, 404);

      const performance = await getLocationPerformanceService(
        tenant._id.toString(),
        shop._id.toString(),
      );
      assert.equal(performance.success, true);
      if (!performance.success) return;
      assert.equal(performance.performance.store.name, "Shop");
      assert.equal(performance.performance.totals.unitsSold, 60);
      assert.equal(performance.performance.totals.revenueKobo, 15_000_000);
      assert.equal(performance.performance.totals.invoiceCount, 3);
      assert.equal(performance.performance.previous.unitsSold, 5);
      assert.equal(performance.performance.previous.invoiceCount, 1);
      assert.equal(performance.performance.daily.length, 30);
      assert.equal(performance.performance.atRiskCount, 1);
      assert.equal(performance.performance.products[0].name, "Ankara");
      assert.equal(performance.performance.products[0].quantity, 4);
      assert.equal(performance.performance.products[0].daysOfStockLeft, 2);

      // A per-location reorder point overrides the store threshold.
      const warehousePerformance = await getLocationPerformanceService(
        tenant._id.toString(),
        warehouse._id.toString(),
      );
      assert.equal(warehousePerformance.success, true);
      if (!warehousePerformance.success) return;
      assert.equal(warehousePerformance.performance.atRiskCount, 0);
      assert.equal(warehousePerformance.performance.products[0].quantity, 100);

      // Reorder point on the shop suppresses the stock-risk alert on the
      // current product even though the default threshold would flag it.
      await productModel.updateOne(
        { _id: product._id },
        { $set: { reorderPoints: [{ storeId: shop._id, value: 0 }] } },
      );
      const reorderCheck = await getLocationPerformanceService(
        tenant._id.toString(),
        shop._id.toString(),
      );
      assert.equal(reorderCheck.success, true);
      if (!reorderCheck.success) return;
      assert.equal(reorderCheck.performance.atRiskCount, 1);
    });

    await t.test("profit reports and CSV exports", async () => {
      const owner = await fixtures.makeUser();
      const tenant = await fixtures.makeTenant({ owner: owner._id });
      const store = await baseStore(tenant._id, owner._id);
      const customer = await fixtures.makeCustomer({
        tenantId: tenant._id,
        createdBy: owner._id,
        name: 'Ada "The" Trader, Ltd',
      });
      const productA = await makeProduct({
        tenantId: tenant._id,
        storeId: store._id,
        name: "Ankara",
      });
      const productB = await makeProduct({
        tenantId: tenant._id,
        storeId: store._id,
        name: "Lace",
      });

      await createSale({
        tenantId: tenant._id,
        storeId: store._id,
        createdBy: owner._id,
        customerId: customer._id,
        customerName: 'Ada "The" Trader, Ltd',
        status: "paid",
        items: [
          {
            productId: productA._id,
            name: "Ankara",
            quantity: 2,
            unitPriceKobo: 30_000,
            costUnitPriceKobo: 10_000,
          },
          {
            productId: productB._id,
            name: "Lace",
            quantity: 1,
            unitPriceKobo: 10_000,
          },
        ],
      });
      await createSale({
        tenantId: tenant._id,
        storeId: store._id,
        createdBy: owner._id,
        customerId: customer._id,
        customerName: "Void Customer",
        status: "void",
        items: [
          {
            productId: productA._id,
            name: "Ankara",
            quantity: 5,
            unitPriceKobo: 30_000,
            costUnitPriceKobo: 10_000,
          },
        ],
      });

      const report = await getProfitReportService(tenant._id.toString(), "month");
      assert.equal(report.totals.units, 3);
      assert.equal(report.totals.revenueKobo, 70_000);
      assert.equal(report.totals.costedRevenueKobo, 60_000);
      assert.equal(report.totals.costKobo, 20_000);
      assert.equal(report.totals.profitKobo, 40_000);
      assert.equal(report.totals.marginPercent, 67);
      assert.equal(report.totals.invoiceCount, 1);
      assert.equal(report.byProduct[0].label, "Ankara");
      assert.equal(report.byProduct[0].profitKobo, 40_000);
      assert.equal(report.byProduct[1].profitKobo, 0);
      assert.equal(report.byProduct[1].marginPercent, null);
      assert.equal(report.byCustomer.length, 1);
      assert.equal(report.byCustomer[0].label, 'Ada "The" Trader, Ltd');

      const payments = await Promise.all([
        paymentModel.create({
          tenantId: tenant._id,
          invoiceId: (await invoiceModel.findOne({ tenantId: tenant._id, status: "paid" }))!._id,
          provider: "cash",
          reference: "PAY-"+randomUUID(),
          amountKobo: 30_000,
          status: "succeeded",
          paidAt: new Date(),
        }),
        paymentModel.create({
          tenantId: tenant._id,
          invoiceId: new Types.ObjectId(),
          provider: "paystack",
          reference: "PAY-"+randomUUID(),
          amountKobo: 12_345,
          status: "pending",
        }),
      ]);
      assert.equal(payments.length, 2);

      const invoiceCsv = await exportReportCsvService({
        tenantId: tenant._id.toString(),
        dataset: "invoices",
        range: "month",
      });
      assert.match(invoiceCsv.filename, /^ownashop-invoices-month-\d{4}-\d{2}-\d{2}\.csv$/);
      assert.match(invoiceCsv.csv, /Invoice,Issued,Customer,Phone,Status,Total \(NGN\)/);
      assert.match(invoiceCsv.csv, /"Ada ""The"" Trader, Ltd"/);
      assert.match(invoiceCsv.csv, /,700\.00,700\.00,0\.00,/);
      assert.doesNotMatch(invoiceCsv.csv, /Void Customer/);

      const paymentCsv = await exportReportCsvService({
        tenantId: tenant._id.toString(),
        dataset: "payments",
        range: "month",
      });
      assert.match(paymentCsv.filename, /^ownashop-payments-month-/);
      assert.match(paymentCsv.csv, /Reference,Invoice,Method,Status,Amount \(NGN\)/);
      assert.match(paymentCsv.csv, /,cash,succeeded,300\.00,/);
      assert.match(paymentCsv.csv, /,paystack,pending,123\.45,/);
    });

    await t.test("notification feed: dedupe, audience, read/dismiss and preferences", async () => {
      const owner = await fixtures.makeUser();
      const staff = await fixtures.makeUser();
      const tenant = await fixtures.makeTenant({ owner: owner._id });

      const { default: notificationModel } = await import("../models/notification.model.js");
      // Build the unique dedupeKey index before seeding a duplicate, so the
      // result does not depend on background index-build timing.
      await notificationModel.init();

      await notificationFeed.createNotification({
        tenantId: tenant._id,
        type: "payment_received",
        title: "Payment received",
        message: "₦500 paid",
        href: "/dashboard/payments",
        dedupeKey: `pay:${tenant._id}`,
      });
      await notificationFeed.createNotification({
        tenantId: tenant._id,
        type: "payment_received",
        title: "Payment received duplicate",
        dedupeKey: `pay:${tenant._id}`,
      });
      await notificationFeed.createNotification({
        tenantId: tenant._id,
        type: "subscription_payment",
        title: "Subscription billed",
        audience: "owner",
      });
      await notificationFeed.createNotification({
        tenantId: tenant._id,
        type: "member_joined",
        title: "Team member joined",
      });
      await notificationFeed.createNotification({
        tenantId: tenant._id,
        type: "transfer_dispatched",
        title: "Transfer on the way",
      });

      assert.equal(await notificationModel.countDocuments({ tenantId: tenant._id }), 4);

      const ownerInbox = await notificationFeed.listNotificationInboxService({
        tenantId: tenant._id.toString(),
        userId: owner._id.toString(),
        actorRole: "owner",
        unreadOnly: false,
        page: 1,
        limit: 10,
      });
      assert.equal(ownerInbox.items.length, 4);
      assert.equal(ownerInbox.unreadCount, 4);
      assert.equal(ownerInbox.pagination.total, 4);
      assert.equal(ownerInbox.pagination.totalPages, 1);

      const staffInbox = await notificationFeed.listNotificationInboxService({
        tenantId: tenant._id.toString(),
        userId: staff._id.toString(),
        actorRole: "staff",
        unreadOnly: true,
        page: 1,
        limit: 10,
      });
      assert.equal(staffInbox.items.length, 3);
      assert.ok(staffInbox.items.every((item) => item.title !== "Subscription billed"));

      const paymentItem = ownerInbox.items.find((item) => item.type === "payment_received");
      assert.ok(paymentItem);
      const marked = await notificationFeed.markNotificationReadService({
        tenantId: tenant._id.toString(),
        userId: owner._id.toString(),
        notificationId: paymentItem._id,
      });
      assert.equal(marked.success, true);

      const unreadAfter = await notificationFeed.listNotificationInboxService({
        tenantId: tenant._id.toString(),
        userId: owner._id.toString(),
        actorRole: "owner",
        unreadOnly: true,
        page: 1,
        limit: 10,
      });
      assert.equal(unreadAfter.items.length, 3);
      assert.equal(unreadAfter.unreadCount, 3);
      assert.equal(unreadAfter.items.some((item) => item._id === paymentItem._id), false);

      const allRead = await notificationFeed.markAllNotificationsReadService({
        tenantId: tenant._id.toString(),
        userId: owner._id.toString(),
      });
      assert.equal(allRead.success, true);
      assert.equal(allRead.updated, 3);

      const missingRead = await notificationFeed.markNotificationReadService({
        tenantId: tenant._id.toString(),
        userId: owner._id.toString(),
        notificationId: new Types.ObjectId().toString(),
      });
      assert.equal(missingRead.success, false);

      // Dismiss hides the item for that user only.
      const dismissed = await notificationFeed.dismissNotificationService({
        tenantId: tenant._id.toString(),
        userId: staff._id.toString(),
        actorRole: "staff",
        notificationId: paymentItem._id,
      });
      assert.equal(dismissed.success, true);
      const staffAfterDismiss = await notificationFeed.listNotificationInboxService({
        tenantId: tenant._id.toString(),
        userId: staff._id.toString(),
        actorRole: "staff",
        unreadOnly: false,
        page: 1,
        limit: 10,
      });
      assert.equal(
        staffAfterDismiss.items.some((item) => item._id === paymentItem._id),
        false,
      );
      const ownerAfterStaffDismiss = await notificationFeed.listNotificationInboxService({
        tenantId: tenant._id.toString(),
        userId: owner._id.toString(),
        actorRole: "owner",
        unreadOnly: false,
        page: 1,
        limit: 10,
      });
      assert.equal(
        ownerAfterStaffDismiss.items.some((item) => item._id === paymentItem._id),
        true,
      );

      const missingDismiss = await notificationFeed.dismissNotificationService({
        tenantId: tenant._id.toString(),
        userId: staff._id.toString(),
        actorRole: "staff",
        notificationId: new Types.ObjectId().toString(),
      });
      assert.equal(missingDismiss.success, false);

      const dismissedAll = await notificationFeed.dismissAllNotificationsService({
        tenantId: tenant._id.toString(),
        userId: staff._id.toString(),
        actorRole: "staff",
      });
      assert.equal(dismissedAll.success, true);
      assert.equal(dismissedAll.updated, 2);
      const staffEmpty = await notificationFeed.listNotificationInboxService({
        tenantId: tenant._id.toString(),
        userId: staff._id.toString(),
        actorRole: "staff",
        unreadOnly: false,
        page: 1,
        limit: 10,
      });
      assert.equal(staffEmpty.items.length, 0);

      const updatedPreferences = await notificationFeed.updateNotificationPreferencesService({
        userId: owner._id.toString(),
        mutedCategories: ["team", "team", "bogus" as never],
      });
      assert.deepEqual(updatedPreferences.mutedCategories, ["team"]);
      const storedPreferences = await notificationFeed.getNotificationPreferencesService(
        owner._id.toString(),
      );
      assert.deepEqual(storedPreferences.mutedCategories, ["team"]);
      const mutedInbox = await notificationFeed.listNotificationInboxService({
        tenantId: tenant._id.toString(),
        userId: owner._id.toString(),
        actorRole: "owner",
        unreadOnly: false,
        page: 1,
        limit: 10,
      });
      assert.equal(mutedInbox.items.some((item) => item.type === "member_joined"), false);
      assert.equal(mutedInbox.items.length, 3);
    });

    await t.test("state-derived notifications and location activity", async () => {
      const owner = await fixtures.makeUser();
      const tenant = await fixtures.makeTenant({ owner: owner._id });
      const store = await baseStore(tenant._id, owner._id);
      await customerModel.create({
        tenantId: tenant._id,
        name: "Ada",
        phone: "+2348000000000",
        createdBy: owner._id,
      });
      const product = await makeProduct({
        tenantId: tenant._id,
        storeId: store._id,
        stock: [{ storeId: store._id, quantity: 2 }],
      });
      await invoiceModel.create({
        tenantId: tenant._id,
        storeId: store._id,
        number: `INV-${randomUUID().slice(0, 8)}`,
        tokenHash: randomUUID(),
        createdBy: owner._id,
        customerSnapshot: { name: "Ada", phone: "+2348000000000" },
        items: [
          {
            productId: product._id,
            name: "Ankara",
            quantity: 1,
            catalogueUnitPriceKobo: 1000,
            unitPriceKobo: 1000,
            lineTotalKobo: 1000,
          },
        ],
        subtotalKobo: 1000,
        totalKobo: 1000,
        balanceKobo: 1000,
        amountPaidKobo: 0,
        status: "sent",
        dueDate: new Date(Date.now() - 86_400_000),
        events: [],
      });

      const ownerNotifications = await listNotificationsService(
        tenant._id.toString(),
        "owner",
      );
      const ids = ownerNotifications.map((item) => item.id);
      assert.ok(ids.includes("invoices"));
      assert.ok(ids.includes("stock"));
      assert.equal(
        ownerNotifications.find((item) => item.id === "invoices")?.count,
        1,
      );
      assert.equal(
        ownerNotifications.find((item) => item.id === "stock")?.count,
        1,
      );
      const staffNotifications = await listNotificationsService(
        tenant._id.toString(),
        "staff",
      );
      assert.equal(staffNotifications.some((item) => item.id === "billing"), false);

      // Location activity is best-effort and never throws on invalid ids.
      await locationActivity.logLocationActivity({
        tenantId: tenant._id,
        storeId: "not-an-id",
        actorId: owner._id,
        type: "adjustment",
        message: "Invalid store should be swallowed",
      });
      await locationActivity.logLocationActivity({
        tenantId: tenant._id,
        storeId: store._id,
        actorId: owner._id,
        type: "adjustment",
        message: "Stock lowered",
        metadata: { delta: -1 },
      });
      const activity = await locationActivity.listStoreActivityService(
        tenant._id.toString(),
        store._id.toString(),
      );
      assert.equal(activity.length, 1);
      assert.equal(activity[0].type, "adjustment");
      assert.equal(activity[0].message, "Stock lowered");
      assert.deepEqual(activity[0].metadata, { delta: -1 });
    });

    await t.test("stock adjustments and stocktake write records and summaries", async () => {
      const owner = await fixtures.makeUser();
      const tenant = await fixtures.makeTenant({ owner: owner._id });
      const store = await baseStore(tenant._id, owner._id);
      const product = await makeProduct({
        tenantId: tenant._id,
        storeId: store._id,
        stock: [{ storeId: store._id, quantity: 10 }],
      });

      const missingStore = await stockAdjustment.adjustStockService(
        tenant._id.toString(),
        owner._id.toString(),
        new Types.ObjectId().toString(),
        {
          productId: product._id.toString(),
          newQuantity: 5,
          reason: "damaged",
        },
      );
      assert.equal(missingStore.success, false);
      if (!missingStore.success) assert.equal(missingStore.status, 404);

      const missingProduct = await stockAdjustment.adjustStockService(
        tenant._id.toString(),
        owner._id.toString(),
        store._id.toString(),
        {
          productId: new Types.ObjectId().toString(),
          newQuantity: 5,
          reason: "damaged",
        },
      );
      assert.equal(missingProduct.success, false);
      if (!missingProduct.success) assert.equal(missingProduct.status, 404);

      const restoreRejected = await stockAdjustment.adjustStockService(
        tenant._id.toString(),
        owner._id.toString(),
        store._id.toString(),
        {
          productId: product._id.toString(),
          newQuantity: 12,
          reason: "damaged",
        },
      );
      assert.equal(restoreRejected.success, false);
      if (!restoreRejected.success) {
        assert.equal(restoreRejected.status, 400);
        assert.match(restoreRejected.message, /only reduce stock/);
      }

      const damaged = await stockAdjustment.adjustStockService(
        tenant._id.toString(),
        owner._id.toString(),
        store._id.toString(),
        {
          productId: product._id.toString(),
          newQuantity: 7,
          reason: "damaged",
          note: "Water damage",
        },
      );
      assert.equal(damaged.success, true);
      if (damaged.success) {
        assert.equal(damaged.previousQuantity, 10);
        assert.equal(damaged.newQuantity, 7);
        assert.equal(damaged.delta, -3);
      }
      const afterAdjust = await productModel.findById(product._id).lean();
      assert.equal(afterAdjust?.quantityInStock, 7);
      assert.equal(afterAdjust?.damagedQuantity, 3);
      const damagedRow = afterAdjust?.stockByLocation.find(
        (row) => row.condition === "damaged",
      );
      assert.equal(damagedRow?.quantity, 3);

      // A second taken adjustment adds to the damaged pool rather than
      // overwriting it, and a positive adjustment adds new stock.
      await stockAdjustment.adjustStockService(
        tenant._id.toString(),
        owner._id.toString(),
        store._id.toString(),
        {
          productId: product._id.toString(),
          newQuantity: 5,
          reason: "damaged",
        },
      );
      const restock = await stockAdjustment.adjustStockService(
        tenant._id.toString(),
        owner._id.toString(),
        store._id.toString(),
        {
          productId: product._id.toString(),
          newQuantity: 9,
          reason: "correction",
        },
      );
      assert.equal(restock.success, true);
      const afterRestock = await productModel.findById(product._id).lean();
      assert.equal(afterRestock?.quantityInStock, 9);
      assert.equal(afterRestock?.damagedQuantity, 5);
      const { default: StockAdjustment } = await import(
        "../models/stock-adjustment.model.js"
      );
      assert.equal(await StockAdjustment.countDocuments({ tenantId: tenant._id }), 3);

      const secondProduct = await makeProduct({
        tenantId: tenant._id,
        storeId: store._id,
        name: "Lace",
        stock: [{ storeId: store._id, quantity: 4 }],
      });
      const missingStoreStocktake = await stockAdjustment.stocktakeService(
        tenant._id.toString(),
        owner._id.toString(),
        new Types.ObjectId().toString(),
        [{ productId: product._id.toString(), countedQuantity: 9 }],
      );
      assert.equal(missingStoreStocktake.success, false);
      if (!missingStoreStocktake.success) assert.equal(missingStoreStocktake.status, 404);

      const stocktake = await stockAdjustment.stocktakeService(
        tenant._id.toString(),
        owner._id.toString(),
        store._id.toString(),
        [
          { productId: product._id.toString(), countedQuantity: 6 },
          { productId: secondProduct._id.toString(), countedQuantity: 4 },
          { productId: new Types.ObjectId().toString(), countedQuantity: 99 },
        ],
      );
      // Unknown product is ignored, unchanged count is checked but not recorded.
      assert.equal(stocktake.success, true);
      if (!stocktake.success) return;
      assert.equal(stocktake.checked, 2);
      assert.equal(stocktake.changed, 1);
      assert.match(stocktake.message, /1 of 2/);
      const afterStocktake = await productModel.findById(product._id).lean();
      assert.equal(afterStocktake?.quantityInStock, 6);
      assert.equal(
        await StockAdjustment.countDocuments({
          tenantId: tenant._id,
          reason: "stocktake",
        }),
        1,
      );

      // Variant products update and resummarise variant stock.
      const variantProduct = await makeProduct({
        tenantId: tenant._id,
        storeId: store._id,
        name: "Variant Ankara",
        stock: [{ storeId: store._id, quantity: 1 }],
        variantAxes: [{ name: "Size", values: ["M", "L"] }],
        variants: [
          {
            key: "Size:M",
            options: { Size: "M" },
            prices: {
              retailPriceKobo: 250_000,
              semiWholesalePriceKobo: 230_000,
              bulkImporterPriceKobo: 210_000,
            },
            priceBreaks: [],
            stockByLocation: [
              { storeId: store._id, quantity: 5, condition: "new" },
            ],
            images: [],
          },
          {
            key: "Size:L",
            options: { Size: "L" },
            prices: {
              retailPriceKobo: 250_000,
              semiWholesalePriceKobo: 230_000,
              bulkImporterPriceKobo: 210_000,
            },
            priceBreaks: [],
            stockByLocation: [
              { storeId: store._id, quantity: 2, condition: "new" },
            ],
            images: [],
          },
        ],
      });
      const variantAdjust = await stockAdjustment.adjustStockService(
        tenant._id.toString(),
        owner._id.toString(),
        store._id.toString(),
        {
          productId: variantProduct._id.toString(),
          variantKey: "Size:M",
          newQuantity: 3,
          reason: "stocktake",
        },
      );
      assert.equal(variantAdjust.success, true);
      const afterVariant = await productModel.findById(variantProduct._id).lean();
      assert.equal(
        afterVariant?.variants.find((variant) => variant.key === "Size:M")
          ?.stockByLocation[0].quantity,
        3,
      );
      assert.equal(afterVariant?.quantityInStock, 5);
    });

    await t.test("team invitations: roles, resend, list, revoke, lookup and accept branches", async () => {
      const owner = await fixtures.makeUser();
      const managerUser = await fixtures.makeUser();
      const existingOther = await fixtures.makeUser();
      const existingFree = await fixtures.makeUser();
      const suspendedUser = await fixtures.makeUser();
      const tenant = await fixtures.makeTenant({ owner: owner._id });
      const store = await baseStore(tenant._id, owner._id);
      const storeId = store._id.toString();
      const otherTenant = await fixtures.makeTenant({ owner: existingOther._id });
      await memberModel.create({
        organizationId: tenant._id,
        userId: owner._id,
        role: "owner",
        status: "active",
      });
      await memberModel.create({
        organizationId: otherTenant._id,
        userId: existingOther._id,
        role: "owner",
        status: "active",
      });
      await authUserModel.collection.updateOne(
        { _id: suspendedUser._id },
        { $set: { isSuspended: true } },
      );

      const staffCannotInvite = await inviteService.createTenantInviteService({
        tenantId: tenant._id.toString(),
        invitedById: owner._id.toString(),
        actorRole: "staff",
        actorScope: null,
        email: "new@example.com",
        role: "staff",
        storeIds: [storeId],
      });
      assert.equal(staffCannotInvite.success, false);
      if (!staffCannotInvite.success) assert.equal(staffCannotInvite.status, 403);

      const managerCannotInviteManager =
        await inviteService.createTenantInviteService({
          tenantId: tenant._id.toString(),
          invitedById: managerUser._id.toString(),
          actorRole: "manager",
          actorScope: null,
          email: "new@example.com",
          role: "manager",
          storeIds: [storeId],
        });
      assert.equal(managerCannotInviteManager.success, false);
      if (!managerCannotInviteManager.success) {
        assert.equal(managerCannotInviteManager.status, 403);
      }

      const missingTenant = await inviteService.createTenantInviteService({
        tenantId: new Types.ObjectId().toString(),
        invitedById: owner._id.toString(),
        actorRole: "owner",
        actorScope: null,
        email: "new@example.com",
        role: "staff",
        storeIds: [storeId],
      });
      assert.equal(missingTenant.success, false);
      if (!missingTenant.success) assert.equal(missingTenant.status, 404);

      const alreadyMember = await inviteService.createTenantInviteService({
        tenantId: tenant._id.toString(),
        invitedById: owner._id.toString(),
        actorRole: "owner",
        actorScope: null,
        email: owner.email,
        role: "staff",
        storeIds: [storeId],
      });
      assert.equal(alreadyMember.success, false);
      if (!alreadyMember.success) {
        assert.equal(alreadyMember.status, 409);
        assert.match(alreadyMember.message, /already on your team/);
      }

      const belongsElsewhere = await inviteService.createTenantInviteService({
        tenantId: tenant._id.toString(),
        invitedById: owner._id.toString(),
        actorRole: "owner",
        actorScope: null,
        email: existingOther.email,
        role: "staff",
        storeIds: [storeId],
      });
      assert.equal(belongsElsewhere.success, false);
      if (!belongsElsewhere.success) assert.equal(belongsElsewhere.status, 409);

      const created = await inviteService.createTenantInviteService({
        tenantId: tenant._id.toString(),
        invitedById: owner._id.toString(),
        actorRole: "owner",
        actorScope: null,
        email: "invitee@example.com",
        role: "staff",
        storeIds: [storeId],
      });
      assert.equal(created.success, true);
      if (!created.success) return;
      assert.equal(created.invite.resent, false);
      assert.equal(created.invite.email, "invitee@example.com");
      assert.equal(created.invite.role, "staff");
      assert.deepEqual(created.invite.storeIds, [storeId]);
      assert.deepEqual(created.invite.storeNames, ["Main Shop"]);

      const resent = await inviteService.createTenantInviteService({
        tenantId: tenant._id.toString(),
        invitedById: owner._id.toString(),
        actorRole: "owner",
        actorScope: null,
        email: "invitee@example.com",
        role: "manager",
        storeIds: [storeId],
      });
      assert.equal(resent.success, true);
      if (!resent.success) return;
      assert.equal(resent.invite.resent, true);
      assert.equal(resent.invite._id, created.invite._id);
      assert.equal(resent.invite.role, "manager");

      // Expired pending invitations are canceled by the list endpoint.
      const expired = await invitationModule.default.create({
        organizationId: tenant._id,
        email: "expired@example.com",
        role: "staff",
        status: "pending",
        expiresAt: new Date(Date.now() - 60_000),
        inviterId: owner._id,
        tokenHash: hashToken("expired-token"),
      });
      const listed = await inviteService.listTenantInvitesService(
        tenant._id.toString(),
        "owner",
        null,
      );
      assert.equal(listed.success, true);
      if (!listed.success) return;
      assert.equal(listed.invites.length, 1);
      assert.equal(listed.invites[0].invitedByName, "Test Owner");
      const expiredRow = await invitationModule.default.findById(expired._id).lean();
      assert.equal(expiredRow?.status, "canceled");

      const inviteeRow = await invitationModule.default.findById(
        created.invite._id,
      );
      assert.ok(inviteeRow?.tokenHash);
      assert.equal(
        (await invitationModule.default.findById(created.invite._id).lean())
          ?.status,
        "pending",
      );

      const invalidRevoke = await inviteService.revokeTenantInviteService({
        tenantId: tenant._id.toString(),
        inviteId: "bad",
        actorRole: "owner",
        actorScope: null,
      });
      assert.equal(invalidRevoke.success, false);
      if (!invalidRevoke.success) assert.equal(invalidRevoke.status, 400);
      const missingRevoke = await inviteService.revokeTenantInviteService({
        tenantId: tenant._id.toString(),
        inviteId: new Types.ObjectId().toString(),
        actorRole: "owner",
        actorScope: null,
      });
      assert.equal(missingRevoke.success, false);
      if (!missingRevoke.success) assert.equal(missingRevoke.status, 404);
      const revoked = await inviteService.revokeTenantInviteService({
        tenantId: tenant._id.toString(),
        inviteId: created.invite._id,
        actorRole: "owner",
        actorScope: null,
      });
      assert.equal(revoked.success, true);
      const revokedAgain = await inviteService.revokeTenantInviteService({
        tenantId: tenant._id.toString(),
        inviteId: created.invite._id,
        actorRole: "owner",
        actorScope: null,
      });
      assert.equal(revokedAgain.success, false);
      if (!revokedAgain.success) assert.equal(revokedAgain.status, 404);

      // Public invite lookup with known tokens.
      const emptyLookup = await inviteService.getTenantInviteService("  ");
      assert.equal(emptyLookup.success, false);
      if (!emptyLookup.success) assert.equal(emptyLookup.status, 400);
      const unknownLookup = await inviteService.getTenantInviteService("missing");
      assert.equal(unknownLookup.success, false);
      if (!unknownLookup.success) assert.equal(unknownLookup.status, 404);
      await invitationModule.default.create({
        organizationId: tenant._id,
        email: "expired-lookup@example.com",
        role: "staff",
        status: "pending",
        expiresAt: new Date(Date.now() - 60_000),
        inviterId: owner._id,
        tokenHash: hashToken("expired-lookup-token"),
      });
      const expiredLookup = await inviteService.getTenantInviteService(
        "expired-lookup-token",
      );
      assert.equal(expiredLookup.success, false);
      if (!expiredLookup.success) assert.equal(expiredLookup.status, 410);

      const makeInvite = async (email: string, token: string) =>
        invitationModule.default.create({
          organizationId: tenant._id,
          email,
          role: "staff",
          status: "pending",
          expiresAt: new Date(Date.now() + 60_000),
          inviterId: owner._id,
          tokenHash: hashToken(token),
          storeIds: [store._id],
        });

      await makeInvite(existingOther.email, "other-tenant-token");
      const otherTenantLookup = await inviteService.getTenantInviteService(
        "other-tenant-token",
      );
      assert.equal(otherTenantLookup.success, true);
      if (otherTenantLookup.success) {
        assert.equal(otherTenantLookup.invite.accountExists, true);
        assert.equal(otherTenantLookup.invite.tenantName, "Test Shop");
      }
      const otherTenantAccept = await inviteService.acceptTenantInviteService({
        token: "other-tenant-token",
        sessionUserId: existingOther._id.toString(),
      });
      assert.equal(otherTenantAccept.success, false);
      if (!otherTenantAccept.success) assert.equal(otherTenantAccept.status, 409);

      await makeInvite(existingFree.email, "free-user-token");
      const freeLookup = await inviteService.getTenantInviteService(
        "free-user-token",
      );
      assert.equal(freeLookup.success, true);
      const unauthorizedAccept = await inviteService.acceptTenantInviteService({
        token: "free-user-token",
        sessionUserId: owner._id.toString(),
      });
      assert.equal(unauthorizedAccept.success, false);
      if (!unauthorizedAccept.success) assert.equal(unauthorizedAccept.status, 401);

      const accepted = await inviteService.acceptTenantInviteService({
        token: "free-user-token",
        sessionUserId: existingFree._id.toString(),
      });
      assert.equal(accepted.success, true);
      if (!accepted.success) return;
      assert.equal(accepted.alreadyMember, false);
      assert.equal(accepted.requiresLogin, false);
      assert.equal(accepted.user?.tenantId, tenant._id.toString());
      assert.equal(accepted.user?.tenantRole, "staff");
      const member = await memberModel.findOne({ userId: existingFree._id }).lean();
      assert.equal(member?.organizationId.toString(), tenant._id.toString());
      assert.equal(member?.status, "active");
      assert.deepEqual(
        member?.storeIds?.map((id) => id.toString()),
        [storeId],
      );
      assert.equal(
        await auditLogModel.countDocuments({
          tenantId: tenant._id,
          action: "invite_accepted",
        }),
        1,
      );

      // Existing member opening their already-accepted invite link.
      await makeInvite(existingFree.email, "already-member-token");
      const alreadyAccepted = await inviteService.acceptTenantInviteService({
        token: "already-member-token",
        sessionUserId: existingFree._id.toString(),
      });
      assert.equal(alreadyAccepted.success, true);
      if (alreadyAccepted.success) {
        assert.equal(alreadyAccepted.alreadyMember, true);
        assert.equal(alreadyAccepted.requiresLogin, true);
        assert.equal(alreadyAccepted.user, null);
      }

      await makeInvite(suspendedUser.email, "suspended-token");
      const suspendedAccept = await inviteService.acceptTenantInviteService({
        token: "suspended-token",
        sessionUserId: suspendedUser._id.toString(),
      });
      assert.equal(suspendedAccept.success, false);
      if (!suspendedAccept.success) assert.equal(suspendedAccept.status, 403);

      await makeInvite("new-person@example.com", "new-person-token");
      const missingDetails = await inviteService.acceptTenantInviteService({
        token: "new-person-token",
      });
      assert.equal(missingDetails.success, false);
      if (!missingDetails.success) assert.equal(missingDetails.status, 400);

      const phoneOwner = await fixtures.makeUser();
      await authUserModel.collection.updateOne(
        { _id: phoneOwner._id },
        { $set: { phone: "+2348011112222" } },
      );
      await makeInvite("new-person2@example.com", "new-person2-token");
      const phoneInUse = await inviteService.acceptTenantInviteService({
        token: "new-person2-token",
        name: "New Person",
        phone: "+2348011112222",
        password: "StrongPass123!",
      });
      assert.equal(phoneInUse.success, false);
      if (!phoneInUse.success) {
        assert.equal(phoneInUse.status, 409);
        assert.match(phoneInUse.message, /phone number already exists/);
      }

      await makeInvite(existingFree.email, "missing-token-accept");
      await invitationModule.default.updateOne(
        { tokenHash: hashToken("missing-token-accept") },
        { $set: { status: "canceled" } },
      );
      const gone = await inviteService.acceptTenantInviteService({
        token: "missing-token-accept",
      });
      assert.equal(gone.success, false);
      if (!gone.success) assert.equal(gone.status, 404);
    });

    await t.test("payment listing, summaries, detail and receipts", async () => {
      const owner = await fixtures.makeUser();
      const tenant = await fixtures.makeTenant({ owner: owner._id });
      const store = await baseStore(tenant._id, owner._id);
      const customer = await fixtures.makeCustomer({
        tenantId: tenant._id,
        createdBy: owner._id,
      });
      const product = await makeProduct({
        tenantId: tenant._id,
        storeId: store._id,
      });
      const invoice = await createSale({
        tenantId: tenant._id,
        storeId: store._id,
        createdBy: owner._id,
        customerId: customer._id,
        items: [
          { productId: product._id, name: "Ankara", quantity: 1, unitPriceKobo: 50_000 },
        ],
      });
      const now = new Date();
      const payment = await paymentModel.create({
        tenantId: tenant._id,
        invoiceId: invoice._id,
        customerId: customer._id,
        provider: "cash",
        reference: `PAY-${randomUUID()}`,
        amountKobo: 50_000,
        status: "succeeded",
        paidAt: now,
        recordedBy: owner._id,
        note: "Cash at counter",
        refundedKobo: 10_000,
        refunds: [
          {
            amountKobo: 10_000,
            method: "cash",
            note: "Change",
            recordedBy: owner._id.toString(),
            createdAt: now,
          },
        ],
      });
      await paymentModel.create({
        tenantId: tenant._id,
        invoiceId: invoice._id,
        provider: "paystack",
        reference: `PAY-${randomUUID()}`,
        amountKobo: 20_000,
        status: "failed",
        dispute: {
          disputeId: `DSP-${randomUUID()}`,
          status: "open",
          outcome: "pending",
          reason: "fraud",
          amountKobo: 20_000,
          openedAt: now,
        },
      });

      const list = await paymentService.listPaymentsService(
        tenant._id.toString(),
        {
          page: 1,
          limit: 10,
          status: "succeeded",
          provider: "cash",
          search: "ada",
          from: new Date(now.getTime() - 86_400_000),
          to: new Date(now.getTime() + 86_400_000),
        } as never,
      );
      assert.equal(list.items.length, 1);
      assert.equal(list.items[0]._id, payment._id.toString());
      assert.equal(list.items[0].recordedBy, "Test Owner");
      assert.equal(list.items[0].refundedKobo, 10_000);
      assert.equal(list.items[0].refundableKobo, 40_000);
      assert.equal(list.items[0].refunds.length, 1);
      assert.equal(list.items[0].invoice?.number, invoice.number);
      assert.equal(list.summary.totalKobo, 40_000);
      assert.equal(list.summary.succeededCount, 1);
      // Summary figures are tenant-wide, independent of the list filters.
      assert.equal(list.summary.failedCount, 1);
      assert.equal(list.pagination.total, 1);

      const all = await paymentService.listPaymentsService(
        tenant._id.toString(),
        { page: 1, limit: 1 } as never,
      );
      assert.equal(all.items.length, 1);
      assert.equal(all.pagination.total, 2);
      assert.equal(all.pagination.hasNext, true);
      assert.equal(all.pagination.hasPrev, false);

      assert.equal(all.items[0].dispute?.reason, "fraud");

      const disputed = await paymentService.listPaymentsService(
        tenant._id.toString(),
        { page: 2, limit: 1 } as never,
      );
      assert.equal(disputed.pagination.hasPrev, true);
      assert.equal(disputed.items[0]._id, payment._id.toString());
      assert.equal(disputed.items[0].dispute, null);

      const summary = await paymentService.getPaymentRangeSummaryService(
        tenant._id.toString(),
        "month",
      );
      assert.equal(summary.range, "month");
      assert.equal(summary.rangeKobo, 40_000);
      assert.equal(summary.rangeCount, 1);
      assert.equal(summary.byProvider.cash, 40_000);
      assert.equal(summary.byProvider.paystack, 0);
      assert.ok(summary.series.length > 0);

      const invalidDetail = await paymentService.getPaymentService(
        tenant._id.toString(),
        "bad",
      );
      assert.equal(invalidDetail.success, false);
      if (!invalidDetail.success) assert.equal(invalidDetail.status, 400);
      const missingDetail = await paymentService.getPaymentService(
        tenant._id.toString(),
        new Types.ObjectId().toString(),
      );
      assert.equal(missingDetail.success, false);
      if (!missingDetail.success) assert.equal(missingDetail.status, 404);

      const detail = await paymentService.getPaymentService(
        tenant._id.toString(),
        payment._id.toString(),
      );
      assert.equal(detail.success, true);
      if (!detail.success) return;
      assert.equal(detail.payment.reference, payment.reference);
      assert.equal(detail.payment.business?.name, "Test Business");
      assert.equal(detail.payment.business?.location, "Main Shop");
      assert.match(detail.payment.receipt.pdfUrl, /\/receipt\.pdf$/);
      assert.match(detail.payment.receipt.shareText, /Receipt PAY-/);
      assert.equal(detail.payment.receipt.publicInvoiceUrl?.endsWith(invoice.number), false);
      assert.ok(detail.payment.receipt.publicInvoiceUrl?.includes("/pay/"));

      const receipt = await paymentService.getPaymentReceiptService(
        tenant._id.toString(),
        payment._id.toString(),
      );
      assert.equal(receipt.success, true);
      if (!receipt.success) return;
      assert.equal(receipt.data.invoiceNumber, invoice.number);
      assert.equal(receipt.data.businessName, "Test Business");
      assert.equal(receipt.data.businessLocation, "Main Shop");
      assert.equal(receipt.data.customerName, "Ada Customer");
      assert.equal(receipt.data.refundedKobo, 10_000);

      // Receipts still work when the invoice is missing, using fallbacks.
      const orphanPayment = await paymentModel.create({
        tenantId: tenant._id,
        invoiceId: new Types.ObjectId(),
        provider: "manual",
        reference: `PAY-${randomUUID()}`,
        amountKobo: 5_000,
        status: "succeeded",
      });
      const orphan = await paymentService.getPaymentReceiptService(
        tenant._id.toString(),
        orphanPayment._id.toString(),
      );
      assert.equal(orphan.success, true);
      if (orphan.success) {
        assert.equal(orphan.data.invoiceNumber, "—");
        assert.equal(orphan.data.businessName, "Ownashop business");
        assert.equal(orphan.data.customerName, "Customer");
      }
      const orphanDetail = await paymentService.getPaymentService(
        tenant._id.toString(),
        orphanPayment._id.toString(),
      );
      assert.equal(orphanDetail.success, true);
      if (orphanDetail.success) {
        assert.equal(orphanDetail.payment.business, null);
        assert.equal(orphanDetail.payment.invoice, null);
        assert.match(orphanDetail.payment.receipt.shareText, /Receipt PAY-.* paid\./);
      }
    });
  } finally {
    await db.close();
  }
});
