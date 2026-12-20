/**
 * Shared building blocks for the server-rendered public pages (invoice bill
 * and customer statement). Same look, dark mode, print styles and 2G-friendly
 * markup for both.
 */
export const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });

export const formatNaira = (kobo: number): string =>
  `₦${(kobo / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;

export const formatDate = (value: string | Date): string =>
  new Date(value).toLocaleDateString("en-NG", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export const publicPageLayout = (
  title: string,
  content: string,
  headExtra = "",
  footNote = "Powered by Ownashop · Trade with ease",
): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
${headExtra}
<title>${escapeHtml(title)} | Ownashop</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 24px 16px;
    background: #f7f9f7; color: #1f2a24;
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    line-height: 1.5;
  }
  .card {
    max-width: 520px; margin: 0 auto; background: #fff;
    border: 1px solid #dce4df; border-radius: 20px; overflow: hidden;
  }
  .head { padding: 20px 20px 0; }
  .logo {
    display: block; height: 40px; width: auto; max-width: 160px;
    object-fit: contain; margin-bottom: 10px; border-radius: 8px;
  }
  .brand { font-size: 18px; font-weight: 700; margin: 0; }
  .muted { color: #727e79; font-size: 13px; margin: 4px 0 0; }
  .chip {
    display: inline-block; margin-top: 12px; padding: 4px 12px;
    border-radius: 999px; font-size: 12px; font-weight: 600;
    background: #e8f4ec; color: #167344;
  }
  .chip.partial { background: #fff0e3; color: #b34b00; }
  .chip.carried { background: #eef2ef; color: #4a5751; }
  .chip.void { background: #fde9e8; color: #a52b23; }
  .chip.overdue { background: #fde9e8; color: #a52b23; }
  .view-link {
    display: inline-flex; align-items: center; min-height: 44px;
    margin-top: 4px; padding: 0 14px; border: 1px solid #124a31;
    border-radius: 999px; font-size: 13px; font-weight: 600;
    color: #124a31; text-decoration: none;
  }
  .body { padding: 16px 20px 20px; }
  .items { margin: 8px 0 0; padding: 0; list-style: none; }
  .item {
    display: flex; justify-content: space-between; gap: 12px;
    padding: 10px 0; border-bottom: 1px solid #eef2ef; font-size: 14px;
  }
  .item:last-child { border-bottom: 0; }
  .item .name { font-weight: 600; }
  .item .meta { color: #727e79; font-size: 12px; }
  .item .amount { white-space: nowrap; font-weight: 600; }
  .sum { margin-top: 12px; border-top: 1px dashed #dce4df; padding-top: 12px; }
  .row {
    display: flex; justify-content: space-between; gap: 12px;
    font-size: 14px; padding: 4px 0;
  }
  .row.total { font-size: 16px; font-weight: 700; padding-top: 8px; }
  .balance {
    margin-top: 14px; padding: 14px 16px; border-radius: 14px;
    background: #124a31; color: #fff;
  }
  .balance span { display: block; font-size: 12px; opacity: 0.75; }
  .balance strong { font-size: 24px; }
  .btn {
    display: block; width: 100%; margin-top: 16px; padding: 14px 18px;
    border: 0; border-radius: 999px; background: #2e8b57; color: #fff;
    font-size: 15px; font-weight: 600; text-align: center; text-decoration: none;
    cursor: pointer;
  }
  .btn.secondary {
    margin-top: 10px; background: #fff; color: #2e8b57;
    border: 1px solid #2e8b57;
  }
  .notice {
    margin-top: 14px; padding: 12px 14px; border-radius: 12px;
    background: #f8f1e8; color: #74431d; font-size: 13px;
  }
  .paid {
    margin-top: 16px; padding: 14px 16px; border-radius: 14px;
    background: #e7f6ec; color: #167344; font-size: 14px; font-weight: 600;
  }
  .foot {
    max-width: 520px; margin: 16px auto 0; text-align: center;
    color: #727e79; font-size: 12px;
  }
  .foot a { color: #2e8b57; }
  h2 { font-size: 15px; margin: 0 0 4px; }
  .receipt {
    margin-top: 14px; padding: 12px 14px; border: 1px dashed #dce4df;
    border-radius: 14px; font-size: 13px;
  }
  .receipt .row { display: flex; justify-content: space-between; gap: 12px; padding: 2px 0; }
  .receipt .ref { overflow-wrap: anywhere; text-align: right; }
  .transfer {
    margin-top: 14px; padding: 12px 14px; border: 1px solid #dce4df;
    border-radius: 14px; font-size: 13px;
  }
  .transfer .row { display: flex; justify-content: space-between; gap: 12px; padding: 2px 0; }
  .transfer .value { font-weight: 600; overflow-wrap: anywhere; text-align: right; }
  @media (prefers-color-scheme: dark) {
    :root { color-scheme: dark; }
    body { background: #101612; color: #e9eeea; }
    .card { background: #161e19; border-color: #2b3830; }
    .muted, .item .meta, .foot { color: #9dab9f; }
    .item { border-bottom-color: #232e27; }
    .sum { border-top-color: #2b3830; }
    .chip { background: #122b1d; color: #5cc98f; }
    .chip.partial { background: #2c1f12; color: #e89a52; }
    .chip.carried { background: #1f2924; color: #b6c4ba; }
    .chip.void { background: #2c1513; color: #e8837a; }
    .chip.overdue { background: #2c1513; color: #e8837a; }
    .view-link { color: #7cc79d; border-color: #3d5a49; }
    .btn.secondary { background: transparent; color: #7cc79d; border-color: #3d5a49; }
    .notice { background: #2a2118; color: #e3c7a8; }
    .paid { background: #122b1d; color: #5cc98f; }
    .receipt, .transfer { border-color: #2b3830; }
    .foot a { color: #7cc79d; }
  }
  @media print {
    :root { color-scheme: light; }
    body { background: #fff; color: #1f2a24; padding: 0; }
    .card { border: 0; background: #fff; }
    .chip { background: #e8f4ec; color: #167344; }
    .chip.partial { background: #fff0e3; color: #b34b00; }
    .chip.carried { background: #eef2ef; color: #4a5751; }
    .chip.void { background: #fde9e8; color: #a52b23; }
    .chip.overdue { background: #fde9e8; color: #a52b23; }
    .view-link { color: #124a31; border-color: #124a31; }
    .notice { background: #f8f1e8; color: #74431d; }
    .paid { background: #e7f6ec; color: #167344; }
    .btn, form, .foot { display: none !important; }
  }
</style>
</head>
<body>
  ${content}
  <p class="foot">${footNote}</p>
</body>
</html>`;

export const contactBlock = (phone: string | null): string => {
  if (!phone) return "";
  const whatsapp = phone.replace(/\D/g, "").replace(/^0/, "234");
  return `<a class="btn secondary" href="https://wa.me/${whatsapp}" rel="noreferrer" target="_blank">Message the trader on WhatsApp</a>`;
};
