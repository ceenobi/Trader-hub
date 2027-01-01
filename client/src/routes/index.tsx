import { createBrowserRouter, type RouteObject } from "react-router";
import Root from "./root/layout";
import Home from "@/routes/home";
import AuthLayout from "@/routes/auth/layout";
import ErrorBoundary from "@/components/provider/error-boundary";
import DashboardErrorBoundary from "@/components/provider/dashboard-error-boundary";
import Suspense from "@/components/ui/suspense";
import VerifyLayout from "@/routes/account/layout";
import OnboardingLayout from "@/routes/onboarding/layout";
import {
  adminGuestMiddleware,
  guestMiddleware,
  requireAdmin,
  requireAdminSetup,
  requireAuth,
} from "@/middlewares/auth";
import { isLegalEntityRegistered } from "@/lib/legal";
import AdminRoot from "@/routes/admin/root";
import AdminErrorBoundary from "@/routes/admin/error-boundary";
import AdminLayout from "@/routes/admin/layout";
import { redirect } from "react-router";
import {
  loadCustomer,
  loadInvoice,
  loadLocation,
  loadPayment,
  loadProduct,
  loadProductForm,
  loadPurchaseOrder,
  loadTransfer,
} from "./loaders";

const routes: RouteObject[] = [
  {
    path: "/",
    Component: Root,
    ErrorBoundary: ErrorBoundary,
    hydrateFallbackElement: <Suspense />,
    handle: {
      seo: {
        title: "Ownashop - stock, invoices and payments for Nigerian traders",
        description:
          "One invoice, one account number. Ownashop confirms payments with the bank instead of screenshots, tracks stock across locations, and keeps every customer's credit in one ledger.",
      },
    },
    children: [
      {
        index: true,
        Component: Home,
      },
      {
        path: "auth",
        Component: AuthLayout,
        middleware: [guestMiddleware],
        children: [
          {
            path: "login",
            handle: {
              seo: {
                title: "Log in",
                description:
                  "Sign in to manage your products, stock, and sales.",
              },
            },
            lazy: async () => {
              const { default: Component } = await import("./auth/login");
              return { Component: Component };
            },
          },
          {
            path: "register",
            handle: {
              seo: {
                title: "Create an account",
                description:
                  "Create your account and start managing your business with Ownashop.",
              },
            },
            lazy: async () => {
              const { default: Component } = await import("./auth/register");
              return { Component: Component };
            },
          },
        ],
      },
      {
        Component: VerifyLayout,
        middleware: [guestMiddleware],
        children: [
          {
            path: "verify-account",
            handle: {
              seo: {
                title: "Verify your email",
                description:
                  "Enter the code we sent to your email to activate your account.",
              },
            },
            lazy: async () => {
              const { default: Component } = await import("./account/verify");
              return { Component: Component };
            },
          },
          {
            path: "forgot-password",
            handle: {
              seo: {
                title: "Forgot password",
                description: "Request a password reset link for your account.",
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./account/forgot-password");
              return { Component: Component };
            },
          },
          {
            path: "reset-password",
            handle: {
              seo: {
                title: "Reset password",
                description: "Choose a new password for your account.",
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./account/reset-password");
              return { Component: Component };
            },
          },
        ],
      },
      {
        path: "onboarding",
        Component: OnboardingLayout,
        middleware: [requireAuth],
        handle: {
          seo: {
            title: "Set up your business",
            description:
              "Complete onboarding to set up your business on Ownashop.",
          },
        },
        children: [
          {
            path: "success",
            handle: {
              seo: {
                title: "Setup complete",
                description: "Your business is ready to use on Ownashop.",
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./onboarding/success");
              return { Component: Component };
            },
          },
        ],
      },
      {
        path: "dashboard",
        middleware: [requireAuth],
        handle: {
          seo: {
            title: "Dashboard",
            description:
              "See your sales, stock, and business activity at a glance.",
          },
        },
        lazy: {
          Component: () =>
            import("@/routes/dashboard/layout").then((m) => m.default),
        },
        children: [
          {
            // A pathless boundary: page errors render inside the dashboard
            // shell instead of replacing the whole app.
            ErrorBoundary: DashboardErrorBoundary,
            children: [
          {
            index: true,
            handle: {
              seo: {
                title: "Dashboard",
                description:
                  "Today's sales, stock alerts, and recent activity for your business.",
              },
            },
            lazy: async () => {
              const { default: Component } = await import("./dashboard");
              return { Component: Component };
            },
          },
          {
            path: "products",
            handle: {
              seo: {
                title: "Products",
                description:
                  "Manage your product catalogue, prices, and stock across locations.",
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./dashboard/products");
              return { Component: Component };
            },
            children: [
              {
                path: "add",
                handle: {
                  seo: {
                    title: "Add product",
                    description:
                      "Create a product, set prices, and assign opening stock to your locations.",
                  },
                },
                loader: loadProductForm,
                lazy: async () => {
                  const { default: Component } =
                    await import("./dashboard/products/add");
                  return { Component: Component };
                },
              },
              {
                path: ":id/:productName",
                handle: {
                  seo: {
                    title: "Product details",
                    description:
                      "View a product's prices, variants, and stock by location.",
                  },
                },
                loader: loadProduct,
                lazy: async () => {
                  const { default: Component } =
                    await import("./dashboard/products/view");
                  return { Component: Component };
                },
              },
              {
                path: ":id/edit",
                handle: {
                  seo: {
                    title: "Edit product",
                    description:
                      "Update a product's details, prices, and stock.",
                  },
                },
                loader: loadProductForm,
                lazy: async () => {
                  const { default: Component } =
                    await import("./dashboard/products/edit");
                  return { Component: Component };
                },
              },
            ],
          },
          {
            path: "customers",
            handle: {
              seo: {
                title: "Customers",
                description:
                  "Manage your customer information and purchase history.",
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./dashboard/customers");
              return { Component: Component };
            },
          },
          {
            path: "customers/add",
            handle: {
              seo: {
                title: "Add customer",
                description:
                  "Add a customer with a name, phone number, and pricing profile.",
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./dashboard/customers/add");
              return { Component: Component };
            },
          },
          {
            path: "customers/:customerId",
            loader: loadCustomer,
            handle: {
              seo: {
                title: "Customer",
                description: "View a customer's balance, credit, and invoices.",
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./dashboard/customers/detail");
              return { Component: Component };
            },
          },
          {
            path: "invoices",
            handle: {
              seo: {
                title: "Invoices",
                description:
                  "Create bills for customers and track what has been paid.",
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./dashboard/invoices");
              return { Component: Component };
            },
          },
          {
            path: "invoices/new",
            handle: {
              seo: {
                title: "New invoice",
                description:
                  "Create an invoice with negotiated prices and share it with the customer.",
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./dashboard/invoices/new");
              return { Component: Component };
            },
          },
          {
            path: "invoices/:invoiceId",
            loader: loadInvoice,
            handle: {
              seo: {
                title: "Invoice",
                description:
                  "View an invoice, share its payment link, and record payments.",
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./dashboard/invoices/detail");
              return { Component: Component };
            },
          },
          {
            path: "suppliers",
            handle: {
              seo: {
                title: "Suppliers",
                description:
                  "Manage the wholesalers and distributors you buy stock from.",
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./dashboard/suppliers");
              return { Component: Component };
            },
          },
          {
            path: "purchase-orders",
            handle: {
              seo: {
                title: "Purchase orders",
                description:
                  "Order stock from suppliers and receive it into a location.",
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./dashboard/purchase-orders");
              return { Component: Component };
            },
          },
          {
            path: "purchase-orders/new",
            handle: {
              seo: {
                title: "New purchase order",
                description:
                  "Create a supplier purchase order and choose where the stock will be delivered.",
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./dashboard/purchase-orders/new");
              return { Component: Component };
            },
          },
          {
            path: "purchase-orders/:purchaseOrderId",
            loader: loadPurchaseOrder,
            handle: {
              seo: {
                title: "Purchase order",
                description:
                  "View a purchase order, mark it ordered, and receive stock as it arrives.",
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./dashboard/purchase-orders/detail");
              return { Component: Component };
            },
          },
          {
            path: "payments",
            handle: {
              seo: {
                title: "Payments",
                description:
                  "See every payment received, today's totals, and the payment history.",
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./dashboard/payments");
              return { Component: Component };
            },
          },
          {
            path: "payments/:paymentId",
            loader: loadPayment,
            handle: {
              seo: {
                title: "Payment",
                description:
                  "View a payment, share its receipt, or download the PDF.",
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./dashboard/payments/detail");
              return { Component: Component };
            },
          },
          {
            path: "transfers",
            handle: {
              seo: {
                title: "Stock transfers",
                description:
                  "Move stock between your shops and warehouses and track each transfer.",
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./dashboard/transfers");
              return { Component: Component };
            },
          },
          {
            path: "transfers/move-stock",
            handle: {
              seo: {
                title: "Move stock",
                description:
                  "Request a stock transfer between your shops and warehouses.",
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./dashboard/transfers/move-stock");
              return { Component: Component };
            },
          },
          {
            path: "transfers/:transferId",
            loader: loadTransfer,
            handle: {
              seo: {
                title: "Transfer details",
                description: "Track a stock transfer between your locations.",
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./dashboard/transfers/view-transfer");
              return { Component: Component };
            },
          },
          {
            path: "locations",
            handle: {
              seo: {
                title: "Locations",
                description:
                  "Manage your shops and warehouses and the stock held at each location.",
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./dashboard/locations");
              return { Component: Component };
            },
          },
          {
            path: "locations/:locationId",
            loader: loadLocation,
            handle: {
              seo: {
                title: "Location",
                description:
                  "View stock, products, and transfers for a location.",
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./dashboard/locations/view-location");
              return { Component: Component };
            },
          },
          {
            path: "settings",
            handle: {
              seo: {
                title: "Settings",
                description:
                  "Manage your business profile, billing, payment methods, and account security.",
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./dashboard/settings/layout");
              return { Component: Component };
            },
            children: [
              {
                index: true,
                handle: {
                  seo: {
                    title: "Business profile",
                    description:
                      "Your business details as they appear on invoices and receipts.",
                  },
                },
                lazy: async () => {
                  const { default: Component } =
                    await import("./dashboard/settings");
                  return { Component: Component };
                },
              },
              {
                path: "billing",
                handle: {
                  seo: {
                    title: "Billing plans",
                    description:
                      "Manage your billing, pay and subscribe your account.",
                  },
                },
                lazy: async () => {
                  const { default: Component } =
                    await import("./dashboard/settings/billing");
                  return { Component: Component };
                },
              },
              {
                path: "payment-methods",
                handle: {
                  seo: {
                    title: "Payment methods",
                    description:
                      "How customers pay you and where the money settles.",
                  },
                },
                lazy: async () => {
                  const { default: Component } =
                    await import("./dashboard/settings/payment-methods");
                  return { Component: Component };
                },
              },
              {
                path: "verification",
                handle: {
                  seo: {
                    title: "Identity verification",
                    description:
                      "Verify your business with your BVN or NIN to keep online checkout open.",
                  },
                },
                lazy: async () => {
                  const { default: Component } =
                    await import("./dashboard/settings/verification");
                  return { Component: Component };
                },
              },
              {
                path: "account",
                handle: {
                  seo: {
                    title: "Account and security",
                    description:
                      "Your account details, password reset, and team access.",
                  },
                },
                lazy: async () => {
                  const { default: Component } =
                    await import("./dashboard/settings/account");
                  return { Component: Component };
                },
              },
              {
                path: "audit",
                handle: {
                  seo: {
                    title: "Activity log",
                    description:
                      "Who did what in your business: team changes, price edits, invoices, payments, and sign-ins.",
                  },
                },
                lazy: async () => {
                  const { default: Component } =
                    await import("./dashboard/settings/audit");
                  return { Component: Component };
                },
              },
            ],
          },
          {
            path: "reports",
            handle: {
              seo: {
                title: "Profit report",
                description:
                  "Profit per sale, by product and customer, for the selected period.",
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./dashboard/reports");
              return { Component };
            },
          },
          {
            path: "help",
            handle: {
              seo: {
                title: "Help and support",
                description:
                  "Answers about invoices, payments, stock, transfers, billing, and your account.",
              },
            },
            lazy: async () => {
              const { default: Component } = await import("./dashboard/help");
              return { Component };
            },
          },
          {
            path: "*",
            handle: {
              seo: {
                title: "Page not found",
                description: "This page does not exist in your dashboard.",
                noindex: true,
              },
            },
            lazy: async () => {
              const { default: Component } = await import("./not-found");
              return { Component };
            },
          },
            ],
          },
        ],
      },
      {
        path: "team",
        middleware: [requireAuth],
        handle: {
          seo: {
            title: "Team",
            description:
              "Invite staff, update roles, and manage who can access your business.",
          },
        },
        lazy: async () => {
          const { default: Component } = await import("@/routes/team");
          return { Component };
        },
      },
      {
        path: "invite/accept",
        handle: {
          seo: {
            title: "Accept invitation",
            description: "Join your team on Ownashop.",
          },
        },
        lazy: async () => {
          const { default: Component } = await import("@/routes/invite/accept");
          return { Component };
        },
      },
      {
        path: "access-removed",
        middleware: [requireAuth],
        handle: {
          seo: {
            title: "Access removed",
            description: "Your access to this business has been removed.",
          },
        },
        lazy: async () => {
          const { default: Component } =
            await import("@/routes/access-removed");
          return { Component };
        },
      },
      {
        path: "subscription-inactive",
        middleware: [requireAuth],
        handle: {
          seo: {
            title: "Plan ended",
            description:
              "Your Ownashop plan has ended. Renew to keep making changes.",
          },
        },
        lazy: async () => {
          const { default: Component } =
            await import("@/routes/subscription-inactive");
          return { Component };
        },
      },
      {
        path: "status",
        handle: {
          seo: {
            title: "Service status",
            description:
              "Live status of the Ownashop API and database, checked from your browser.",
          },
        },
        lazy: async () => {
          const { default: Component } = await import("@/routes/status");
          return { Component };
        },
      },
      {
        path: "beta-agreement",
        handle: {
          seo: {
            title: "Beta Agreement",
            description:
              "The approved Ownashop beta agreement, version, and effective date when one is published.",
          },
        },
        lazy: async () => {
          const { default: Component } =
            await import("./beta-agreement");
          return { Component: Component };
        },
      },
      {
        path: "privacy",
        handle: {
          seo: {
            title: "Privacy policy",
            description:
              "What Ownashop collects, how long it is kept, and how to export or delete your data.",
          },
        },
        lazy: async () => {
          const { default: Component } = await import("@/routes/privacy");
          return { Component };
        },
      },
      {
        path: "terms",
        handle: {
          seo: {
            title: "Terms of Use",
            description:
              "The agreement between you and Ownashop: what the service is, how payments and chargebacks work, billing, and fair use.",
            // Draft until the company registration completes. Remove `noindex`
            // and link /terms from the register form and footer at that point.
            noindex: !isLegalEntityRegistered(),
          },
        },
        lazy: async () => {
          const { default: Component } = await import("@/routes/terms");
          return { Component };
        },
      },
      {
        path: "about",
        handle: {
          seo: {
            title: "About Ownashop",
            description:
              "Why Ownashop exists: software for Nigerian wholesale traders, built around weak networks, negotiated prices, credit and bank-confirmed payments.",
          },
        },
        lazy: async () => {
          const { default: Component } = await import("@/routes/about");
          return { Component };
        },
      },
      {
        path: "contact",
        handle: {
          seo: {
            title: "Contact Ownashop",
            description:
              "Reach Ownashop: support, privacy and data requests, phone, and office address in Lagos.",
          },
        },
        lazy: async () => {
          const { default: Component } = await import("@/routes/contact");
          return { Component };
        },
      },
      {
        path: "cookies",
        handle: {
          seo: {
            title: "Cookie policy",
            description:
              "What Ownashop stores in your browser, why, and how to change your consent choices.",
          },
        },
        lazy: async () => {
          const { default: Component } = await import("@/routes/cookies");
          return { Component };
        },
      },
      {
        path: "*",
        handle: {
          seo: {
            title: "Page not found",
            description: "This page does not exist on Ownashop.",
            noindex: true,
          },
        },
        lazy: async () => {
          const { default: Component } = await import("./not-found");
          return { Component };
        },
      },
    ],
  },
  {
    path: "admin",
    Component: AdminRoot,
    ErrorBoundary: AdminErrorBoundary,
    hydrateFallbackElement: <Suspense />,
    handle: {
      seo: {
        title: "Ownashop admin",
        description:
          "Separate staff-only console for Ownashop platform operations.",
        noindex: true,
      },
    },
    children: [
      {
        path: "login",
        middleware: [adminGuestMiddleware],
        handle: {
          seo: {
            title: "Admin sign in",
            description: "Sign in to the Ownashop staff admin console.",
            noindex: true,
          },
        },
        lazy: async () => {
          const { default: Component } = await import("./admin/login");
          return { Component };
        },
      },
      {
        path: "forgot-password",
        middleware: [adminGuestMiddleware],
        handle: {
          seo: {
            title: "Admin password recovery",
            description:
              "Request a password reset link for an eligible Ownashop staff account.",
            noindex: true,
          },
        },
        lazy: async () => {
          const { default: Component } =
            await import("./admin/forgot-password");
          return { Component };
        },
      },
      {
        // Deliberately unguarded: a signed-in staff member who requested the
        // reset from the portal may open the emailed link in the same browser.
        path: "reset-password",
        handle: {
          seo: {
            title: "Reset admin password",
            description:
              "Choose a new password for your Ownashop staff account.",
            noindex: true,
          },
        },
        lazy: async () => {
          const { default: Component } = await import("./admin/reset-password");
          return { Component };
        },
      },
      {
        path: "setup-2fa",
        middleware: [requireAdminSetup],
        handle: {
          seo: {
            title: "Set up admin two-factor authentication",
            description:
              "Enroll an authenticator app before entering the Ownashop admin console.",
            noindex: true,
          },
        },
        lazy: async () => {
          const { default: Component } = await import("./admin/setup-2fa");
          return { Component };
        },
      },
      {
        Component: AdminLayout,
        middleware: [requireAdmin],
        handle: {
          seo: {
            title: "Ownashop admin",
            description:
              "Ownashop staff operations console for businesses, subscriptions, payments and audit.",
            noindex: true,
          },
        },
        children: [
          {
            index: true,
            loader: () => redirect("/admin/overview"),
            handle: {
              seo: {
                title: "Admin overview",
                description: "Open the Ownashop admin overview.",
                noindex: true,
              },
            },
          },
          {
            path: "overview",
            handle: {
              seo: {
                title: "Overview",
                description:
                  "Business counts, subscriptions, webhook health, email queue health, alerts and recent admin activity.",
                noindex: true,
              },
            },
            lazy: async () => {
              const { default: Component } = await import("./admin/overview");
              return { Component };
            },
          },
          {
            path: "businesses",
            handle: {
              seo: {
                title: "Businesses",
                description:
                  "Search and filter Ownashop businesses by standing and subscription.",
                noindex: true,
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./admin/businesses");
              return { Component };
            },
          },
          {
            path: "businesses/:tenantId",
            handle: {
              seo: {
                title: "Business detail",
                description:
                  "Business profile, owner, team, subscription, usage counts and recent activity.",
                noindex: true,
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./admin/business-detail");
              return { Component };
            },
          },
          {
            path: "verifications",
            handle: {
              seo: {
                title: "Verifications",
                description:
                  "Tier 1 identity verification submissions and manual review queue.",
                noindex: true,
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./admin/verifications");
              return { Component: Component };
            },
          },
          {
            path: "staff",
            handle: {
              seo: {
                title: "Staff",
                description:
                  "Platform staff accounts, roles, access, sessions, and two-factor authentication.",
                noindex: true,
              },
            },
            lazy: async () => {
              const { default: Component } = await import("./admin/staff");
              return { Component };
            },
          },
          {
            path: "audit",
            handle: {
              seo: {
                title: "Audit",
                description:
                  "Platform-wide or per-business audit trail of trader and staff activity.",
                noindex: true,
              },
            },
            lazy: async () => {
              const { default: Component } = await import("./admin/audit");
              return { Component };
            },
          },
          {
            path: "operations",
            handle: {
              seo: {
                title: "Operations",
                description:
                  "Integration configuration status, cron heartbeats, email queue health and webhook deliveries.",
                noindex: true,
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./admin/operations");
              return { Component };
            },
          },
          {
            path: "webhook-events",
            handle: {
              seo: {
                title: "Webhook events",
                description:
                  "Filterable log of captured Paystack webhook deliveries.",
                noindex: true,
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./admin/webhook-events");
              return { Component };
            },
          },
          {
            path: "*",
            handle: {
              seo: {
                title: "Admin page not found",
                description: "This admin page does not exist.",
                noindex: true,
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./admin/not-found");
              return { Component };
            },
          },
        ],
      },
    ],
  },
];

const router = createBrowserRouter(routes);

export default router;
