export type ApiSuccessResponse<Tbody = undefined> = {
  success: true;
  message: string;
} & (Tbody extends undefined ? object : { body: Tbody });

export type TenantRole = "owner" | "manager" | "staff";
export type TenantMembershipStatus = "active" | "removed";

export type IUser = {
  _id: string;
  name: string;
  email: string;
  phone: string;
  emailVerified: boolean;
  role: "user" | "admin" | "super_admin";
  isSuspended?: boolean;
  isOnboarded: boolean;
  tenantId: string;
  tenantRole: TenantRole;
  membershipStatus: TenantMembershipStatus;
  tenantName?: string;
  /** Assigned location ids; `null` means unrestricted (the owner). */
  storeIds?: string[] | null;
  twoFactorEnabled?: boolean;
};

export type AuthProvidersResponse = ApiSuccessResponse<{ google: boolean }>;

export type BetaAgreementSection = {
  heading: string;
  paragraphs: string[];
};

export type BetaAgreementDocument = {
  enabled: true;
  version: string;
  effectiveDate: string;
  title: string;
  sections: BetaAgreementSection[];
};

export type BetaAgreementStatus =
  | { enabled: false }
  | BetaAgreementDocument;

export type BetaAgreementResponse = ApiSuccessResponse<BetaAgreementStatus>;

export type AppNotificationTone = "urgent" | "warning" | "info";

export type AppNotificationNavKey =
  | "invoices"
  | "transfers"
  | "products"
  | "settings";

export type AppNotification = {
  id: string;
  navKey: AppNotificationNavKey;
  title: string;
  description: string;
  href: string;
  count: number;
  tone: AppNotificationTone;
};

export type NotificationListResponse = ApiSuccessResponse<AppNotification[]>;

export type StoredNotification = {
  _id: string;
  type: string;
  title: string;
  message?: string;
  href?: string;
  read: boolean;
  createdAt: string;
};

export type NotificationInbox = {
  items: StoredNotification[];
  unreadCount: number;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
};

export type NotificationInboxResponse = ApiSuccessResponse<NotificationInbox>;

export type NotificationCategory =
  | "payments"
  | "transfers"
  | "team"
  | "stock"
  | "invoices"
  | "verification";

export type NotificationPreferences = {
  mutedCategories: NotificationCategory[];
};

export type NotificationPreferencesResponse =
  ApiSuccessResponse<NotificationPreferences>;

export type AuthResponse = ApiSuccessResponse<{
  twoFactorRequired?: boolean;
  twoFactorMethods?: string[];
  user?: {
    email: string;
    emailVerified: boolean;
    isOnboarded: boolean;
    tenantId?: string;
    tenantRole?: TenantRole;
    membershipStatus?: TenantMembershipStatus;
  };
}>;

export type ActiveSession = {
  id: string;
  current: boolean;
  userAgent?: string | null;
  ipAddress?: string | null;
  createdAt: string;
  expiresAt: string;
};

export type SessionListResponse = ApiSuccessResponse<ActiveSession[]>;

export type EnableTwoFactorResponse = ApiSuccessResponse<{
  totpURI: string;
  backupCodes: string[];
}>;

export type RegisterResponse = ApiSuccessResponse<{ message: string }>;

export type AccountExport = {
  exportedAt: string;
  account: Record<string, unknown>;
  business: Record<string, unknown> | null;
  teamMembers: Array<Record<string, unknown>>;
  stores: Array<Record<string, unknown>>;
  products: Array<Record<string, unknown>>;
  stockTransfers: Array<Record<string, unknown>>;
  stockAdjustments: Array<Record<string, unknown>>;
  invites: Array<Record<string, unknown>>;
  customers: Array<Record<string, unknown>>;
  invoices: Array<Record<string, unknown>>;
  payments: Array<Record<string, unknown>>;
  subscription: Record<string, unknown> | null;
  subscriptionPayments: Array<Record<string, unknown>>;
};

export type AccountExportResponse = ApiSuccessResponse<AccountExport>;
export type DeleteAccountResponse = ApiSuccessResponse<{ message: string }>;

export type ForgotPasswordResponse = ApiSuccessResponse<{
  message: string;
}>;

export type ResetPasswordResponse = ApiSuccessResponse<{
  message: string;
}>;

export type VerifyEmailResponse = ApiSuccessResponse<{
  message: string;
}>;

export type ResendOtpResponse = ApiSuccessResponse<{
  message: string;
}>;

export type LogoutResponse = ApiSuccessResponse<{
  message: string;
}>;

export type GetSessionResponse = ApiSuccessResponse<IUser>;

export type StoreCategory =
  | "fabrics"
  | "electronics"
  | "phones"
  | "provision"
  | "fashion"
  | "footwear"
  | "bags"
  | "cosmetics"
  | "jewelry"
  | "foodstuff"
  | "beverages"
  | "home"
  | "furniture"
  | "hardware"
  | "building"
  | "automotive"
  | "pharmacy"
  | "stationery"
  | "agriculture"
  | "services";

export type StoreLocationType = "shop" | "warehouse";

export type Store = {
  _id: string;
  tenantId: string;
  owner: string;
  businessName: string;
  category: StoreCategory[];
  address: string;
  store: {
    shop: StoreLocationType;
    location: string;
    landmark: string;
  };
  lowStockThreshold: number;
  leadTimeDays: number;
  isDefault: boolean;
  logo?: { url: string; publicId: string };
  createdAt: string;
  updatedAt: string;
};

export type CreateStoreResponse = ApiSuccessResponse<Store>;

export type ProductSellingUnit =
  | "piece"
  | "bundle"
  | "carton"
  | "pack"
  | "yard"
  | "bag";

export type ProductImage = {
  url: string;
  publicId: string;
  position: number;
  srcSet?: string;
  thumbnailUrl?: string;
};

export type ProductPrices = {
  retailPriceKobo: number;
  semiWholesalePriceKobo: number;
  bulkImporterPriceKobo: number;
};

export type ProductPriceBreak = {
  minimumQuantity: number;
  unitPriceKobo: number;
};

export type ProductStockCondition = "new" | "damaged";

export type ProductLocationStock = {
  storeId: string;
  quantity: number;
  condition?: ProductStockCondition;
  binLocation?: string;
};

export type Product = {
  _id: string;
  tenantId: string;
  // Legacy primary-location and summary fields are retained for existing consumers.
  storeId: string;
  name: string;
  category: string;
  sellingUnit: ProductSellingUnit;
  prices: ProductPrices;
  priceBreaks: ProductPriceBreak[];
  stockByLocation: ProductLocationStock[];
  reorderPoints?: Array<{ storeId: string; value: number }>;
  costPriceKobo?: number;
  unitPriceKobo: number;
  currency: "NGN";
  quantityInStock: number;
  damagedQuantity: number;
  archivedAt?: string;
  images: ProductImage[];
  createdAt: string;
  updatedAt: string;
};

export type CreateProductRequest = {
  name: string;
  category: string;
  sellingUnit: ProductSellingUnit;
  prices?: {
    retailPriceKobo: number;
    semiWholesalePriceKobo?: number;
    bulkImporterPriceKobo?: number;
  };
  priceBreaks?: ProductPriceBreak[];
  costPriceKobo?: number;
  stockByLocation?: ProductLocationStock[];
  reorderPoints?: Array<{ storeId: string; value: number }>;
  images?: ProductImage[];
  variantAxes?: ProductVariantAxis[];
  variants?: Array<{
    key: string;
    options: Record<string, string>;
    sku?: string;
    prices: {
      retailPriceKobo: number;
      semiWholesalePriceKobo?: number;
      bulkImporterPriceKobo?: number;
    };
    priceBreaks: ProductPriceBreak[];
    stockByLocation: ProductLocationStock[];
    images: ProductImage[];
    costPriceKobo?: number;
  }>;
};

export type UpdateProductRequest = Partial<CreateProductRequest>;

export type CreateProductResponse = ApiSuccessResponse<Product>;
export type UpdateProductResponse = ApiSuccessResponse<Product>;
export type ProductUploadResponse = ApiSuccessResponse<ProductImage[]>;

export type ProductStockStatus = "out" | "low" | "healthy";
export type ProductStockFilter = "all" | ProductStockStatus;
export type ProductSortField = "createdAt" | "name" | "price" | "stock";

export type ProductVariantAxis = {
  name: string;
  values: string[];
};

export type ProductVariant = {
  key: string;
  options: Record<string, string>;
  sku?: string;
  prices: ProductPrices;
  priceBreaks: ProductPriceBreak[];
  stockByLocation: ProductLocationStockWithStatus[];
  stockStatus: ProductStockStatus;
  images: ProductImage[];
  costPriceKobo?: number;
};

export type ProductLocationStockWithStatus = ProductLocationStock & {
  damagedQuantity: number;
  reorderPoint?: number;
  status: ProductStockStatus;
};

// The list endpoint omits tenantId/updatedAt and adds computed stock health.
export type ProductListItem = Omit<
  Product,
  "tenantId" | "updatedAt" | "stockByLocation"
> & {
  stockByLocation: ProductLocationStockWithStatus[];
  stockStatus: ProductStockStatus;
  variantAxes: ProductVariantAxis[];
  variants: ProductVariant[];
  hasVariants: boolean;
};

export type StockTransferStatus =
  | "requested"
  | "in_transit"
  | "received"
  | "cancelled";

export type StockTransferEventType =
  | "requested"
  | "dispatched"
  | "received"
  | "cancelled";

export type StockTransferCarrier = "own_staff" | "dispatch_rider";

export type StockTransfer = {
  _id: string;
  reference: string;
  productId: string;
  variantKey?: string;
  fromStoreId: string;
  toStoreId: string;
  quantity: number;
  condition: ProductStockCondition;
  status: StockTransferStatus;
  expectedArrivalAt?: string;
  sentAt?: string;
  receivedAt?: string;
  receivedQuantity?: number;
  damagedQuantity?: number;
  shortfallQuantity?: number;
  createdAt: string;
};

export type StockTransferEvent = {
  type: StockTransferEventType;
  at: string;
  byName: string;
  note?: string;
};

export type StockTransferDetail = {
  _id: string;
  reference: string;
  productId: string;
  productName: string;
  variantKey?: string;
  sellingUnit: string;
  fromStore: { _id: string; location: string; shop: string };
  toStore: { _id: string; location: string; shop: string };
  fromBinLocation?: string;
  quantity: number;
  condition: ProductStockCondition;
  status: StockTransferStatus;
  createdAt: string;
  sentAt?: string;
  expectedArrivalAt?: string;
  carrier?: StockTransferCarrier;
  courierName?: string;
  courierPhone?: string;
  trackingNumber?: string;
  receivedAt?: string;
  receivedByName?: string;
  receivedQuantity?: number;
  damagedQuantity?: number;
  shortfallQuantity?: number;
  receiveNote?: string;
  cancelledAt?: string;
  cancelReason?: string;
  events: StockTransferEvent[];
};

export type CreateStockTransferRequest = {
  productId: string;
  variantKey?: string;
  fromStoreId: string;
  toStoreId: string;
  quantity: number;
  condition: ProductStockCondition;
};

export type DispatchStockTransferRequest = {
  expectedArrivalAt?: string;
  carrier?: StockTransferCarrier;
  courierName?: string;
  courierPhone?: string;
  trackingNumber?: string;
  note?: string;
};

export type ReceiveStockTransferRequest = {
  receivedQuantity: number;
  damagedQuantity: number;
  note?: string;
};

export type CancelStockTransferRequest = {
  reason?: string;
};

export type StockTransferResponse = ApiSuccessResponse<StockTransfer>;
export type StockTransferDetailResponse =
  ApiSuccessResponse<StockTransferDetail>;
export type StockTransferListResponse = ApiSuccessResponse<StockTransfer[]>;

export type TransferSuggestion = {
  productId: string;
  productName: string;
  sellingUnit: string;
  from: {
    storeId: string;
    location: string;
    quantity: number;
    surplus: number;
  };
  to: {
    storeId: string;
    location: string;
    quantity: number;
    daysOfStockLeft: number;
    leadTimeDays: number;
    perDay: number;
  };
  suggestedQuantity: number;
};

export type TransferSuggestionListResponse =
  ApiSuccessResponse<TransferSuggestion[]>;

export type ProductListPagination = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
};

export type ProductListSummary = {
  totalProducts: number;
  outOfStock: number;
  lowStock: number;
  healthyStock: number;
  totalUnits: number;
};

export type ProductListResponse = ApiSuccessResponse<{
  items: ProductListItem[];
  pagination: ProductListPagination;
  summary: ProductListSummary;
}>;

export type ProductDetail = Omit<ProductListItem, "createdAt"> & {
  createdAt: string;
  updatedAt: string;
};

export type ProductDetailResponse = ApiSuccessResponse<ProductDetail>;
export type ArchiveProductResponse = ApiSuccessResponse<{ archived: boolean }>;

export type BillingPlanId = "monthly" | "six-months" | "annual";

export type SubscriptionCheckoutResponse = ApiSuccessResponse<{
  authorizationUrl: string;
  reference: string;
  planId: BillingPlanId;
}>;

export type SubscriptionPlansResponse = ApiSuccessResponse<
  Array<{
    id: BillingPlanId;
    name: string;
    amount: number;
    currency: "NGN";
    billingPeriod: string;
    savings?: string;
  }>
>;

export type SubscriptionCheckoutStatusResponse = ApiSuccessResponse<{
  status: "pending" | "succeeded" | "failed";
  planId: BillingPlanId;
  subscriptionStatus?: SubscriptionStatus;
  currentPeriodEnd?: string;
}>;

export type SubscriptionPaymentHistoryItem = {
  _id: string;
  planId: BillingPlanId;
  reference: string;
  amount: number;
  currency: "NGN";
  status: "pending" | "succeeded" | "failed";
  paidAt: string | null;
  periodEnd: string | null;
};

export type SubscriptionPaymentsResponse =
  ApiSuccessResponse<SubscriptionPaymentHistoryItem[]>;

export type CancelSubscriptionResponse = ApiSuccessResponse<{
  accessUntil: string | null;
}>;

export type ResumeSubscriptionResponse = ApiSuccessResponse<{
  accessUntil: string | null;
}>;

export type SubscriptionCardLinkResponse = ApiSuccessResponse<{
  url: string;
}>;

export type SubscriptionStatus =
  | "none"
  | "pending"
  | "trialing"
  | "active"
  | "past_due"
  | "non_renewing"
  | "expired";

export type CurrentSubscription = {
  status: SubscriptionStatus;
  planId?: BillingPlanId;
  trialStartedAt?: string;
  trialEndsAt?: string;
  currentPeriodEnd?: string;
  willRenew: boolean;
  cancelledAt?: string;
  canUpdateCard?: boolean;
};

export type CurrentSubscriptionResponse =
  ApiSuccessResponse<CurrentSubscription>;

export type StartTrialResponse = ApiSuccessResponse<{
  status: "trialing";
  planId: BillingPlanId;
  trialStartedAt: string;
  trialEndsAt: string;
}>;

export type StoreSummary = {
  _id: string;
  businessName: string;
  category: StoreCategory[];
  address: string;
  store: Store["store"];
  lowStockThreshold: number;
  leadTimeDays: number;
  isDefault: boolean;
  archivedAt: string | null;
  logo: { url: string; publicId: string } | null;
  createdAt: string;
};

export type StoreListResponse = ApiSuccessResponse<StoreSummary[]>;

export type LocationPerformanceProduct = {
  productId: string;
  name: string;
  sellingUnit: string;
  unitsSold: number;
  revenueKobo: number;
  quantity: number;
  perDay: number;
  daysOfStockLeft: number | null;
  basis: SalesVelocityBasis;
};

export type LocationPerformance = {
  store: { _id: string; name: string };
  windowDays: number;
  totals: { unitsSold: number; revenueKobo: number; invoiceCount: number };
  previous: { unitsSold: number; revenueKobo: number; invoiceCount: number };
  daily: Array<{ date: string; unitsSold: number; revenueKobo: number }>;
  atRiskCount: number;
  products: LocationPerformanceProduct[];
};

export type LocationPerformanceResponse =
  ApiSuccessResponse<LocationPerformance>;

export type SetDefaultStoreResponse = ApiSuccessResponse<Store>;
export type ArchiveStoreResponse = ApiSuccessResponse<Store>;

export type StockAdjustmentReason =
  | "damaged"
  | "lost"
  | "expired"
  | "correction"
  | "stocktake"
  | "restock"
  | "supplier_return";

export type AdjustStockRequest = {
  productId: string;
  variantKey?: string;
  newQuantity: number;
  reason: StockAdjustmentReason;
  note?: string;
};

export type AdjustStockResponse = ApiSuccessResponse<{
  previousQuantity: number;
  newQuantity: number;
  delta: number;
}>;

export type StocktakeRequest = {
  items: Array<{
    productId: string;
    variantKey?: string;
    countedQuantity: number;
  }>;
};

export type StocktakeResponse = ApiSuccessResponse<{
  checked: number;
  changed: number;
}>;

export type LocationActivityType =
  | "adjustment"
  | "stocktake"
  | "archive"
  | "restore"
  | "default"
  | "threshold"
  | "location_update"
  | "transfer_out"
  | "transfer_in"
  | "receipt"
  | "supplier_return";

export type LocationActivity = {
  _id: string;
  type: LocationActivityType;
  message: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
};

export type LocationActivityResponse = ApiSuccessResponse<LocationActivity[]>;

export type CustomerPriceProfile =
  | "retail"
  | "semiWholesale"
  | "bulkImporter";

export type CustomerSummary = {
  _id: string;
  name: string;
  phone: string;
  email: string | null;
  notes?: string | null;
  priceProfile: CustomerPriceProfile;
  creditLimitKobo: number | null;
  creditBalanceKobo: number;
  balanceKobo: number;
  openInvoices: number;
  createdAt?: string;
  updatedAt?: string;
};

export type CustomerListResponse = ApiSuccessResponse<{
  items: CustomerSummary[];
  summary: {
    totalCustomers: number;
    totalOwedKobo: number;
    openInvoices: number;
    totalCreditKobo: number;
    profileCounts: {
      retail: number;
      semiWholesale: number;
      bulkImporter: number;
    };
  };
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
}>;

export type CustomerResponse = ApiSuccessResponse<CustomerSummary>;

export type InvoiceCustomerRef = {
  _id: string;
  number: string;
  status: InvoiceStatus;
  totalKobo: number;
  carriedOutKobo: number;
  amountPaidKobo: number;
  balanceKobo: number;
  dueDate: string | null;
  sentAt: string | null;
  createdAt: string;
};

export type CustomerDetailResponse = ApiSuccessResponse<{
  customer: CustomerSummary;
  invoices: InvoiceCustomerRef[];
  statementUrl: string;
}>;

export type CustomerStatementLinkResponse = ApiSuccessResponse<{
  statementUrl: string;
}>;

export type SupplierSummary = {
  _id: string;
  name: string;
  phone: string;
  email?: string;
  address?: string;
  notes?: string;
  isActive: boolean;
  openOrderCount: number;
  lastOrderAt?: string;
  createdAt: string;
};

export type SupplierOrderHint = {
  _id: string;
  reference: string;
  status: PurchaseOrderStatus;
  subtotalKobo: number;
  createdAt: string;
  expectedAt?: string;
};

export type SupplierListResponse = ApiSuccessResponse<{
  suppliers: SupplierSummary[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
}>;

export type SupplierResponse = ApiSuccessResponse<{ supplier: SupplierSummary }>;

export type SupplierDetailResponse = ApiSuccessResponse<{
  supplier: SupplierSummary;
  recentOrders: SupplierOrderHint[];
}>;

export type PurchaseOrderStatus =
  | "draft"
  | "ordered"
  | "partially_received"
  | "received"
  | "cancelled";

export type PurchaseOrderListItem = {
  _id: string;
  reference: string;
  supplier: { _id: string; name: string };
  store: { _id: string; location: string };
  status: PurchaseOrderStatus;
  itemCount: number;
  orderedQuantity: number;
  receivedQuantity: number;
  subtotalKobo: number;
  expectedAt?: string;
  createdAt: string;
};

export type PurchaseOrderDetailItem = {
  productId: string;
  variantKey: string | null;
  name: string;
  sku: string | null;
  quantity: number;
  receivedQuantity: number;
  returnedQuantity: number;
  returnableQuantity: number;
  cancelledQuantity: number;
  remainingQuantity: number;
  unitCostKobo: number;
  lineTotalKobo: number;
  /** Current shelf/bin at the delivery location, when one is set. */
  binLocation: string | null;
};

export type PurchaseOrderDetail = {
  _id: string;
  reference: string;
  status: PurchaseOrderStatus;
  supplier: { _id: string; name: string; phone: string; email?: string };
  store: { _id: string; location: string; shop: string };
  items: PurchaseOrderDetailItem[];
  subtotalKobo: number;
  note?: string;
  expectedAt?: string;
  orderedAt?: string;
  receivedAt?: string;
  cancelledAt?: string;
  cancelReason?: string;
  createdAt: string;
  progress: { ordered: number; received: number; percent: number };
};

export type PurchaseOrderListResponse = ApiSuccessResponse<{
  orders: PurchaseOrderListItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
}>;

export type PurchaseOrderDetailResponse = ApiSuccessResponse<{
  purchaseOrder: PurchaseOrderDetail;
}>;

export type CreatePurchaseOrderRequest = {
  supplierId: string;
  storeId: string;
  items: Array<{
    productId: string;
    variantKey?: string;
    quantity: number;
    unitCostKobo?: number;
  }>;
  note?: string;
  expectedAt?: string;
  status?: "draft" | "ordered";
};

export type UpdatePurchaseOrderRequest = Partial<CreatePurchaseOrderRequest>;

export type ReceivePurchaseOrderRequest = {
  items: Array<{ index: number; quantity: number }>;
  note?: string;
};

export type ReturnPurchaseOrderRequest = {
  items: Array<{ index: number; quantity: number }>;
  reason?: string;
};

export type CancelPurchaseOrderRequest = {
  reason?: string;
  items?: Array<{ index: number; quantity: number }>;
};

export type RestockReason =
  | "out_of_stock"
  | "below_threshold"
  | "run_out_before_lead_time";

export type RestockSuggestion = {
  productId: string;
  productName: string;
  sellingUnit: string;
  storeId: string;
  location: string;
  quantity: number;
  threshold: number;
  leadTimeDays: number;
  daysOfStockLeft: number | null;
  perDay: number;
  basis: "velocity" | "no_sales" | "too_few_sales";
  reason: RestockReason;
  incomingQuantity: number;
  suggestedQuantity: number;
  unitCostKobo: number;
  lastSupplier?: { supplierId: string; name: string };
};

export type RestockSuggestionListResponse = ApiSuccessResponse<
  RestockSuggestion[]
>;

export type InvoiceStatus =
  | "draft"
  | "sent"
  | "partial"
  | "paid"
  | "carried"
  | "void";

export type InvoiceLine = {
  productId: string;
  variantKey: string | null;
  name: string;
  sku: string | null;
  quantity: number;
  catalogueUnitPriceKobo: number;
  unitPriceKobo: number;
  lineTotalKobo: number;
  /** Owner/manager only: cost at issue time and this line's profit. */
  costUnitPriceKobo?: number;
  profitKobo?: number;
};

export type InvoiceEvent = {
  type:
    | "sent"
    | "payment"
    | "paid"
    | "void"
    | "link_rotated"
    | "dispute"
    | "refund"
    | "reminder"
    | "carried"
    | "carried_back";
  message: string;
  amountKobo: number | null;
  createdAt: string;
};

export type InvoiceSummary = {
  _id: string;
  number: string;
  customerId: string | null;
  customer: { name: string; phone: string; email?: string };
  storeId: string;
  items: InvoiceLine[];
  subtotalKobo: number;
  carriedBalanceKobo: number;
  /** Remaining balance moved out of this bill onto a newer bill. */
  carriedOutKobo: number;
  discountKobo: number;
  totalKobo: number;
  amountPaidKobo: number;
  balanceKobo: number;
  /** Owner/manager only: sum of line profits (lines with a known cost). */
  profitKobo?: number;
  status: InvoiceStatus;
  dueDate: string | null;
  note: string | null;
  sentAt: string | null;
  paidAt: string | null;
  events: InvoiceEvent[];
  createdAt: string;
};

export type InvoiceListResponse = ApiSuccessResponse<{
  items: InvoiceSummary[];
  summary: {
    invoiceCount: number;
    totalBilledKobo: number;
    totalCollectedKobo: number;
    openInvoices: number;
  };
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
}>;

export type InvoicePayment = {
  _id: string;
  provider: "paystack" | "cash" | "manual";
  reference: string;
  amountKobo: number;
  status: "pending" | "succeeded" | "failed" | "reversed";
  channel: string | null;
  paidAt: string | null;
  createdAt: string;
};

export type PickListItem = {
  key: string;
  productId: string;
  variantKey: string | null;
  name: string;
  sku: string | null;
  quantity: number;
  binLocation: string | null;
};

export type InvoicePickList = {
  storeId: string;
  location: string;
  shop: string;
  items: PickListItem[];
};

export type InvoiceDetailResponse = ApiSuccessResponse<{
  invoice: InvoiceSummary;
  payments: InvoicePayment[];
  pickList: InvoicePickList;
  token: string;
  payUrl: string;
}>;

export type CreateInvoiceRequest = {
  customerId: string;
  storeId: string;
  items: Array<{
    productId: string;
    variantKey?: string;
    quantity: number;
    unitPriceKobo?: number;
  }>;
  discountKobo?: number;
  carryPreviousBalance?: boolean;
  dueDate?: string;
  note?: string;
  overrideCreditLimit?: boolean;
  overrideReason?: string;
  /** Client-generated key so an offline replay never creates the invoice twice. */
  idempotencyKey?: string;
};

export type CreateInvoiceResponse = ApiSuccessResponse<{
  invoice: InvoiceSummary;
  token: string;
  payUrl: string;
}>;

export type InvoicePaymentResponse = ApiSuccessResponse<{
  allocatedKobo: number;
  surplusKobo: number;
}>;

export type PaymentProvider = "paystack" | "cash" | "manual";
export type PaymentStatus = "pending" | "succeeded" | "failed" | "reversed";

export type PaymentInvoiceRef = {
  _id: string;
  number: string;
  status: InvoiceStatus;
  totalKobo: number;
  amountPaidKobo: number;
  balanceKobo: number;
  customerName: string;
  customerPhone: string;
};

export type PaymentDisputeInfo = {
  disputeId: string;
  status: string;
  outcome: "pending" | "won" | "lost";
  reason: string | null;
  amountKobo: number;
  resolvedAt: string | null;
};

export type PaymentRefundInfo = {
  amountKobo: number;
  method: "bank-transfer" | "cash" | "paystack";
  note: string | null;
  createdAt: string;
};

export type PaymentListItem = {
  _id: string;
  reference: string;
  provider: PaymentProvider;
  status: PaymentStatus;
  amountKobo: number;
  channel: string | null;
  note: string | null;
  paidAt: string | null;
  createdAt: string;
  recordedBy: string | null;
  dispute: PaymentDisputeInfo | null;
  refundedKobo: number;
  refundableKobo: number;
  refunds: PaymentRefundInfo[];
  invoice: PaymentInvoiceRef | null;
};

export type PaymentListResponse = ApiSuccessResponse<{
  items: PaymentListItem[];
  summary: {
    todayKobo: number;
    todayCount: number;
    monthKobo: number;
    totalKobo: number;
    succeededCount: number;
    pendingCount: number;
    failedCount: number;
  };
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
}>;

export type PaymentRange = "today" | "week" | "month";

export type ProfitGroup = {
  id: string;
  label: string;
  units: number;
  revenueKobo: number;
  costedRevenueKobo: number;
  costKobo: number;
  profitKobo: number;
  invoiceCount: number;
  marginPercent: number | null;
};

export type ProfitReport = {
  range: PaymentRange;
  from: string;
  to: string;
  totals: {
    units: number;
    revenueKobo: number;
    costedRevenueKobo: number;
    costKobo: number;
    profitKobo: number;
    marginPercent: number | null;
    invoiceCount: number;
  };
  byProduct: ProfitGroup[];
  byCustomer: ProfitGroup[];
  byStore: ProfitGroup[];
};

export type ProfitReportResponse = ApiSuccessResponse<ProfitReport>;

export type ReceivablesAgingBuckets = {
  currentKobo: number;
  days1to30Kobo: number;
  days31to60Kobo: number;
  days61PlusKobo: number;
};

export type ReceivablesAging = {
  totals: ReceivablesAgingBuckets & {
    totalKobo: number;
    customersOwing: number;
  };
  customers: Array<
    ReceivablesAgingBuckets & {
      customerId: string;
      name: string;
      phone: string;
      totalKobo: number;
      oldestDate: string;
    }
  >;
};

export type ReceivablesAgingResponse = ApiSuccessResponse<ReceivablesAging>;

export type PaymentRangeSummary = {
  range: PaymentRange;
  rangeKobo: number;
  rangeCount: number;
  previousKobo: number;
  currentKey: string;
  byProvider: Record<PaymentProvider, number>;
  series: Array<{ key: string; label: string; amountKobo: number }>;
};

export type PaymentRangeSummaryResponse = ApiSuccessResponse<PaymentRangeSummary>;

export type RecordRefundResponse = ApiSuccessResponse<{
  refundedKobo: number;
  refundableKobo: number;
  invoice: {
    _id: string;
    number: string;
    status: InvoiceStatus;
    balanceKobo: number;
  } | null;
}>;

export type PaymentDetail = PaymentListItem & {
  business: { name: string; location: string } | null;
  receipt: {
    pdfUrl: string;
    publicInvoiceUrl: string | null;
    shareText: string;
    whatsappUrl: string;
  };
};

export type PaymentDetailResponse = ApiSuccessResponse<PaymentDetail>;

export type ProductSalesDay = {
  date: string;
  quantity: number;
  revenueKobo: number;
};

export type SalesVelocityBasis = "velocity" | "no_sales" | "too_few_sales";

export type SalesVelocity = {
  windowDays: number;
  unitsSold: number;
  perDay: number;
  daysOfStockLeft: number | null;
  basis: SalesVelocityBasis;
};

export type ProductSales = {
  product: { _id: string; name: string };
  windowDays: number;
  daily: ProductSalesDay[];
  totals: {
    quantity: number;
    revenueKobo: number;
    lastSoldAt: string | null;
  };
  velocity: SalesVelocity & {
    totalQuantity: number;
    byStore: Array<SalesVelocity & { storeId: string; quantity: number }>;
  };
  recent: Array<{
    invoiceId: string;
    number: string;
    customerName: string;
    createdAt: string;
    quantity: number;
    lineTotalKobo: number;
  }>;
};

export type ProductSalesResponse = ApiSuccessResponse<ProductSales>;

export type UpdateStoreRequest = Partial<
  Pick<
    Store,
    | "businessName"
    | "category"
    | "address"
    | "store"
    | "lowStockThreshold"
    | "leadTimeDays"
  >
>;

export type UpdateStoreResponse = ApiSuccessResponse<Store>;
export type DeleteStoreResponse = ApiSuccessResponse<Record<string, never>>;

export type TenantSummary = {
  _id: string;
  name: string;
  owner: string;
  role: TenantRole;
  memberCount: number;
  payoutAccount: PayoutAccount | null;
  paymentsSuspended: boolean;
  paymentsSuspendedAt: string | null;
  paymentsSuspendedReason: string | null;
  lostChargebackCount: number;
  aiEnabled: boolean;
  verificationTier: 0 | 1;
  onlineCollectionsKobo: number;
  onlineCollectionsWarning: boolean;
  onlineCollectionsCapped: boolean;
};

export type VerificationIdType = "BVN" | "NIN";

export type VerificationStatus =
  | "pending"
  | "verified"
  | "rejected"
  | "manual_review";

export type VerificationFailureReason =
  | "no_record"
  | "details_mismatch"
  | "unknown_date_of_birth"
  | "id_restricted"
  | "duplicate_check";

export type VerificationSubmission = {
  id: string;
  idType: VerificationIdType;
  idLast4: string;
  status: VerificationStatus;
  failureReason?: VerificationFailureReason;
  reviewReason?: string;
  submittedAt: string;
  failedAt?: string;
  reviewedAt?: string;
};

export type TenantVerificationState = {
  verificationTier: 0 | 1;
  onlineCollectionsKobo: number;
  tier1ThresholdKobo: number;
  warningThresholdKobo: number;
  onlineCollectionsCapped: boolean;
  attemptsUsed: number;
  attemptsRemaining: number;
  submission: VerificationSubmission | null;
};

export type TenantVerificationResponse =
  ApiSuccessResponse<TenantVerificationState>;

export type VerificationSubmitRequest = {
  idType: VerificationIdType;
  idNumber: string;
  fullName: string;
  dateOfBirth: string;
};

export type PayoutAccount = {
  bankName: string;
  bankCode?: string;
  accountNumber: string;
  accountName: string;
};

export type TenantBanksResponse = ApiSuccessResponse<
  Array<{ name: string; code: string }>
>;

export type TenantSummaryResponse = ApiSuccessResponse<TenantSummary>;

export type AiOrderDraftCustomerCandidate = {
  id: string;
  name: string;
  phone: string;
  score: number;
};

export type AiOrderDraftProductCandidate = {
  id: string;
  name: string;
  category: string;
  sellingUnit: string;
  score: number;
};

export type AiOrderDraftLine = {
  rawName: string;
  quantity: number;
  unit?: string;
  match: AiOrderDraftProductCandidate | null;
  candidates: AiOrderDraftProductCandidate[];
};

export type AiOrderDraft = {
  customer: {
    match: AiOrderDraftCustomerCandidate | null;
    candidates: AiOrderDraftCustomerCandidate[];
    rawName?: string;
    rawPhone?: string;
  };
  items: AiOrderDraftLine[];
  unmatched: string[];
  carryHintKobo?: number;
  note?: string;
  /** What was heard, for a voice order. */
  transcript?: string;
};

export type AiOrderDraftResponse = ApiSuccessResponse<AiOrderDraft>;

export type AiOrderDraftRequest = {
  text: string;
  storeId: string;
};

export type SetAiOrderCaptureRequest = { enabled: boolean };
export type SetAiOrderCaptureResponse = ApiSuccessResponse<{
  aiEnabled: boolean;
}>;

export type PurchaseReceiptDraftLine = {
  index: number;
  productId: string;
  variantKey?: string;
  name: string;
  suggestedQuantity: number;
  remainingQuantity: number;
  confidence: number;
};

export type PurchaseReceiptDraft = {
  lines: PurchaseReceiptDraftLine[];
  unmatched: string[];
};

export type PurchaseReceiptDraftResponse =
  ApiSuccessResponse<PurchaseReceiptDraft>;

export type DataQualityRecord = { id: string; name: string; detail: string };

export type DataQualityGroup = {
  reason: "phone" | "name" | "similar-name";
  score: number;
  records: DataQualityRecord[];
};

export type DataQualityReport = {
  customers: DataQualityGroup[];
  products: DataQualityGroup[];
};

export type DataQualityResponse = ApiSuccessResponse<DataQualityReport>;

export type TenantMember = {
  _id: string;
  name: string;
  email: string;
  phone: string;
  tenantRole: TenantRole;
  storeIds: string[];
  storeNames: string[];
  emailVerified: boolean;
  lastLoginAt?: string;
  createdAt?: string;
  isSelf: boolean;
};

export type TenantMembersResponse = ApiSuccessResponse<TenantMember[]>;

export type TenantInvite = {
  _id: string;
  email: string;
  role: "manager" | "staff";
  storeIds: string[];
  storeNames: string[];
  invitedByName: string;
  expiresAt: string;
  createdAt?: string;
};

export type TenantInvitesResponse = ApiSuccessResponse<TenantInvite[]>;

export type CreateTenantInviteRequest = {
  email: string;
  role: "manager" | "staff";
  storeIds: string[];
};

export type UpdateTenantMemberRequest = {
  role?: "manager" | "staff";
  storeIds?: string[];
};

export type CreateTenantInviteResponse = ApiSuccessResponse<{
  _id: string;
  email: string;
  role: "manager" | "staff";
  storeIds: string[];
  storeNames: string[];
  expiresAt: string;
  resent: boolean;
}>;

export type TenantInviteDetailsResponse = ApiSuccessResponse<{
  email: string;
  role: "manager" | "staff";
  storeNames: string[];
  tenantName: string;
  inviterName: string;
  expiresAt: string;
  accountExists: boolean;
}>;

export type AcceptedInviteUser = {
  _id: string;
  role: IUser["role"];
  email: string;
  emailVerified: boolean;
  isOnboarded: boolean;
  tenantId: string;
  tenantRole: TenantRole;
  membershipStatus: "active";
};

export type AcceptTenantInviteResponse = ApiSuccessResponse<{
  requiresLogin: boolean;
  alreadyMember: boolean;
  user: AcceptedInviteUser | null;
}>;

export type AuditGroupId =
  | "auth"
  | "access"
  | "catalogue"
  | "money"
  | "settings"
  | "platform";

export type AuditLogItem = {
  id: string;
  action: string;
  actorRole: string;
  actor: { id: string; name: string } | null;
  targetType?: string;
  targetId?: string;
  summary: string;
  metadata?: Record<string, string | number | boolean | null>;
  ip?: string;
  userAgent?: string;
  createdAt: string;
};

export type AuditLogResponse = ApiSuccessResponse<{
  items: AuditLogItem[];
  total: number;
  page: number;
  limit: number;
}>;

/** Phase 1 admin portal contract (mirrors server admin services). */
export type AdminSubscriptionStatus = Exclude<SubscriptionStatus, "none">;

export type BusinessStanding = "active" | "suspended" | "payments_paused";

export type AdminAlertCode =
  | "webhook_errors"
  | "webhook_mismatches"
  | "webhook_silence"
  | "subscription_past_due"
  | "subscription_drift"
  | "stale_pending_payments"
  | "email_dead_failures"
  | "email_backlog"
  | "cron_stale"
  | "businesses_suspended";

export type AdminAlert = {
  code: AdminAlertCode;
  severity: "high" | "medium" | "low";
  title: string;
  message: string;
  count: number;
};

export type AdminAuditItem = AuditLogItem & {
  tenant: { id: string; name: string } | null;
};

export type WebhookOutcome =
  | "applied"
  | "duplicate"
  | "ignored"
  | "mismatch"
  | "error";

export type AdminWebhookEventItem = {
  id: string;
  provider: "paystack";
  eventType: string;
  reference: string | null;
  tenant: { id: string; name: string } | null;
  outcome: WebhookOutcome;
  createdAt: string;
};

export type AdminOverviewBody = {
  generatedAt: string;
  businesses: {
    total: number;
    active: number;
    suspended: number;
    paymentsPaused: number;
  };
  subscriptions: {
    total: number;
    byStatus: Record<AdminSubscriptionStatus, number>;
    pastDue: number;
    drift: number;
  };
  webhooks: {
    windowHours: 24;
    total: number;
    byOutcome: Record<WebhookOutcome, number>;
    lastReceivedAt: string | null;
  };
  email: {
    queued: number;
    sending: number;
    retryingFailed: number;
    deadFailed: number;
    oldestQueuedAt: string | null;
  };
  crons: {
    staleJobs: number;
    errorJobs: number;
  };
  stalePendingPayments: number;
  alerts: AdminAlert[];
  recentAdminActivity: AdminAuditItem[];
};

export type AdminOverviewResponse = ApiSuccessResponse<AdminOverviewBody>;

export type AdminBusinessListItem = {
  id: string;
  name: string;
  createdAt: string;
  status: BusinessStanding;
  suspendedAt: string | null;
  suspendedReason: string | null;
  paymentsSuspendedAt: string | null;
  paymentsSuspendedReason: string | null;
  owner: {
    id: string;
    name: string;
    email: string;
    phone: string;
  } | null;
  subscription: {
    status: AdminSubscriptionStatus | null;
    planId: BillingPlanId | null;
    currentPeriodEnd: string | null;
    trialEndsAt: string | null;
    willRenew: boolean | null;
  };
  counts: { stores: number; members: number };
};

export type AdminBusinessesBody = {
  items: AdminBusinessListItem[];
  total: number;
  page: number;
  limit: number;
};

export type AdminBusinessesResponse = ApiSuccessResponse<AdminBusinessesBody>;

export type AdminBusinessDetailBody = {
  business: {
    id: string;
    name: string;
    createdAt: string;
    updatedAt: string;
    isActive: boolean;
    status: BusinessStanding;
    suspendedAt: string | null;
    suspendedReason: string | null;
    suspendedBy: { id: string; name: string } | null;
    paymentsSuspendedAt: string | null;
    paymentsSuspendedReason: string | null;
    lostChargebackCount: number;
    aiEnabled: boolean;
  };
  owner: {
    id: string;
    name: string;
    email: string;
    phone: string;
    emailVerified: boolean;
    isSuspended: boolean;
    twoFactorEnabled: boolean;
    lastLoginAt: string | null;
    createdAt: string;
  } | null;
  team: Array<{
    id: string;
    userId: string;
    name: string;
    email: string;
    role: string;
    status: string;
    joinedAt: string;
  }>;
  subscription: {
    status: AdminSubscriptionStatus;
    planId: BillingPlanId;
    provider: string;
    currentPeriodEnd: string | null;
    trialStartedAt: string | null;
    trialEndsAt: string | null;
    willRenew: boolean;
    cancelledAt: string | null;
    providerSubscriptionCodePresent: boolean;
    providerCustomerCodePresent: boolean;
  } | null;
  counts: {
    stores: { total: number; active: number };
    products: number;
    customers: number;
    invoices: number;
    pendingPayments: number;
  };
  recentPayments: Array<{
    id: string;
    reference: string;
    planId: BillingPlanId;
    amount: number;
    currency: "NGN";
    status: "pending" | "succeeded" | "failed";
    paidAt: string | null;
    periodEnd: string | null;
    createdAt: string;
  }>;
  recentActivity: AdminAuditItem[];
  verification: {
    tier: 0 | 1;
    onlineCollectionsKobo: number;
    tier1ThresholdKobo: number;
    warningThresholdKobo: number;
    capped: boolean;
    latestSubmission: AdminVerificationSubmission | null;
  };
};

export type AdminBusinessDetailResponse =
  ApiSuccessResponse<AdminBusinessDetailBody>;

/** Tier 1 identity verification review (both platform staff roles). */
export type AdminVerificationStatus =
  | "pending"
  | "verified"
  | "rejected"
  | "manual_review";

export type AdminVerificationStatusFilter =
  | AdminVerificationStatus
  | "all";

export type AdminVerificationFilters = {
  status: AdminVerificationStatusFilter;
  page: number;
  limit: number;
};

export type AdminVerificationSubmission = {
  id: string;
  idType: VerificationIdType;
  idLast4: string;
  status: VerificationStatus;
  failureReason: VerificationFailureReason | null;
  provider: string;
  providerReference: string | null;
  submittedAt: string;
  failedAt: string | null;
  reviewedAt: string | null;
  reviewerRole: "admin" | "super_admin" | null;
  reviewReason: string | null;
};

export type AdminVerificationItem = AdminVerificationSubmission & {
  tenantId: string;
  businessName: string;
  ownerName: string;
  ownerEmail: string;
  createdAt: string;
  updatedAt: string;
};

export type AdminVerificationsBody = {
  items: AdminVerificationItem[];
  total: number;
  page: number;
  limit: number;
};

export type AdminVerificationsResponse =
  ApiSuccessResponse<AdminVerificationsBody>;

export type AdminVerificationReviewAction = "approve" | "reject";

export type AdminVerificationReviewRequest = {
  reason?: string;
  confirmation: string;
};

export type AdminVerificationReviewBody = {
  changed: boolean;
};

export type AdminVerificationReviewResponse =
  ApiSuccessResponse<AdminVerificationReviewBody>;

/** Phase 2 admin business controls (mirrors server mutation contract). */
export type AdminBusinessControlAction =
  | "suspend"
  | "restore"
  | "pause"
  | "resume";

export type AdminBusinessControlRequest = {
  reason?: string;
  confirmation: string;
};

export type AdminBusinessControlBody = {
  changed: boolean;
};

export type AdminBusinessControlResponse =
  ApiSuccessResponse<AdminBusinessControlBody>;

/** Platform staff directory and super-admin-only staff management. */
export type AdminStaffRole = "admin" | "super_admin";

export type AdminStaffStatus = "active" | "suspended";

export type AdminStaffListItem = {
  id: string;
  name: string;
  email: string;
  role: AdminStaffRole;
  isSuspended: boolean;
  twoFactorEnabled: boolean;
  emailVerified: boolean;
  lastLoginAt: string | null;
  createdAt: string;
};

export type AdminStaffListBody = {
  items: AdminStaffListItem[];
  total: number;
  page: number;
  limit: number;
};

export type AdminStaffListResponse = ApiSuccessResponse<AdminStaffListBody>;

export type AdminCreateStaffRequest = {
  name: string;
  email: string;
  role: AdminStaffRole;
};

export type AdminCreateStaffBody = {
  staff: AdminStaffListItem;
  /** Returned once in the create response; never persisted by the client. */
  oneTimePassword: string;
};

export type AdminCreateStaffResponse =
  ApiSuccessResponse<AdminCreateStaffBody>;

export type AdminStaffMutationAction =
  | "promote"
  | "demote"
  | "suspend"
  | "restore"
  | "revoke-sessions"
  | "reset-2fa";

export type AdminStaffMutationRequest = {
  reason?: string;
  confirmation: string;
};

export type AdminStaffMutationBody = {
  changed: boolean;
};

export type AdminStaffMutationResponse =
  ApiSuccessResponse<AdminStaffMutationBody>;

/** Phase 3 admin support actions (mirrors server mutation contract). */
export type AdminSupportAction =
  | "retry-webhook"
  | "retry-email"
  | "reconcile-subscription"
  | "apply-subscription-payment";

export type AdminSupportRequest = {
  reason: string;
  confirmation: string;
};

export type AdminSupportBody = {
  changed: boolean;
};

export type AdminSupportResponse = ApiSuccessResponse<AdminSupportBody>;

export type AdminAuditBody = {
  items: AdminAuditItem[];
  total: number;
  page: number;
  limit: number;
};

export type AdminAuditResponse = ApiSuccessResponse<AdminAuditBody>;

export type AdminCronJob = "email" | "subscriptions" | "uploads" | "low-stock" | "notifications";

export type AdminCronHealthItem = {
  job: AdminCronJob;
  label: string;
  lastRunAt: string | null;
  status: "ok" | "error" | null;
  durationMs: number | null;
  summary: Record<string, number> | null;
  error: string | null;
  stale: boolean;
  staleAfterMinutes: number;
};

export type AdminEmailFailureItem = {
  id: string;
  status: "failed";
  retryCount: number;
  maxRetries: number;
  lastError: string | null;
  failedAt: string | null;
  queuedAt: string;
  createdAt: string;
};

export type AdminOperationsBody = {
  generatedAt: string;
  integrations: {
    paystack: boolean;
    paystackPlans: boolean;
    brevo: boolean;
    qstash: boolean;
    upstashRedis: boolean;
    upstashVector: boolean;
    cloudinary: boolean;
    googleOAuth: boolean;
    posthog: boolean;
    sentry: boolean;
  };
  crons: AdminCronHealthItem[];
  email: {
    counts: {
      queued: number;
      sending: number;
      retryingFailed: number;
      deadFailed: number;
    };
    oldestQueuedAt: string | null;
    recentFailures: AdminEmailFailureItem[];
  };
  webhooks: {
    windowHours: 24;
    total: number;
    byOutcome: Record<WebhookOutcome, number>;
    lastReceivedAt: string | null;
    recentEvents: AdminWebhookEventItem[];
  };
};

export type AdminOperationsResponse = ApiSuccessResponse<AdminOperationsBody>;

export type AdminWebhookEventsBody = {
  items: AdminWebhookEventItem[];
  total: number;
  page: number;
  limit: number;
};

export type AdminWebhookEventsResponse =
  ApiSuccessResponse<AdminWebhookEventsBody>;
