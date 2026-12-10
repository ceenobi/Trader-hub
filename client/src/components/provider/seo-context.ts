import { createContext, useContext, useEffect } from "react";
import type { SeoMeta } from "./seo";

export const DEFAULT_SEO: SeoMeta = {
  description: "Trade with ease, connect with customers.",
};

type SeoContextValue = {
  setPageSeo: (seo: SeoMeta | null) => void;
};

export const SeoContext = createContext<SeoContextValue | null>(null);

/**
 * Override the page title/description with data from the page. Pass `null`
 * while the data is loading so the route's static `handle.seo` stays in place.
 * The override clears automatically when the page unmounts.
 */
export function usePageSeo(seo: SeoMeta | null | undefined) {
  const context = useContext(SeoContext);
  const setPageSeo = context?.setPageSeo;
  const { title, description, image, url } = seo ?? {};

  useEffect(() => {
    if (!setPageSeo) return;
    setPageSeo(title ? { title, description, image, url } : null);
    return () => setPageSeo(null);
  }, [setPageSeo, title, description, image, url]);
}
