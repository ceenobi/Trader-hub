import { footerLinks } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { NavLink } from "react-router";
import Drawer from "./drawer";
import type { IUser } from "@/types";

export default function Footer({ session }: { session?: IUser }) {
  return (
    <div className="fixed bottom-0 left-0 z-50 w-full border-t border-border bg-white px-4 py-4 text-center text-sm text-softGray sm:px-6">
      <div className="mx-auto max-w-7xl flex items-center justify-between gap-2 sm:flex-row">
        {footerLinks.map((link) => (
          <NavLink
            key={link.name}
            to={link.href}
            className={({ isActive }) =>
              cn(
                isActive
                  ? "text-mainGreen font-semibold"
                  : "text-sm text-softGray hover:text-mainGreen",
                "flex flex-col items-center gap-1 text-sm hover:text-mainGreen",
              )
            }
            end={link.href === "/dashboard"}
            prefetch="intent"
          >
            {link.icon && <link.icon />}
            {link.name}
          </NavLink>
        ))}
        <Drawer session={session} />
      </div>
    </div>
  );
}
