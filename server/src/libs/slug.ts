/** URL-safe, unique-enough organization slug (`ada-fabrics-3f9a2c`). */
export const businessSlug = (name: string, id: string): string => {
  const base = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `${base || "business"}-${id.slice(-6)}`;
};
