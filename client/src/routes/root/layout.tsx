import { Outlet, ScrollRestoration } from "react-router";
import { SeoProvider } from "@/components/provider/seo";

export default function Root() {
  return (
    <SeoProvider>
      <ScrollRestoration />
      <Outlet />
    </SeoProvider>
  );
}
