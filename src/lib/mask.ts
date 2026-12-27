export const maskPhone = (p?: string | null) => (p?.startsWith("demo:") ? "Demo contact" : p ? `******${p.slice(-4)}` : "");

/** Remove phone numbers, pincodes, emails, keys and known names from free text. */
export function redact(text: string, names: string[] = []) {
  let out = text
    .replace(/tms_[a-z0-9]+/gi, "[key]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]")
    .replace(/(?:\+?\d[\s-]?){10,}/g, "[phone] ")
    .replace(/\p{Nd}{4,}/gu, "[number]");
  for (const n of names.flatMap((x) => x.split(/\s+/)).filter((x) => x.length > 2))
    out = out.replace(new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), "[name]");
  return out;
}

const PRIVATE = /^(phone|address|line1|landmark|customer_name|customer|note|pincode|text|detail|api_key|authorization|token|secret|password)$/i;

/** Deep-redact an object before it goes to logs or the audit table. */
export function redactObject(value: unknown): unknown {
  if (typeof value === "string") return redact(value);
  if (Array.isArray(value)) return value.map(redactObject);
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, PRIVATE.test(k) ? "[redacted]" : redactObject(v)]));
  return value;
}
