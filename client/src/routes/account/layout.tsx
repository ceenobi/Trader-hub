import { ButtonLink } from "@/components/ui/button-link";
import { ChevronLeft } from "lucide-react";
import { Link, Outlet } from "react-router";

export default function VerifyLayout() {
  return (
    <div className="container mx-auto p-4 flex flex-col">
      <nav className="flex justify-between items-center">
        <Link to="/">
          <img src="/logo-green.svg" alt="ojahub logo" className="dark:brightness-0 dark:invert" />
        </Link>
        <ButtonLink variant="secondary" to="/auth/login">
          <ChevronLeft />
          Back to Login
        </ButtonLink>
      </nav>
      <section className="flex justify-between items-center min-h-[80dvh] max-w-115 mx-auto">
        <Outlet />
      </section>
    </div>
  );
}
