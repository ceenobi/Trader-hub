import type { OrderExtraction } from "./order-parser.js";

/**
 * Realistic order messages for the Phase 0 matching measurement.
 *
 * `expectProduct` names a product in the test catalogue
 * (`tests/ai-order.integration.test.ts`); `expectAuto` says it must be the
 * single match rather than one of the "did you mean?" candidates. Lines
 * without `expectProduct` must not be auto-matched - a confident wrong match
 * is worse than asking.
 */
export type OrderFixture = {
  name: string;
  text: string;
  customer?: { rawName?: string; rawPhone?: string };
  expectCustomer?: string;
  carryHintKobo?: number;
  items: Array<{
    rawName: string;
    quantity: number;
    unit?: string;
    expectProduct?: string;
    expectAuto?: boolean;
  }>;
};

/** The extraction the model should return for a fixture, in contract shape. */
export const fixtureExtraction = (fixture: OrderFixture): OrderExtraction => ({
  customer: fixture.customer ?? {},
  items: fixture.items.map((item) => ({
    rawName: item.rawName,
    quantity: item.quantity,
    ...(item.unit && { unit: item.unit }),
  })),
  ...(fixture.carryHintKobo !== undefined && {
    carryHintKobo: fixture.carryHintKobo,
  }),
});

export const orderFixtures: OrderFixture[] = [
  {
    name: "short product name, exact customer",
    text: "3 carton indomie for Mama Ngozi",
    customer: { rawName: "Mama Ngozi" },
    expectCustomer: "Mama Ngozi",
    items: [
      {
        rawName: "indomie",
        quantity: 3,
        unit: "carton",
        expectProduct: "Indomie Instant Noodles",
        expectAuto: true,
      },
    ],
  },
  {
    name: "two lines, customer by first name",
    text: "2 bags rice 50kg and 1 carton milk, Aisha",
    customer: { rawName: "Aisha" },
    items: [
      { rawName: "rice 50kg", quantity: 2, unit: "bag", expectProduct: "Royal Stallion Rice 50kg" },
      { rawName: "milk", quantity: 1, unit: "carton", expectProduct: "Peak Milk Powder" },
    ],
  },
  {
    name: "customer by phone in local form",
    text: "customer wey owe me: 08011122233 - 1 bundle ankara",
    customer: { rawPhone: "08011122233" },
    expectCustomer: "Mama Ngozi",
    items: [
      {
        rawName: "ankara",
        quantity: 1,
        unit: "bundle",
        expectProduct: "Ankara Fabric",
        expectAuto: true,
      },
    ],
  },
  {
    name: "full product name, full customer name",
    text: "peak milk 4 packs for Chinedu Okafor",
    customer: { rawName: "Chinedu Okafor" },
    expectCustomer: "Chinedu Okafor",
    items: [
      {
        rawName: "peak milk",
        quantity: 4,
        unit: "pack",
        expectProduct: "Peak Milk Powder",
        expectAuto: true,
      },
    ],
  },
  {
    name: "bag unit for a bag product",
    text: "1 bag sugar 50kg - Emeka Nwosu",
    customer: { rawName: "Emeka Nwosu" },
    expectCustomer: "Emeka Nwosu",
    items: [
      {
        rawName: "sugar 50kg",
        quantity: 1,
        unit: "bag",
        expectProduct: "Dangote Sugar 50kg",
      },
    ],
  },
  {
    name: "product that is not in the catalogue",
    text: "gold chain 2 for Mama Ngozi",
    customer: { rawName: "Mama Ngozi" },
    expectCustomer: "Mama Ngozi",
    items: [{ rawName: "gold chain", quantity: 2 }],
  },
  {
    name: "three-word brand",
    text: "2 carton golden penny semovita",
    items: [
      {
        rawName: "golden penny semovita",
        quantity: 2,
        unit: "carton",
        expectProduct: "Golden Penny Semovita",
        expectAuto: true,
      },
    ],
  },
  {
    name: "drink brand with a pack unit",
    text: "milo 6 packs",
    items: [
      {
        rawName: "milo",
        quantity: 6,
        unit: "pack",
        expectProduct: "Milo Chocolate Drink",
        expectAuto: true,
      },
    ],
  },
  {
    name: "two-word brand, no unit",
    text: "blue band 2",
    items: [
      {
        rawName: "blue band",
        quantity: 2,
        expectProduct: "Blue Band Margarine",
        expectAuto: true,
      },
    ],
  },
  {
    name: "old balance hinted, two lines",
    text: "3 cartons indomie and 2 bags rice for mama ngozi, she carry 45k",
    customer: { rawName: "mama ngozi" },
    expectCustomer: "Mama Ngozi",
    carryHintKobo: 4_500_000,
    items: [
      {
        rawName: "indomie",
        quantity: 3,
        unit: "carton",
        expectProduct: "Indomie Instant Noodles",
        expectAuto: true,
      },
      { rawName: "rice", quantity: 2, unit: "bag", expectProduct: "Royal Stallion Rice 50kg" },
    ],
  },
  {
    name: "one vague word is not enough",
    text: "rice",
    items: [{ rawName: "rice", quantity: 1 }],
  },
  {
    name: "unknown product in a bag",
    text: "cement 10 bags",
    items: [{ rawName: "cement", quantity: 10, unit: "bag" }],
  },
  {
    name: "textile by the yard",
    text: "ankara 5 yards for Aisha Bello",
    customer: { rawName: "Aisha Bello" },
    expectCustomer: "Aisha Bello",
    items: [
      {
        rawName: "ankara",
        quantity: 5,
        unit: "yard",
        expectProduct: "Ankara Fabric",
        expectAuto: true,
      },
    ],
  },
  {
    name: "product first, customer last",
    text: "1 carton peak milk for emeka",
    customer: { rawName: "emeka" },
    items: [
      {
        rawName: "peak milk",
        quantity: 1,
        unit: "carton",
        expectProduct: "Peak Milk Powder",
        expectAuto: true,
      },
    ],
  },
  {
    name: "single token, suffix of a brand",
    text: "semovita 2",
    items: [{ rawName: "semovita", quantity: 2, expectProduct: "Golden Penny Semovita" }],
  },
  {
    name: "brand plus commodity",
    text: "2 bags dangote sugar",
    items: [
      {
        rawName: "dangote sugar",
        quantity: 2,
        unit: "bag",
        expectProduct: "Dangote Sugar 50kg",
        expectAuto: true,
      },
    ],
  },
  {
    name: "just the brand",
    text: "indomie",
    items: [
      {
        rawName: "indomie",
        quantity: 1,
        expectProduct: "Indomie Instant Noodles",
        expectAuto: true,
      },
    ],
  },
  {
    name: "generic noun instead of brand",
    text: "5 carton noodles",
    items: [{ rawName: "noodles", quantity: 5, unit: "carton", expectProduct: "Indomie Instant Noodles" }],
  },
  {
    name: "half-typed customer name",
    text: "milk for Chinedu",
    customer: { rawName: "Chinedu" },
    items: [{ rawName: "milk", quantity: 1, expectProduct: "Peak Milk Powder" }],
  },
  {
    name: "long sentence, full product name",
    text: "3 cartons of indomie instant noodles for mama ngozi",
    customer: { rawName: "mama ngozi" },
    expectCustomer: "Mama Ngozi",
    items: [
      {
        rawName: "indomie instant noodles",
        quantity: 3,
        unit: "carton",
        expectProduct: "Indomie Instant Noodles",
        expectAuto: true,
      },
    ],
  },
];
