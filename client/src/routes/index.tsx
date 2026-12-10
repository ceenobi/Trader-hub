import { createBrowserRouter, type RouteObject } from "react-router";
import Root from "./root/layout";
import Home from "@/routes/home";
import AuthLayout from "@/routes/auth/layout";
import ErrorBoundary from "@/components/provider/error-boundary";
import Suspense from "@/components/ui/suspense";
import VerifyLayout from "@/routes/account/layout";
import OnboardingLayout from "@/routes/onboarding/layout";
import { guestMiddleware, requireAuth } from "@/middlewares/auth";
import { getStoresQuery } from "@/features/stores/api";
import { queryClient } from "@/lib/utils";

// Product forms need the location list before they paint their stock section.
// Resolving it in the loader removes the skeleton-to-content height change;
// failures are ignored so the form can show its own error state.
const loadStores = async () => {
  try {
    await queryClient.ensureQueryData(getStoresQuery());
  } catch {
    // ProductForm renders the location error message.
  }
  return null;
};

const routes = [
  {
    path: "/",
    Component: Root,
    ErrorBoundary: ErrorBoundary,
    hydrateFallbackElement: <Suspense />,
    handle: {
      seo: {
        title: "Home",
        description: "Trade with ease, connect with customers.",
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
                  "Create your account and start managing your business with OjaHub.",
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
              "Complete onboarding to set up your business on OjaHub.",
          },
        },
        children: [
          {
            path: "success",
            handle: {
              seo: {
                title: "Setup complete",
                description: "Your business is ready to use on OjaHub.",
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
                loader: loadStores,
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
                loader: loadStores,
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
            handle: {
              seo: {
                title: "Customer",
                description:
                  "View a customer's balance, credit, and invoices.",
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
            path: "account",
            handle: {
              seo: {
                title: "Account",
                description:
                  "Manage your profile, download your data, or delete your account.",
              },
            },
            lazy: async () => {
              const { default: Component } =
                await import("./dashboard/account");
              return { Component: Component };
            },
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
            description: "Join your team on OjaHub.",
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
    ],
  },
];

const router = createBrowserRouter(routes as RouteObject[]);

export default router;
