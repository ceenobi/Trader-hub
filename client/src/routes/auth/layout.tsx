import { Link, Outlet, useLocation } from "react-router";
import AuthBg from "../../../public/authreg.png";
import LoginBg from "../../../public/loginBg.png";
import whiteLogo from "../../../public/whitelogo.png";

export default function AuthLayout() {
  const location = useLocation();
  const isLogin = location.pathname === "/auth/login";

  return (
    <div className="relative grid-cols-1 lg:grid lg:grid-cols-2 min-h-screen md:gap-4 items-center">
      <div className="relative z-3 lg:z-0 flex flex-col gap-4 items-center justify-center h-50 lg:h-[95vh] max-w-full lg:max-w-[80%] mx-auto">
        <div className="absolute inset-0 bg-linear-to-b from-black/60 via-black/50 to-black/90 z-10 lg:rounded-4xl" />
        <div className="w-full h-screen lg:rounded-4xl overflow-hidden">
          <img
            src={isLogin ? LoginBg : AuthBg}
            alt={isLogin ? "LoginBackground" : "AuthBackground"}
            className="w-full h-full object-cover absolute inset-0 lg:rounded-4xl"
          />
          <div className="relative z-30 flex flex-col gap-4 text-start p-8">
            <Link to="/">
              <img src={whiteLogo} alt="Logo" className="w-32 h-auto" />
            </Link>
            <h1 className="hidden lg:block text-[44px] font-bold text-white leading-16.25">
              {isLogin
                ? "Your shop, your stock, your money. In one place"
                : "Get paid instantly. No more fake alerts"}
            </h1>
            <p className="hidden lg:block text-[#D3D6D4] text-[18px] leading-7.5">
              {!isLogin &&
                "Track stock across shops and warehouses, send invoices on WhatsApp, and let OjaHub confirm every transfer for you."}
            </p>
          </div>
        </div>
      </div>
      <section className="absolute left-0 right-0 z-4 bg-white top-[15%] md:top-[30%] lg:static rounded-t-4xl px-6">
        <Outlet />
      </section>
    </div>
  );
}
