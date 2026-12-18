import type { LoaderFunctionArgs } from "react-router";
import { getCustomerQuery } from "@/features/customers/api";
import { getInvoiceQuery } from "@/features/invoices/api";
import { getPaymentQuery } from "@/features/payments/api";
import { getPurchaseOrderQuery } from "@/features/purchase-orders/api";
import {
  getProductQuery,
  getProductsForStoreQuery,
} from "@/features/products/api";
import { getStoresQuery } from "@/features/stores/api";
import {
  getTransferQuery,
  getTransfersQuery,
} from "@/features/transfers/api";
import { queryClient } from "@/lib/utils";

/**
 * Detail pages are useless before their data arrives, and a static route
 * loader runs in parallel with the lazy route chunk (React Router awaits the
 * loader and the chunk together). Prefetching here turns `chunk + request`
 * into `max(chunk, request)`.
 *
 * Failures are swallowed on purpose: every page keeps its own error and empty
 * states, which are friendlier than the route error boundary.
 */
const prefetch = async (load: () => Promise<unknown>) => {
  try {
    await load();
  } catch {
    // The page renders its own error state.
  }
  return null;
};

const param = (params: LoaderFunctionArgs["params"], key: string) =>
  params[key] ?? "";

export const loadProduct = ({ params }: LoaderFunctionArgs) =>
  prefetch(() =>
    queryClient.ensureQueryData(getProductQuery(param(params, "id"))),
  );

/** Product add/edit: the stock section needs locations before first paint. */
export const loadProductForm = ({ params }: LoaderFunctionArgs) =>
  prefetch(async () => {
    const productId = param(params, "id");
    await Promise.all([
      queryClient.ensureQueryData(getStoresQuery()),
      ...(productId
        ? [queryClient.ensureQueryData(getProductQuery(productId))]
        : []),
    ]);
  });

export const loadInvoice = ({ params }: LoaderFunctionArgs) =>
  prefetch(() =>
    queryClient.ensureQueryData(getInvoiceQuery(param(params, "invoiceId"))),
  );

export const loadPayment = ({ params }: LoaderFunctionArgs) =>
  prefetch(() =>
    queryClient.ensureQueryData(getPaymentQuery(param(params, "paymentId"))),
  );

export const loadCustomer = ({ params }: LoaderFunctionArgs) =>
  prefetch(() =>
    queryClient.ensureQueryData(getCustomerQuery(param(params, "customerId"))),
  );

export const loadTransfer = ({ params }: LoaderFunctionArgs) =>
  prefetch(() =>
    queryClient.ensureQueryData(getTransferQuery(param(params, "transferId"))),
  );

export const loadPurchaseOrder = ({ params }: LoaderFunctionArgs) =>
  prefetch(() =>
    queryClient.ensureQueryData(
      getPurchaseOrderQuery(param(params, "purchaseOrderId")),
    ),
  );

/** The location page blocks on all three of these before it can render. */
export const loadLocation = ({ params }: LoaderFunctionArgs) =>
  prefetch(async () => {
    const storeId = param(params, "locationId");
    await Promise.all([
      queryClient.ensureQueryData(getStoresQuery()),
      queryClient.ensureQueryData(getProductsForStoreQuery(storeId)),
      queryClient.ensureQueryData(getTransfersQuery()),
    ]);
  });
