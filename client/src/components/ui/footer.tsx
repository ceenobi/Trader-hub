import { footerLinks } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { NavLink } from "react-router";
import Drawer from "./drawer";
import type { IUser } from "@/types";

export default function Footer({
  session,
  onLogout,
}: {
  session?: IUser;
  onLogout?: () => void;
}) {
  return (
    <div className="fixed bottom-0 left-0 z-50 w-full border-t border-border-soft bg-card/95 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-stretch justify-between gap-1 px-3">
        {footerLinks.map((link) => (
          <NavLink
            key={link.name}
            to={link.href}
            className={({ isActive }) =>
              cn(
                "relative flex min-h-12 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-1 text-micro font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isActive
                  ? "text-mainBlack before:absolute before:-top-2 before:h-[3px] before:w-7 before:rounded-full before:bg-lime"
                  : "text-softGray hover:text-mainBlack",
              )
            }
            end={link.href === "/dashboard"}
            prefetch="intent"
          >
            {link.icon && <link.icon aria-hidden="true" className="size-5" />}
            {link.name}
          </NavLink>
        ))}
        <Drawer onLogout={onLogout} session={session} />
      </div>
    </div>
  );
}
