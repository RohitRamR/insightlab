/**
 * Masks contact details that customers sometimes type into reviews, for anything leaving the app
 * (reports and exports). Stored originals are never modified.
 */
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE = /(?:\+?\d[\s-]?){10,14}\d/g; // 11-15 digits with optional spaces/dashes
const HANDLE = /(^|\s)@[A-Za-z0-9_.]{3,30}/g;

export function redact(text: string): string {
  return text
    .replace(EMAIL, "[email removed]")
    .replace(PHONE, (m) => (m.replace(/\D/g, "").length >= 10 ? "[phone removed]" : m))
    .replace(HANDLE, "$1[handle removed]");
}
