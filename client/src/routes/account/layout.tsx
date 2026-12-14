import { ButtonLink } from "@/components/ui/button-link";
import { ChevronLeft } from "lucide-react";
import { Link, Outlet } from "react-router";

export default function AccountLayout() {
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <nav className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between px-4">
        <Link aria-label="Ownashop home" to="/">
          <img
            alt="Ownashop"
            className="h-8 w-auto dark:brightness-0 dark:invert"
            src="/logo-green.svg"
          />
        </Link>
        <ButtonLink
          className="h-11 rounded-full text-body"
          to="/auth/login"
          variant="ghost"
        >
          <ChevronLeft aria-hidden="true" />
          Back to login
        </ButtonLink>
      </nav>
      <main className="flex flex-1 items-center justify-center px-4 py-8">
        <div className="w-full max-w-md">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
