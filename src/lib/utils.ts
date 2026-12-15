import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function toDisplayLabel(value: string | null | undefined) {
  if (!value) return "Not set";

  const acronyms: Record<string, string> = {
    ai: "AI",
    api: "API",
    coa: "COA",
    crm: "CRM",
    id: "ID",
    pos: "POS",
    qr: "QR",
    rls: "RLS",
    seo: "SEO",
    sku: "SKU",
    sms: "SMS",
    url: "URL",
    uuid: "UUID",
  };

  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .split(" ")
    .map((word) => acronyms[word] ?? word.replace(/\b\w/g, (character) => character.toUpperCase()))
    .join(" ");
}
