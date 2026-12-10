import type { IUser } from "@/types";
import { useState } from "react";
import { Sheet, SheetClose, SheetContent, SheetTrigger } from "./sheet";
import { Menu, X } from "lucide-react";
import { NavLink } from "react-router";
import { Avatar, AvatarFallback, AvatarImage } from "./avatar";
import { ROLE_LABELS } from "@/lib/constants";

export default function Drawer({ session }: { session?: IUser }) {
  const [isOpen, setIsOpen] = useState<boolean>(false);
  return (
    <Sheet open={isOpen} onOpenChange={setIsOpen}>
      <SheetTrigger
        render={
          <button
            type="button"
            aria-label="Open navigation menu"
            className="relative cursor-pointer flex flex-col items-center justify-center"
          >
            <Menu />
            <span>Menu</span>
          </button>
        }
      />
      <SheetContent
        side="bottom"
        className="w-full sm:max-w-md border-white/10 border-l-0 p-0"
        showCloseButton={false}
        aria-describedby="drawer"
      >
        <div className="relative flex flex-col h-full p-4">
          <div className="flex justify-between items-center h-12">
            <NavLink to="/" className="flex gap-2 items-center">
              <Avatar size="lg" className="bg-mainGreen border">
                <AvatarImage src={""} />
                <AvatarFallback className="bg-mainGreen text-white">
                  {session?.name
                    ?.split(" ")
                    .map((n) => n[0])
                    .join("")
                    .toUpperCase() || "U"}
                </AvatarFallback>
              </Avatar>
              <div>
                <h1 className={`font-semibold text-lg text-mainBlack`}>
                  {session?.name || "User"}
                </h1>
                {session && (
                  <span className="py-1 text-xs font-semibold text-softGray sm:inline">
                    {ROLE_LABELS[session.tenantRole]} -{" "}
                    {session?.tenantName ?? "Your business"}
                  </span>
                )}
              </div>
            </NavLink>
            <SheetClose
              render={
                <button
                  type="button"
                  aria-label="Close navigation menu"
                  className="w-10 h-10 cursor-pointer"
                >
                  <X />
                </button>
              }
            />
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
