import { Link, Outlet, useLocation } from "react-router";

const AuthBg = "/authreg.png";
const LoginBg = "/loginBg.png";
const whiteLogo = "/whitelogo.png";
const greenLogo = "/logo-green.svg";

export default function AuthLayout() {
  const location = useLocation();
  const isLogin = location.pathname === "/auth/login";

  return (
    <div className="min-h-svh bg-background lg:grid lg:h-svh lg:min-h-0 lg:grid-cols-2 lg:overflow-hidden">
      {/*
        Form panel. It comes first in the DOM so the form is the first thing
        read on small screens, where the brand panel is not rendered at all.
      */}
      <section className="flex min-h-svh flex-col lg:h-full lg:min-h-0 lg:overflow-y-auto">
        {/* Compact brand header on small screens; the brand panel replaces it at lg. */}
        <header className="flex items-center px-5 pt-5 sm:px-8 lg:hidden">
          <Link
            to="/"
            className="inline-flex min-h-11 items-center rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-mainGreen"
          >
            <img
              src={greenLogo}
              alt="Ownashop"
              className="h-8 w-auto dark:brightness-0 dark:invert"
            />
          </Link>
        </header>

        {/*
          my-auto (instead of justify-center) still lets long forms scroll from
          the top. The inner measure matches the auth pages so the column stays
          centered even though those pages set lg:ml-0.
        */}
        <div className="w-full px-5 sm:px-8 lg:my-auto lg:px-10 xl:px-12">
          <div className="mx-auto w-full max-w-100">
            <Outlet />
          </div>
        </div>
      </section>

      {/*
        Brand panel: image, scrim, logo, and the route's headline. Rendered
        after the form in the DOM for heading order, moved left with order-first.
      */}
      <aside className="relative isolate hidden overflow-hidden bg-brand-forest lg:order-first lg:flex lg:h-full lg:flex-col lg:justify-between lg:p-10 xl:p-14">
        <img
          src={isLogin ? LoginBg : AuthBg}
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-brand-forest/25"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-linear-to-b from-ink-950/55 via-transparent to-transparent"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-linear-to-t from-brand-forest via-brand-forest/80 to-transparent"
        />

        <Link
          to="/"
          className="relative inline-flex min-h-11 w-fit items-center rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
        >
          <img src={whiteLogo} alt="Ownashop" className="h-9 w-auto" />
        </Link>

        <div className="relative max-w-xl">
          <div aria-hidden="true" className="mb-5 h-px w-12 bg-white/40" />
          <h2 className="text-display font-semibold text-white xl:text-display-lg">
            {isLogin
              ? "Your shop, your stock, your money. In one place"
              : "Get paid instantly. No more fake alerts"}
          </h2>
          {!isLogin && (
            <p className="mt-4 max-w-md text-body-lg text-white/80">
              Track stock across shops and warehouses, send invoices on
              WhatsApp, and let Ownashop confirm every transfer for you.
            </p>
          )}
        </div>
      </aside>
    </div>
  );
}
