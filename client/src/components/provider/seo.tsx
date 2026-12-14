import { useMemo, useState, type ReactNode } from "react";
import { Helmet } from "react-helmet-async";
import { useMatches } from "react-router";
import { DEFAULT_SEO, SeoContext } from "./seo-context";

export interface SeoMeta {
  title?: string;
  description?: string;
  image?: string;
  url?: string;
  /** Keep a page out of search results (for example the 404 page). */
  noindex?: boolean;
}

export interface SeoHandle {
  seo?: SeoMeta;
}

type SeoProps = SeoMeta;

const SITE_NAME = "Ownashop";

export function Seo({ title, description, image, url, noindex }: SeoProps) {
  const fullTitle = title ? `${title} | ${SITE_NAME}` : SITE_NAME;

  return (
    <Helmet>
      <title>{fullTitle}</title>
      {noindex && <meta name="robots" content="noindex" />}
      {description && <meta name="description" content={description} />}
      <meta property="og:title" content={fullTitle} />
      {description && <meta property="og:description" content={description} />}
      {image && <meta property="og:image" content={image} />}
      {url && <meta property="og:url" content={url} />}
      <meta property="og:site_name" content={SITE_NAME} />
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={fullTitle} />
      {description && <meta name="twitter:description" content={description} />}
      {image && <meta name="twitter:image" content={image} />}
    </Helmet>
  );
}

/**
 * Renders exactly one <Seo> for the active route. The deepest route's
 * `handle.seo` is the default; a page can override it for dynamic data with
 * `usePageSeo`.
 */
export function SeoProvider({ children }: { children: ReactNode }) {
  const [pageSeo, setPageSeo] = useState<SeoMeta | null>(null);
  const matches = useMatches();
  const handleSeo = (matches.at(-1)?.handle as SeoHandle | undefined)?.seo;
  const context = useMemo(() => ({ setPageSeo }), []);

  return (
    <SeoContext.Provider value={context}>
      <Seo {...(pageSeo ?? handleSeo ?? DEFAULT_SEO)} />
      {children}
    </SeoContext.Provider>
  );
}
