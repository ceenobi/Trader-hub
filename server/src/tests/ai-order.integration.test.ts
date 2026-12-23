import assert from "node:assert/strict";
import { test } from "node:test";
import { Types } from "mongoose";
import { connectTestDb } from "./test-db.js";
import { orderFixtures } from "../libs/ai/order-fixtures.js";

/**
 * Phase 0 measurement for AI order capture: with a realistic catalogue and
 * 20 real-style order messages, how often does the Mongo-only resolver find
 * the right product, and how often is it confident enough to auto-match?
 *
 * The point is the printed rate, not a perfect score: it decides the
 * thresholds and shows where the vector index (Phase 1) is needed.
 */
test("order capture resolves fixture lines against a seeded catalogue", async (t) => {
  const db = await connectTestDb();
  if (!db) {
    t.skip("TEST_MONGO_URI is not set");
    return;
  }

  const [
    { default: productModel },
    { default: customerModel },
    { resolveCustomer, resolveProductLine },
  ] = await Promise.all([
    import("../models/product.model.js"),
    import("../models/customer.model.js"),
    import("../services/ai-order.service.js"),
  ]);

  const tenantId = new Types.ObjectId();
  const products = [
    { name: "Indomie Instant Noodles", category: "foodstuff", sellingUnit: "carton" },
    { name: "Royal Stallion Rice 50kg", category: "grains", sellingUnit: "bag" },
    { name: "Peak Milk Powder", category: "dairy", sellingUnit: "carton" },
    { name: "Ankara Fabric", category: "textiles", sellingUnit: "yard" },
    { name: "Dangote Sugar 50kg", category: "foodstuff", sellingUnit: "bag" },
    { name: "Golden Penny Semovita", category: "foodstuff", sellingUnit: "carton" },
    { name: "Milo Chocolate Drink", category: "beverages", sellingUnit: "pack" },
    { name: "Blue Band Margarine", category: "provisions", sellingUnit: "pack" },
  ];
  await productModel.collection.insertMany(
    products.map((product) => ({ ...product, tenantId })),
  );
  await customerModel.collection.insertMany([
    { tenantId, name: "Mama Ngozi", phone: "+2348011122233", isActive: true },
    { tenantId, name: "Chinedu Okafor", phone: "08034567890", isActive: true },
    { tenantId, name: "Aisha Bello", phone: "+2347065432109", isActive: true },
    { tenantId, name: "Emeka Nwosu", phone: "09012223344", isActive: true },
  ]);

  let expectedLines = 0;
  let autoCorrect = 0;
  let recalled = 0;
  let falsePositives = 0;
  const misses: string[] = [];

  for (const fixture of orderFixtures) {
    for (const item of fixture.items) {
      const result = await resolveProductLine(tenantId.toString(), {
        rawName: item.rawName,
        unit: item.unit,
      });
      if (!item.expectProduct) {
        if (result.match) {
          falsePositives += 1;
          misses.push(
            `${fixture.name}: "${item.rawName}" wrongly matched ${result.match.name}`,
          );
        }
        continue;
      }

      expectedLines += 1;
      const names = [
        ...(result.match ? [result.match.name] : []),
        ...result.candidates.map((candidate) => candidate.name),
      ];
      if (result.match?.name === item.expectProduct) autoCorrect += 1;
      if (item.expectAuto) {
        assert.equal(
          result.match?.name,
          item.expectProduct,
          `${fixture.name}: "${item.rawName}" should auto-match`,
        );
      }
      if (names.includes(item.expectProduct)) {
        recalled += 1;
      } else {
        misses.push(
          `${fixture.name}: "${item.rawName}" did not find ${item.expectProduct} (saw ${names.join(", ") || "nothing"})`,
        );
      }
    }

    if (fixture.expectCustomer && fixture.customer) {
      const customer = await resolveCustomer(
        tenantId.toString(),
        fixture.customer,
      );
      assert.equal(
        customer.match?.name,
        fixture.expectCustomer,
        `${fixture.name}: customer should auto-match`,
      );
    }
  }

  const autoRate = autoCorrect / expectedLines;
  const recallRate = recalled / expectedLines;
  console.log(
    `Phase 0 matching: auto ${autoCorrect}/${expectedLines} (${Math.round(autoRate * 100)}%), ` +
      `found in match or candidates ${recalled}/${expectedLines} (${Math.round(recallRate * 100)}%), ` +
      `false positives ${falsePositives}`,
  );
  for (const miss of misses) console.log(`  - ${miss}`);

  assert.equal(falsePositives, 0, "a confident wrong match is the one failure that matters");
  assert.ok(recallRate >= 0.9, `recall was ${recallRate}`);
  assert.ok(autoRate >= 0.5, `auto-match rate was ${autoRate}`);

  await t.test("the vector index widens matching when Mongo misses", async () => {
    const peak = await productModel
      .findOne({ tenantId, name: "Peak Milk Powder" })
      .select("_id")
      .lean();
    assert.ok(peak);

    const fakeVector = {
      upsert: async () => {},
      query: async () => [
        {
          id: `product:${peak._id.toString()}`,
          score: 0.9,
          metadata: { entityId: peak._id.toString() },
        },
      ],
      deleteIds: async () => {},
      deleteNamespace: async () => {},
    };

    // "powder milk": no token anchors the name and the whole string is not a
    // substring, so MongoDB alone finds nothing.
    const withoutVector = await resolveProductLine(
      tenantId.toString(),
      { rawName: "powder milk" },
      null,
    );
    assert.equal(withoutVector.candidates.length, 0);

    const withVector = await resolveProductLine(
      tenantId.toString(),
      { rawName: "powder milk" },
      fakeVector,
    );
    assert.ok(
      withVector.candidates.some(
        (candidate) => candidate.name === "Peak Milk Powder",
      ),
      "a vector hit should become a scored candidate",
    );
  });

  await t.test("a draft matches, is capped and is audited", async () => {
    const [
      { buildOrderDraftService, AI_ORDER_DRAFT_MONTHLY_LIMIT },
      { default: tenantModel },
      { default: AuditLog },
    ] = await Promise.all([
      import("../services/ai-order.service.js"),
      import("../models/tenant.model.js"),
      import("../models/audit-log.model.js"),
    ]);

    const ownerId = new Types.ObjectId();
    await tenantModel.collection.insertOne({
      _id: tenantId,
      name: "Draft business",
      owner: ownerId,
      isActive: true,
      aiEnabled: true,
      aiUsage: { month: "2026-12", count: 0 },
    });

    const provider = {
      name: "fake",
      extractOrder: async () => ({
        customer: { rawName: "Mama Ngozi" },
        items: [{ rawName: "indomie", quantity: 3, unit: "carton" }],
      }),
      extractOrderFromImage: async () => ({
        customer: { rawName: "Mama Ngozi" },
        items: [{ rawName: "indomie", quantity: 3, unit: "carton" }],
      }),
      transcribe: async () => "3 carton indomie for Mama Ngozi",
      embed: async () => [],
    };
    const now = new Date("2026-12-22T10:00:00Z");
    const base = {
      tenantId: tenantId.toString(),
      actorId: ownerId.toString(),
      actorRole: "owner" as const,
      text: "3 carton indomie for Mama Ngozi",
      storeId: new Types.ObjectId().toString(),
      scope: null,
      provider,
      vectorIndex: null,
      now,
    };

    const result = await buildOrderDraftService(base);
    assert.ok(result.success);
    assert.equal(result.draft.customer.match?.name, "Mama Ngozi");
    assert.equal(
      result.draft.items[0].match?.name,
      "Indomie Instant Noodles",
    );
    assert.equal(
      await AuditLog.countDocuments({ tenantId, action: "ai_order_capture" }),
      1,
      "one audit row per parse, without the raw text",
    );
    let tenant = await tenantModel.findById(tenantId).select("aiUsage").lean();
    assert.equal(tenant?.aiUsage?.count, 1);

    // The photo path produces the same draft shape.
    const fromPhoto = await buildOrderDraftService({
      ...base,
      text: undefined,
      photo: "data:image/jpeg;base64,AAAA",
    });
    assert.ok(fromPhoto.success);
    assert.equal(fromPhoto.draft.items[0].match?.name, "Indomie Instant Noodles");

    // The voice path transcribes first and returns what was heard.
    const fromVoice = await buildOrderDraftService({
      ...base,
      text: undefined,
      audio: "data:audio/webm;base64,AAAA",
    });
    assert.ok(fromVoice.success);
    assert.equal(
      fromVoice.draft.transcript,
      "3 carton indomie for Mama Ngozi",
    );

    // Exactly one input, never both.
    const both = await buildOrderDraftService({
      ...base,
      photo: "data:image/jpeg;base64,AAAA",
    });
    assert.equal(both.success, false);
    if (!both.success) assert.equal(both.status, 400);

    // Owner switch off.
    await tenantModel.collection.updateOne(
      { _id: tenantId },
      { $set: { aiEnabled: false } },
    );
    const disabled = await buildOrderDraftService(base);
    assert.equal(disabled.success, false);
    if (!disabled.success) assert.equal(disabled.status, 403);

    // Monthly cap.
    await tenantModel.collection.updateOne(
      { _id: tenantId },
      {
        $set: {
          aiEnabled: true,
          aiUsage: { month: "2026-12", count: AI_ORDER_DRAFT_MONTHLY_LIMIT },
        },
      },
    );
    const capped = await buildOrderDraftService(base);
    assert.equal(capped.success, false);
    if (!capped.success) assert.equal(capped.status, 429);

    // Provider failure releases the claimed slot.
    await tenantModel.collection.updateOne(
      { _id: tenantId },
      { $set: { "aiUsage.count": 0 } },
    );
    const failing = {
      ...provider,
      extractOrder: async () => {
        throw new Error("model down");
      },
    };
    const failed = await buildOrderDraftService({ ...base, provider: failing });
    assert.equal(failed.success, false);
    if (!failed.success) assert.equal(failed.status, 502);
    tenant = await tenantModel.findById(tenantId).select("aiUsage").lean();
    assert.equal(tenant?.aiUsage?.count, 0);

    // Location scope is checked before anything else.
    const denied = await buildOrderDraftService({
      ...base,
      storeId: new Types.ObjectId().toString(),
      scope: [new Types.ObjectId().toString()],
    });
    assert.equal(denied.success, false);
    if (!denied.success) assert.equal(denied.status, 403);
  });

  await t.test("the owner switch flips the flag and is audited", async () => {
    const [{ setAiOrderCaptureService }, { default: tenantModel }, { default: AuditLog }] =
      await Promise.all([
        import("../services/tenant.service.js"),
        import("../models/tenant.model.js"),
        import("../models/audit-log.model.js"),
      ]);
    const actorId = new Types.ObjectId().toString();

    const off = await setAiOrderCaptureService({
      tenantId: tenantId.toString(),
      actorId,
      enabled: false,
    });
    assert.ok(off.success);
    assert.equal(off.aiEnabled, false);
    const tenant = await tenantModel
      .findById(tenantId)
      .select("aiEnabled")
      .lean();
    assert.equal(tenant?.aiEnabled, false);
    assert.equal(
      await AuditLog.countDocuments({
        tenantId,
        action: "ai_settings_changed",
      }),
      1,
    );
  });

  await t.test("a confirmed alias is checked before fuzzy matching", async () => {
    const [{ learnOrderAliasesService }, { default: productAliasModel }] =
      await Promise.all([
        import("../services/ai-order.service.js"),
        import("../models/product-alias.model.js"),
      ]);
    const peak = await productModel
      .findOne({ tenantId, name: "Peak Milk Powder" })
      .select("_id")
      .lean();
    assert.ok(peak);

    const learned = await learnOrderAliasesService({
      tenantId: tenantId.toString(),
      matches: [
        { rawName: "powder milk", productId: peak._id.toString() },
      ],
    });
    assert.ok(learned.success);
    assert.equal(learned.learned, 1);

    // "powder milk" is not found by the Mongo anchors alone (see the vector
    // test above); the alias is what makes it exact now.
    const resolved = await resolveProductLine(
      tenantId.toString(),
      { rawName: "powder milk" },
      null,
    );
    assert.equal(resolved.match?.name, "Peak Milk Powder");
    assert.equal(resolved.match?.score, 1);

    // A second confirmation increases hits rather than duplicating.
    await learnOrderAliasesService({
      tenantId: tenantId.toString(),
      matches: [
        { rawName: "powder milk", productId: peak._id.toString() },
      ],
    });
    const alias = await productAliasModel
      .findOne({ tenantId, rawName: "powder milk" })
      .lean();
    assert.equal(alias?.hits, 2);

    // Another business cannot learn this alias about our product...
    const foreign = await learnOrderAliasesService({
      tenantId: new Types.ObjectId().toString(),
      matches: [
        { rawName: "powder milk", productId: peak._id.toString() },
      ],
    });
    assert.equal(foreign.success, false);
    // ...and does not inherit it.
    const other = await resolveProductLine(
      new Types.ObjectId().toString(),
      { rawName: "powder milk" },
      null,
    );
    assert.equal(other.match, null);
  });

  await t.test("a supplier receipt fills the receive quantities", async () => {
    const [{ buildPurchaseReceiptDraftService }, { default: purchaseOrderModel }, { default: tenantModel }] =
      await Promise.all([
        import("../services/ai-order.service.js"),
        import("../models/purchase-order.model.js"),
        import("../models/tenant.model.js"),
      ]);

    // The previous subtests left the switch off and the counter dirty.
    await tenantModel.collection.updateOne(
      { _id: tenantId },
      { $set: { aiEnabled: true, aiUsage: { month: "2026-12", count: 0 } } },
    );

    const purchaseOrderId = new Types.ObjectId();
    const storeId = new Types.ObjectId();
    await purchaseOrderModel.collection.insertOne({
      _id: purchaseOrderId,
      tenantId,
      storeId,
      reference: `PO-${Date.now()}`,
      status: "ordered",
      items: [
        {
          productId: new Types.ObjectId(),
          name: "Indomie Instant Noodles",
          quantity: 10,
          receivedQuantity: 0,
          cancelledQuantity: 0,
        },
        {
          productId: new Types.ObjectId(),
          name: "Peak Milk Powder",
          quantity: 5,
          receivedQuantity: 1,
          cancelledQuantity: 0,
        },
      ],
    });

    const provider = {
      name: "fake",
      extractOrder: async () => ({ items: [] }),
      extractOrderFromImage: async () => ({
        items: [
          { rawName: "indomie noodles", quantity: 7 },
          { rawName: "peak milk", quantity: 9 },
          { rawName: "unknown thing", quantity: 1 },
        ],
      }),
      transcribe: async () => "",
      embed: async () => [],
    };

    const result = await buildPurchaseReceiptDraftService({
      tenantId: tenantId.toString(),
      actorId: new Types.ObjectId().toString(),
      actorRole: "owner",
      purchaseOrderId: purchaseOrderId.toString(),
      photo: "data:image/jpeg;base64,AAAA",
      scope: null,
      provider,
      now: new Date("2026-12-22T10:00:00Z"),
    });
    assert.ok(result.success);
    const byIndex = new Map(
      result.draft.lines.map((line) => [line.index, line]),
    );
    assert.equal(byIndex.get(0)?.suggestedQuantity, 7);
    // Never more than is still expected: 5 ordered - 1 received = 4.
    assert.equal(byIndex.get(1)?.suggestedQuantity, 4);
    assert.deepEqual(result.draft.unmatched, ["unknown thing"]);

    // A member who cannot see the order's location gets a 404.
    const denied = await buildPurchaseReceiptDraftService({
      tenantId: tenantId.toString(),
      actorId: new Types.ObjectId().toString(),
      actorRole: "staff",
      purchaseOrderId: purchaseOrderId.toString(),
      photo: "data:image/jpeg;base64,AAAA",
      scope: [new Types.ObjectId().toString()],
      provider,
    });
    assert.equal(denied.success, false);
    if (!denied.success) assert.equal(denied.status, 404);
  });
});
