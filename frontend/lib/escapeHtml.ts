/**
 * Make any value safe to put inside HTML built as a string (print windows, document.write).
 * Without it, a name such as `<img src=x onerror=...>` would run as code in the ERP (W-08).
 */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
