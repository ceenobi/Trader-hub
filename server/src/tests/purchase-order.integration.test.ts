import assert from "node:assert/strict";
import { test } from "node:test";
import { Types } from "mongoose";
import { connectTestDb } from "./test-db.js";

/**
 * Supplier purchase orders: draft → ordered → partial/full receipt, with the
 * received units landing on the product's variant stock row and a restock
 * adjustment written for the audit trail. Cancellation and supplier
 * deactivation guards are covered too.
 */
test("purchase orders receive stock, update summaries, and guard state transitions", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      {
        createSupplierService,
        deactivateSupplierService,
        listSuppliersService,
        updateSupplierService,
      },
      {
        cancelPurchaseOrderService,
        createPurchaseOrderService,
        getPurchaseOrderService,
        listPurchaseOrdersService,
        orderPurchaseOrderService,
        receivePurchaseOrderService,
        updatePurchaseOrderService,
      },
      { createProductService },
      { default: productModel },
      { default: StockAdjustment },
      { default: AuditLog },
      { default: authUserModel },
      { default: memberModel },
      { default: tenantModel },
      { default: storeModel },
    ] = await Promise.all([
      import("../services/supplier.service.js"),
      import("../services/purchase-order.service.js"),
      import("../services/product.service.js"),
      import("../models/product.model.js"),
      import("../models/stock-adjustment.model.js"),
      import("../models/audit-log.model.js"),
      import("../models/auth-user.model.js"),
      import("../models/member.model.js"),
      import("../models/tenant.model.js"),
      import("../models/store.model.js"),
    ]);

    const tenantId = new Types.ObjectId();
    const ownerId = new Types.ObjectId();
    const tenantIdString = tenantId.toString();
    const ownerIdString = ownerId.toString();

    await tenantModel.collection.insertOne({
      _id: tenantId,
      name: "Restock Traders",
      owner: ownerId,
      isActive: true,
    });
    await memberModel.collection.insertOne({
      organizationId: tenantId,
      userId: ownerId,
      role: "owner",
      status: "active",
      createdAt: new Date(),
    });
    await authUserModel.collection.insertOne({
      _id: ownerId,
      name: "Owner",
      email: "restock-owner@example.com",
    });

    const store = await storeModel.create({
      tenantId,
      owner: ownerId,
      businessName: "Restock Traders",
      category: ["provision"],
      address: "1 Test Road",
      store: { shop: "shop", location: "Main", landmark: "Near" },
      isDefault: true,
    });

    const rice = await createProductService(
      tenantIdString,
      {
        name: "Rice",
        category: "foodstuff",
        sellingUnit: "bag",
        prices: { retailPriceKobo: 250_000 },
        priceBreaks: [],
        costPriceKobo: 150_000,
        stockByLocation: [
          { storeId: store._id.toString(), quantity: 5, binLocation: "B2" },
        ],
      },
      true,
      ownerIdString,
    );
    assert.equal(rice.success, true, JSON.stringify(rice));
    if (!rice.success) return;

    // Supplier CRUD and duplicate-phone guard.
    const supplier = await createSupplierService(tenantIdString, ownerIdString, {
      name: "Lagos Wholesale",
      phone: "08011112222",
    });
    assert.equal(supplier.success, true, JSON.stringify(supplier));
    if (!supplier.success) return;
    const supplierId = supplier.supplier._id;

    const duplicate = await createSupplierService(
      tenantIdString,
      ownerIdString,
      { name: "Another", phone: "08011112222" },
    );
    assert.equal(duplicate.success, false);
    if (!duplicate.success) assert.equal(duplicate.status, 409);

    const updatedSupplier = await updateSupplierService(
      tenantIdString,
      ownerIdString,
      supplierId,
      { address: "12 Market Street" },
    );
    assert.equal(updatedSupplier.success, true);
    const listed = await listSuppliersService(tenantIdString, {
      status: "all",
      page: 1,
      limit: 20,
    });
    assert.equal(listed.suppliers.length, 1);
    assert.equal(listed.suppliers[0]?.openOrderCount, 0);

    // Draft, edit, then order.
    const created = await createPurchaseOrderService(
      tenantIdString,
      ownerIdString,
      {
        supplierId,
        storeId: store._id.toString(),
        items: [{ productId: rice.product._id.toString(), quantity: 10 }],
        status: "draft",
      },
    );
    assert.equal(created.success, true, JSON.stringify(created));
    if (!created.success) return;
    const order = created.purchaseOrder;
    assert.equal(order.reference, "PO-0001");
    assert.equal(order.status, "draft");
    assert.equal(order.items[0]?.unitCostKobo, 150_000);
    assert.equal(order.items[0]?.binLocation, "B2");
    assert.equal(order.subtotalKobo, 1_500_000);

    const edited = await updatePurchaseOrderService(
      tenantIdString,
      ownerIdString,
      order._id,
      { note: "Deliver before Friday" },
    );
    assert.equal(edited.success, true);
    if (edited.success) assert.equal(edited.purchaseOrder.note, "Deliver before Friday");

    const ordered = await orderPurchaseOrderService(
      tenantIdString,
      ownerIdString,
      order._id,
    );
    assert.equal(ordered.success, true);
    if (!ordered.success) return;
    assert.equal(ordered.purchaseOrder.status, "ordered");
    assert.ok(ordered.purchaseOrder.orderedAt);

    const editOrdered = await updatePurchaseOrderService(
      tenantIdString,
      ownerIdString,
      order._id,
      { note: "Too late" },
    );
    assert.equal(editOrdered.success, false);
    if (!editOrdered.success) assert.equal(editOrdered.status, 409);

    // Over-receiving is rejected before any stock moves.
    const over = await receivePurchaseOrderService(
      tenantIdString,
      ownerIdString,
      order._id,
      { items: [{ index: 0, quantity: 11 }] },
    );
    assert.equal(over.success, false);
    if (!over.success) assert.equal(over.status, 400);

    // Partial receipt: 4 of 10.
    const partial = await receivePurchaseOrderService(
      tenantIdString,
      ownerIdString,
      order._id,
      { items: [{ index: 0, quantity: 4 }] },
    );
    assert.equal(partial.success, true, JSON.stringify(partial));
    if (!partial.success) return;
    assert.equal(partial.purchaseOrder.status, "partially_received");
    assert.equal(partial.purchaseOrder.items[0]?.receivedQuantity, 4);
    assert.equal(partial.purchaseOrder.items[0]?.remainingQuantity, 6);

    let fresh = await productModel.findById(rice.product._id).lean();
    assert.equal(fresh?.quantityInStock, 9);
    assert.equal(
      fresh?.variants[0]?.stockByLocation.find(
        (row) => row.storeId.toString() === store._id.toString() && (row.condition ?? "new") === "new",
      )?.quantity,
      9,
    );
    const adjustments = await StockAdjustment.find({
      tenantId,
      productId: rice.product._id,
      reason: "restock",
    }).lean();
    assert.equal(adjustments.length, 1);
    assert.equal(adjustments[0]?.delta, 4);
    assert.equal(adjustments[0]?.previousQuantity, 5);
    assert.equal(adjustments[0]?.newQuantity, 9);

    // Receiving the rest completes the order.
    const complete = await receivePurchaseOrderService(
      tenantIdString,
      ownerIdString,
      order._id,
      { items: [{ index: 0, quantity: 6 }] },
    );
    assert.equal(complete.success, true, JSON.stringify(complete));
    if (!complete.success) return;
    assert.equal(complete.purchaseOrder.status, "received");
    assert.ok(complete.purchaseOrder.receivedAt);

    fresh = await productModel.findById(rice.product._id).lean();
    assert.equal(fresh?.quantityInStock, 15);

    const cancelReceived = await cancelPurchaseOrderService(
      tenantIdString,
      ownerIdString,
      order._id,
      {},
    );
    assert.equal(cancelReceived.success, false);
    if (!cancelReceived.success) assert.equal(cancelReceived.status, 409);

    // Open order blocks supplier deactivation until it is cancelled.
    const second = await createPurchaseOrderService(
      tenantIdString,
      ownerIdString,
      {
        supplierId,
        storeId: store._id.toString(),
        items: [{ productId: rice.product._id.toString(), quantity: 2 }],
        status: "ordered",
      },
    );
    assert.equal(second.success, true);
    if (!second.success) return;
    assert.equal(second.purchaseOrder.reference, "PO-0002");

    const blocked = await deactivateSupplierService(
      tenantIdString,
      ownerIdString,
      supplierId,
    );
    assert.equal(blocked.success, false);
    if (!blocked.success) assert.equal(blocked.status, 409);

    const cancelled = await cancelPurchaseOrderService(
      tenantIdString,
      ownerIdString,
      second.purchaseOrder._id,
      { reason: "Supplier out of stock" },
    );
    assert.equal(cancelled.success, true);
    if (cancelled.success) {
      assert.equal(cancelled.purchaseOrder.status, "cancelled");
      assert.equal(cancelled.purchaseOrder.cancelReason, "Supplier out of stock");
    }

    fresh = await productModel.findById(rice.product._id).lean();
    assert.equal(fresh?.quantityInStock, 15, "cancelling must not move stock");

    const deactivated = await deactivateSupplierService(
      tenantIdString,
      ownerIdString,
      supplierId,
    );
    assert.equal(deactivated.success, true);

    const blockedByInactive = await createPurchaseOrderService(
      tenantIdString,
      ownerIdString,
      {
        supplierId,
        storeId: store._id.toString(),
        items: [{ productId: rice.product._id.toString(), quantity: 1 }],
      },
    );
    assert.equal(blockedByInactive.success, false);
    if (!blockedByInactive.success) assert.equal(blockedByInactive.status, 404);

    // Listing and detail keep working after cancellation.
    const orders = await listPurchaseOrdersService(tenantIdString, {
      page: 1,
      limit: 20,
    });
    assert.equal(orders.orders.length, 2);
    assert.equal(orders.pagination.total, 2);
    const detail = await getPurchaseOrderService(
      tenantIdString,
      order._id,
    );
    assert.equal(detail.success, true);
    if (detail.success) {
      assert.equal(detail.purchaseOrder.progress.percent, 100);
      assert.equal(detail.purchaseOrder.supplier.name, "Lagos Wholesale");
    }

    const auditRows = await AuditLog.countDocuments({
      tenantId,
      action: "purchase_order_received",
    });
    assert.ok(auditRows >= 2, "each receipt writes an audit row");
  } finally {
    await db.close();
  }
});

test("variant purchase order lines receive into their own variant row", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { createSupplierService },
      { createPurchaseOrderService, receivePurchaseOrderService },
      { createProductService },
      { default: productModel },
      { default: authUserModel },
      { default: memberModel },
      { default: tenantModel },
      { default: storeModel },
    ] = await Promise.all([
      import("../services/supplier.service.js"),
      import("../services/purchase-order.service.js"),
      import("../services/product.service.js"),
      import("../models/product.model.js"),
      import("../models/auth-user.model.js"),
      import("../models/member.model.js"),
      import("../models/tenant.model.js"),
      import("../models/store.model.js"),
    ]);

    const tenantId = new Types.ObjectId();
    const ownerId = new Types.ObjectId();
    await tenantModel.collection.insertOne({
      _id: tenantId,
      name: "Variant Restock",
      owner: ownerId,
      isActive: true,
    });
    await memberModel.collection.insertOne({
      organizationId: tenantId,
      userId: ownerId,
      role: "owner",
      status: "active",
      createdAt: new Date(),
    });
    await authUserModel.collection.insertOne({
      _id: ownerId,
      name: "Owner",
      email: "variant-restock@example.com",
    });
    const store = await storeModel.create({
      tenantId,
      owner: ownerId,
      businessName: "Variant Restock",
      category: ["provision"],
      address: "3 Test Road",
      store: { shop: "shop", location: "Main", landmark: "Near" },
      isDefault: true,
    });

    const product = await createProductService(
      tenantId.toString(),
      {
        name: "Shirt",
        category: "fabrics",
        sellingUnit: "piece",
        variantAxes: [{ name: "Size", values: ["Small", "Large"] }],
        variants: [
          {
            key: "Size:Small",
            options: { Size: "Small" },
            sku: "SHIRT-S",
            prices: { retailPriceKobo: 500_000 },
            priceBreaks: [],
            costPriceKobo: 300_000,
            stockByLocation: [
              {
                storeId: store._id.toString(),
                quantity: 1,
                binLocation: "S1",
              },
            ],
          },
          {
            key: "Size:Large",
            options: { Size: "Large" },
            sku: "SHIRT-L",
            prices: { retailPriceKobo: 550_000 },
            priceBreaks: [],
            costPriceKobo: 320_000,
            stockByLocation: [
              {
                storeId: store._id.toString(),
                quantity: 2,
                binLocation: "L2",
              },
            ],
          },
        ],
      },
      true,
      ownerId.toString(),
    );
    assert.equal(product.success, true, JSON.stringify(product));
    if (!product.success) return;

    const supplier = await createSupplierService(
      tenantId.toString(),
      ownerId.toString(),
      { name: "Textile Depot", phone: "08033334444" },
    );
    assert.equal(supplier.success, true);
    if (!supplier.success) return;

    const created = await createPurchaseOrderService(
      tenantId.toString(),
      ownerId.toString(),
      {
        supplierId: supplier.supplier._id,
        storeId: store._id.toString(),
        items: [
          {
            productId: product.product._id.toString(),
            variantKey: "Size:Large",
            quantity: 4,
          },
        ],
        status: "ordered",
      },
    );
    assert.equal(created.success, true, JSON.stringify(created));
    if (!created.success) return;
    assert.equal(created.purchaseOrder.items[0]?.sku, "SHIRT-L");
    assert.equal(created.purchaseOrder.items[0]?.unitCostKobo, 320_000);
    assert.equal(created.purchaseOrder.items[0]?.binLocation, "L2");

    const received = await receivePurchaseOrderService(
      tenantId.toString(),
      ownerId.toString(),
      created.purchaseOrder._id,
      { items: [{ index: 0, quantity: 4 }] },
    );
    assert.equal(received.success, true, JSON.stringify(received));

    const fresh = await productModel.findById(product.product._id).lean();
    const large = fresh?.variants.find((variant) => variant.key === "Size:Large");
    const small = fresh?.variants.find((variant) => variant.key === "Size:Small");
    assert.equal(
      large?.stockByLocation.find(
        (row) =>
          row.storeId.toString() === store._id.toString() &&
          (row.condition ?? "new") === "new",
      )?.quantity,
      6,
    );
    assert.equal(
      small?.stockByLocation.find(
        (row) =>
          row.storeId.toString() === store._id.toString() &&
          (row.condition ?? "new") === "new",
      )?.quantity,
      1,
    );
    assert.equal(fresh?.quantityInStock, 7);
  } finally {
    await db.close();
  }
});

test("supplier returns and partial cancellations adjust stock and remaining quantities", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      {
        cancelPurchaseOrderService,
        createPurchaseOrderService,
        getPurchaseOrderService,
        listRestockSuggestionsService,
        receivePurchaseOrderService,
        returnPurchaseOrderService,
      },
      { createSupplierService },
      { createProductService },
      { adjustStockService },
      { default: productModel },
      { default: StockAdjustment },
      { default: LocationActivity },
      { default: AuditLog },
      { default: authUserModel },
      { default: memberModel },
      { default: tenantModel },
      { default: storeModel },
    ] = await Promise.all([
      import("../services/purchase-order.service.js"),
      import("../services/supplier.service.js"),
      import("../services/product.service.js"),
      import("../services/stock-adjustment.service.js"),
      import("../models/product.model.js"),
      import("../models/stock-adjustment.model.js"),
      import("../models/location-activity.model.js"),
      import("../models/audit-log.model.js"),
      import("../models/auth-user.model.js"),
      import("../models/member.model.js"),
      import("../models/tenant.model.js"),
      import("../models/store.model.js"),
    ]);

    const tenantId = new Types.ObjectId();
    const ownerId = new Types.ObjectId();
    const tenantIdString = tenantId.toString();
    const ownerIdString = ownerId.toString();

    await tenantModel.collection.insertOne({
      _id: tenantId,
      name: "Return Traders",
      owner: ownerId,
      isActive: true,
    });
    await memberModel.collection.insertOne({
      organizationId: tenantId,
      userId: ownerId,
      role: "owner",
      status: "active",
      createdAt: new Date(),
    });
    await authUserModel.collection.insertOne({
      _id: ownerId,
      name: "Owner",
      email: "return-owner@example.com",
    });

    const store = await storeModel.create({
      tenantId,
      owner: ownerId,
      businessName: "Return Traders",
      category: ["provision"],
      address: "4 Return Road",
      store: { shop: "shop", location: "Main", landmark: "Near" },
      isDefault: true,
    });

    const rice = await createProductService(
      tenantIdString,
      {
        name: "Rice",
        category: "foodstuff",
        sellingUnit: "bag",
        prices: { retailPriceKobo: 250_000 },
        priceBreaks: [],
        costPriceKobo: 150_000,
        stockByLocation: [
          { storeId: store._id.toString(), quantity: 2, binLocation: "R1" },
        ],
      },
      true,
      ownerIdString,
    );
    assert.equal(rice.success, true, JSON.stringify(rice));
    if (!rice.success) return;
    const productId = rice.product._id.toString();

    const supplier = await createSupplierService(tenantIdString, ownerIdString, {
      name: "Return Wholesale",
      phone: "08077778888",
    });
    assert.equal(supplier.success, true);
    if (!supplier.success) return;

    const created = await createPurchaseOrderService(
      tenantIdString,
      ownerIdString,
      {
        supplierId: supplier.supplier._id,
        storeId: store._id.toString(),
        items: [{ productId, quantity: 10 }],
        status: "ordered",
      },
    );
    assert.equal(created.success, true, JSON.stringify(created));
    if (!created.success) return;
    const orderId = created.purchaseOrder._id;

    const received = await receivePurchaseOrderService(
      tenantIdString,
      ownerIdString,
      orderId,
      { items: [{ index: 0, quantity: 4 }] },
    );
    assert.equal(received.success, true, JSON.stringify(received));
    if (!received.success) return;
    assert.equal(received.purchaseOrder.items[0]?.receivedQuantity, 4);

    // Partial cancellation reduces what is still expected without moving stock.
    const partiallyCancelled = await cancelPurchaseOrderService(
      tenantIdString,
      ownerIdString,
      orderId,
      { items: [{ index: 0, quantity: 3 }], reason: "Supplier shortfall" },
    );
    assert.equal(partiallyCancelled.success, true, JSON.stringify(partiallyCancelled));
    if (!partiallyCancelled.success) return;
    assert.equal(partiallyCancelled.purchaseOrder.status, "partially_received");
    assert.equal(partiallyCancelled.purchaseOrder.items[0]?.cancelledQuantity, 3);
    assert.equal(partiallyCancelled.purchaseOrder.items[0]?.remainingQuantity, 3);
    assert.equal(partiallyCancelled.purchaseOrder.cancelledAt, undefined);

    const suggestions = await listRestockSuggestionsService(tenantIdString);
    assert.equal(suggestions.suggestions[0]?.incomingQuantity, 3);

    const closed = await cancelPurchaseOrderService(
      tenantIdString,
      ownerIdString,
      orderId,
      { reason: "Supplier could not supply the rest" },
    );
    assert.equal(closed.success, true, JSON.stringify(closed));
    if (!closed.success) return;
    assert.equal(closed.purchaseOrder.status, "cancelled");
    assert.equal(closed.purchaseOrder.items[0]?.cancelledQuantity, 6);
    assert.equal(closed.purchaseOrder.items[0]?.remainingQuantity, 0);
    assert.ok(closed.purchaseOrder.cancelledAt);
    assert.equal(
      closed.purchaseOrder.cancelReason,
      "Supplier could not supply the rest",
    );

    const afterCloseSuggestions =
      await listRestockSuggestionsService(tenantIdString);
    assert.equal(afterCloseSuggestions.suggestions[0]?.incomingQuantity, 0);

    const cancelAgain = await cancelPurchaseOrderService(
      tenantIdString,
      ownerIdString,
      orderId,
      {},
    );
    assert.equal(cancelAgain.success, false);
    if (!cancelAgain.success) assert.equal(cancelAgain.status, 409);

    // Returning received units removes stock and keeps the order history.
    const returned = await returnPurchaseOrderService(
      tenantIdString,
      ownerIdString,
      orderId,
      { items: [{ index: 0, quantity: 2 }], reason: "Two bags torn" },
    );
    assert.equal(returned.success, true, JSON.stringify(returned));
    if (!returned.success) return;
    assert.equal(returned.unitsReturned, 2);
    assert.equal(returned.purchaseOrder.items[0]?.returnedQuantity, 2);
    assert.equal(returned.purchaseOrder.items[0]?.returnableQuantity, 2);

    let fresh = await productModel.findById(productId).lean();
    assert.equal(fresh?.quantityInStock, 4);

    const returnAdjustments = await StockAdjustment.find({
      tenantId,
      productId: rice.product._id,
      reason: "supplier_return",
    }).lean();
    assert.equal(returnAdjustments.length, 1);
    assert.equal(returnAdjustments[0]?.delta, -2);
    assert.equal(returnAdjustments[0]?.previousQuantity, 6);
    assert.equal(returnAdjustments[0]?.newQuantity, 4);

    const activity = await LocationActivity.findOne({
      tenantId,
      type: "supplier_return",
    }).lean();
    assert.ok(activity, "return writes a location activity row");
    assert.match(activity.message, /Returned 2 units to Return Wholesale/);

    const auditRows = await AuditLog.countDocuments({
      tenantId,
      action: "purchase_order_returned",
    });
    assert.equal(auditRows, 1);

    const overReturn = await returnPurchaseOrderService(
      tenantIdString,
      ownerIdString,
      orderId,
      { items: [{ index: 0, quantity: 3 }] },
    );
    assert.equal(overReturn.success, false);
    if (!overReturn.success) {
      assert.equal(overReturn.status, 400);
      assert.match(overReturn.message, /Only 2 left to return/);
    }

    const returnRest = await returnPurchaseOrderService(
      tenantIdString,
      ownerIdString,
      orderId,
      { items: [{ index: 0, quantity: 2 }] },
    );
    assert.equal(returnRest.success, true, JSON.stringify(returnRest));
    if (returnRest.success) {
      assert.equal(returnRest.purchaseOrder.items[0]?.returnableQuantity, 0);
    }

    const returnNothing = await returnPurchaseOrderService(
      tenantIdString,
      ownerIdString,
      orderId,
      { items: [{ index: 0, quantity: 1 }] },
    );
    assert.equal(returnNothing.success, false);
    if (!returnNothing.success) assert.equal(returnNothing.status, 409);

    // Current shelf stock is a hard limit even when the order received more.
    const second = await createPurchaseOrderService(
      tenantIdString,
      ownerIdString,
      {
        supplierId: supplier.supplier._id,
        storeId: store._id.toString(),
        items: [{ productId, quantity: 5 }],
        status: "ordered",
      },
    );
    assert.equal(second.success, true);
    if (!second.success) return;
    const secondReceived = await receivePurchaseOrderService(
      tenantIdString,
      ownerIdString,
      second.purchaseOrder._id,
      { items: [{ index: 0, quantity: 5 }] },
    );
    assert.equal(secondReceived.success, true);

    const adjusted = await adjustStockService(
      tenantIdString,
      ownerIdString,
      store._id.toString(),
      { productId, newQuantity: 1, reason: "correction" },
    );
    assert.equal(adjusted.success, true, JSON.stringify(adjusted));

    const stockLimited = await returnPurchaseOrderService(
      tenantIdString,
      ownerIdString,
      second.purchaseOrder._id,
      { items: [{ index: 0, quantity: 2 }] },
    );
    assert.equal(stockLimited.success, false);
    if (!stockLimited.success) {
      assert.equal(stockLimited.status, 409);
      assert.match(stockLimited.message, /Only 1 unit of Rice is in stock/);
    }
    fresh = await productModel.findById(productId).lean();
    assert.equal(fresh?.quantityInStock, 1);

    const stockLimitedOrder = await getPurchaseOrderService(
      tenantIdString,
      second.purchaseOrder._id,
    );
    assert.equal(stockLimitedOrder.success, true);
    if (stockLimitedOrder.success) {
      assert.equal(stockLimitedOrder.purchaseOrder.items[0]?.returnedQuantity, 0);
    }
  } finally {
    await db.close();
  }
});

test("purchase order HTTP routes validate input and enforce role gates", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const {
      createTestActor,
      moveActorToTenant,
      withServer,
    } = await import("./http-harness.js");
    const [
      { createProductService },
      { default: tenantModel },
      { default: storeModel },
    ] = await Promise.all([
      import("../services/product.service.js"),
      import("../models/tenant.model.js"),
      import("../models/store.model.js"),
    ]);

    await withServer(async () => {
      const owner = await createTestActor({
        name: "PO Owner",
        isOnboarded: false,
        tenantName: "PO Shop",
      });
      const staff = await createTestActor({
        name: "PO Staff",
        isOnboarded: false,
        tenantName: "PO Staff Shop",
      });
      await moveActorToTenant(staff, owner.tenantId, "staff");

      const tenantObjectId = new Types.ObjectId(owner.tenantId);
      const tenant = await tenantModel.findById(tenantObjectId).lean();
      const store = await storeModel.create({
        tenantId: tenantObjectId,
        owner: tenant?.owner ?? new Types.ObjectId(owner.userId),
        businessName: "PO Shop",
        category: ["provision"],
        address: "5 Market Road",
        store: { shop: "shop", location: "Main", landmark: "Near" },
        isDefault: true,
      });
      const product = await createProductService(
        owner.tenantId,
        {
          name: "Beans",
          category: "foodstuff",
          sellingUnit: "bag",
          prices: { retailPriceKobo: 200_000 },
          priceBreaks: [],
          costPriceKobo: 120_000,
          stockByLocation: [
            { storeId: store._id.toString(), quantity: 3, binLocation: "C3" },
          ],
        },
        true,
        owner.userId,
      );
      assert.equal(product.success, true, JSON.stringify(product));
      if (!product.success) return;

      const createSupplier = await owner.request("/v1/suppliers", {
        method: "POST",
        body: { name: "Mainland Wholesale", phone: "08055556666" },
      });
      assert.equal(createSupplier.status, 201, createSupplier.text);
      const supplierId = createSupplier.json.body.supplier._id as string;

      const listSuppliers = await owner.request("/v1/suppliers?search=mainland");
      assert.equal(listSuppliers.status, 200);
      assert.equal(listSuppliers.json.body.suppliers.length, 1);
      assert.equal(listSuppliers.json.body.suppliers[0].openOrderCount, 0);

      const badOrder = await owner.request("/v1/purchase-orders", {
        method: "POST",
        body: {
          supplierId,
          storeId: store._id.toString(),
          items: [{ productId: product.product._id.toString(), quantity: 0 }],
        },
      });
      assert.equal(badOrder.status, 400);

      const createOrder = await owner.request("/v1/purchase-orders", {
        method: "POST",
        body: {
          supplierId,
          storeId: store._id.toString(),
          items: [
            { productId: product.product._id.toString(), quantity: 2 },
          ],
          status: "ordered",
        },
      });
      assert.equal(createOrder.status, 201, createOrder.text);
      const order = createOrder.json.body.purchaseOrder;
      assert.equal(order.reference, "PO-0001");
      assert.equal(order.items[0].binLocation, "C3");
      assert.equal(order.items[0].unitCostKobo, 120_000);

      const listOrders = await owner.request(
        "/v1/purchase-orders?status=ordered",
      );
      assert.equal(listOrders.status, 200);
      assert.equal(listOrders.json.body.orders.length, 1);

      // Staff can record a receipt but cannot mark an order as ordered.
      const staffDraft = await staff.request("/v1/purchase-orders", {
        method: "POST",
        body: {
          supplierId,
          storeId: store._id.toString(),
          items: [
            { productId: product.product._id.toString(), quantity: 1 },
          ],
        },
      });
      assert.equal(staffDraft.status, 201, staffDraft.text);
      const staffOrder = await staff.request(
        `/v1/purchase-orders/${staffDraft.json.body.purchaseOrder._id}/order`,
        { method: "POST" },
      );
      assert.equal(staffOrder.status, 403);

      const receive = await staff.request(
        `/v1/purchase-orders/${order._id}/receive`,
        {
          method: "POST",
          body: { items: [{ index: 0, quantity: 2 }], note: "Arrived early" },
        },
      );
      assert.equal(receive.status, 200, receive.text);
      assert.equal(receive.json.body.purchaseOrder.status, "received");

      const staffReturn = await staff.request(
        `/v1/purchase-orders/${order._id}/return`,
        {
          method: "POST",
          body: { items: [{ index: 0, quantity: 1 }] },
        },
      );
      assert.equal(staffReturn.status, 403);

      const ownerReturn = await owner.request(
        `/v1/purchase-orders/${order._id}/return`,
        {
          method: "POST",
          body: {
            items: [{ index: 0, quantity: 1 }],
            reason: "One bag damaged",
          },
        },
      );
      assert.equal(ownerReturn.status, 200, ownerReturn.text);
      assert.equal(
        ownerReturn.json.body.purchaseOrder.items[0].returnedQuantity,
        1,
      );
      assert.equal(
        ownerReturn.json.body.purchaseOrder.items[0].returnableQuantity,
        1,
      );

      const detail = await owner.request(`/v1/purchase-orders/${order._id}`);
      assert.equal(detail.status, 200);
      assert.equal(detail.json.body.purchaseOrder.progress.percent, 100);

      // Partial cancellation keeps the order open until the remainder goes.
      const partialOrder = await owner.request("/v1/purchase-orders", {
        method: "POST",
        body: {
          supplierId,
          storeId: store._id.toString(),
          items: [{ productId: product.product._id.toString(), quantity: 3 }],
          status: "ordered",
        },
      });
      assert.equal(partialOrder.status, 201, partialOrder.text);
      const partialOrderId = partialOrder.json.body.purchaseOrder._id as string;
      const partialReceive = await staff.request(
        `/v1/purchase-orders/${partialOrderId}/receive`,
        { method: "POST", body: { items: [{ index: 0, quantity: 1 }] } },
      );
      assert.equal(partialReceive.status, 200, partialReceive.text);

      const partialCancel = await owner.request(
        `/v1/purchase-orders/${partialOrderId}/cancel`,
        {
          method: "POST",
          body: {
            items: [{ index: 0, quantity: 1 }],
            reason: "Supplier shortfall",
          },
        },
      );
      assert.equal(partialCancel.status, 200, partialCancel.text);
      assert.equal(
        partialCancel.json.body.purchaseOrder.status,
        "partially_received",
      );
      assert.equal(
        partialCancel.json.body.purchaseOrder.items[0].remainingQuantity,
        1,
      );

      const closeRemainder = await owner.request(
        `/v1/purchase-orders/${partialOrderId}/cancel`,
        {
          method: "POST",
          body: { items: [{ index: 0, quantity: 1 }], reason: "Out of stock" },
        },
      );
      assert.equal(closeRemainder.status, 200, closeRemainder.text);
      assert.equal(
        closeRemainder.json.body.purchaseOrder.status,
        "cancelled",
      );

      const returnClosed = await owner.request(
        `/v1/purchase-orders/${partialOrderId}/return`,
        { method: "POST", body: { items: [{ index: 0, quantity: 1 }] } },
      );
      assert.equal(returnClosed.status, 200, returnClosed.text);
      assert.equal(
        returnClosed.json.body.purchaseOrder.items[0].returnableQuantity,
        0,
      );

      // Open draft order blocks deactivation; cancel it then deactivate.
      const blocked = await owner.request(`/v1/suppliers/${supplierId}`, {
        method: "DELETE",
      });
      assert.equal(blocked.status, 409);

      const cancel = await staff.request(
        `/v1/purchase-orders/${staffDraft.json.body.purchaseOrder._id}/cancel`,
        { method: "POST", body: {} },
      );
      assert.equal(cancel.status, 403);

      const ownerCancel = await owner.request(
        `/v1/purchase-orders/${staffDraft.json.body.purchaseOrder._id}/cancel`,
        { method: "POST", body: {} },
      );
      assert.equal(ownerCancel.status, 200);

      const deactivate = await owner.request(`/v1/suppliers/${supplierId}`, {
        method: "DELETE",
      });
      assert.equal(deactivate.status, 200);
    });
  } finally {
    await db.close();
  }
});

/**
 * Restock suggestions list locations that are out or low, suggest a quantity
 * above open purchase orders, and remember the supplier and cost from the
 * last order for that product.
 */
test("restock suggestions account for open purchase orders and last supplier", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  try {
    const [
      { createSupplierService },
      {
        createPurchaseOrderService,
        listRestockSuggestionsService,
        orderPurchaseOrderService,
      },
      { createProductService },
      { default: authUserModel },
      { default: memberModel },
      { default: tenantModel },
      { default: storeModel },
    ] = await Promise.all([
      import("../services/supplier.service.js"),
      import("../services/purchase-order.service.js"),
      import("../services/product.service.js"),
      import("../models/auth-user.model.js"),
      import("../models/member.model.js"),
      import("../models/tenant.model.js"),
      import("../models/store.model.js"),
    ]);

    const tenantId = new Types.ObjectId();
    const ownerId = new Types.ObjectId();
    const tenantIdString = tenantId.toString();
    const ownerIdString = ownerId.toString();

    await tenantModel.collection.insertOne({
      _id: tenantId,
      name: "Restock Suggestions",
      owner: ownerId,
      isActive: true,
    });
    await memberModel.collection.insertOne({
      organizationId: tenantId,
      userId: ownerId,
      role: "owner",
      status: "active",
      createdAt: new Date(),
    });
    await authUserModel.collection.insertOne({
      _id: ownerId,
      name: "Owner",
      email: "restock-suggestions@example.com",
    });

    const store = await storeModel.create({
      tenantId,
      owner: ownerId,
      businessName: "Restock Suggestions",
      category: ["provision"],
      address: "1 Test Road",
      store: { shop: "shop", location: "Main", landmark: "Near" },
      isDefault: true,
      lowStockThreshold: 10,
      leadTimeDays: 7,
    });

    const low = await createProductService(
      tenantIdString,
      {
        name: "Beans",
        category: "foodstuff",
        sellingUnit: "bag",
        prices: { retailPriceKobo: 90_000 },
        priceBreaks: [],
        costPriceKobo: 50_000,
        stockByLocation: [{ storeId: store._id.toString(), quantity: 0 }],
      },
      true,
      ownerIdString,
    );
    assert.equal(low.success, true, JSON.stringify(low));
    if (!low.success) return;

    const healthy = await createProductService(
      tenantIdString,
      {
        name: "Garri",
        category: "foodstuff",
        sellingUnit: "bag",
        prices: { retailPriceKobo: 30_000 },
        priceBreaks: [],
        costPriceKobo: 20_000,
        stockByLocation: [{ storeId: store._id.toString(), quantity: 100 }],
      },
      true,
      ownerIdString,
    );
    assert.equal(healthy.success, true, JSON.stringify(healthy));
    if (!healthy.success) return;

    const supplier = await createSupplierService(tenantIdString, ownerIdString, {
      name: "Lagos Wholesale",
      phone: "08011112222",
    });
    assert.equal(supplier.success, true);
    if (!supplier.success) return;

    const created = await createPurchaseOrderService(
      tenantIdString,
      ownerIdString,
      {
        supplierId: supplier.supplier._id,
        storeId: store._id.toString(),
        items: [{ productId: low.product._id.toString(), quantity: 10 }],
        status: "ordered",
      },
    );
    assert.equal(created.success, true, JSON.stringify(created));
    if (!created.success) return;

    const suggestions = await listRestockSuggestionsService(tenantIdString);
    assert.equal(suggestions.suggestions.length, 1);
    const suggestion = suggestions.suggestions[0]!;
    assert.equal(suggestion.productId, low.product._id.toString());
    assert.equal(suggestion.reason, "out_of_stock");
    assert.equal(suggestion.quantity, 0);
    assert.equal(suggestion.incomingQuantity, 10);
    // Fallback target is twice the threshold (20); 10 already on the way.
    assert.equal(suggestion.suggestedQuantity, 10);
    assert.equal(suggestion.unitCostKobo, 50_000);
    assert.deepEqual(suggestion.lastSupplier, {
      supplierId: supplier.supplier._id,
      name: "Lagos Wholesale",
    });

    // A draft order has not been placed, so it does not count as incoming.
    const draft = await createPurchaseOrderService(
      tenantIdString,
      ownerIdString,
      {
        supplierId: supplier.supplier._id,
        storeId: store._id.toString(),
        items: [{ productId: low.product._id.toString(), quantity: 5 }],
        status: "draft",
      },
    );
    assert.equal(draft.success, true);
    if (!draft.success) return;
    const afterDraft = await listRestockSuggestionsService(tenantIdString);
    assert.equal(afterDraft.suggestions[0]?.incomingQuantity, 10);

    // Once ordered, the extra 5 units reduce the suggested quantity.
    const orderedDraft = await orderPurchaseOrderService(
      tenantIdString,
      ownerIdString,
      draft.purchaseOrder._id,
    );
    assert.equal(orderedDraft.success, true);
    const afterOrder = await listRestockSuggestionsService(tenantIdString);
    assert.equal(afterOrder.suggestions[0]?.incomingQuantity, 15);
    assert.equal(afterOrder.suggestions[0]?.suggestedQuantity, 5);
  } finally {
    await db.close();
  }
});
