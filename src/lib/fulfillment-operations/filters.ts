export const operationFilters: Record<string, Array<{ value: string; label: string }>> = {
  dashboard: [{ value: "all", label: "All" }],
  orders: [{ value: "all", label: "All orders" }, { value: "open", label: "Open" }, { value: "payment", label: "Awaiting payment" }, { value: "held", label: "On hold" }],
  inventory: [{ value: "all", label: "All batches" }, { value: "review", label: "Needs review" }, { value: "expiring", label: "Expiring soon" }, { value: "low-stock", label: "Low stock" }],
  shipments: [{ value: "all", label: "All" }, { value: "ready", label: "Ready to pack" }, { value: "today", label: "Shipped today (UTC)" }],
};

export function operationFilter(view: string, filter?: string) {
  return operationFilters[view]?.some((item) => item.value === filter) ? filter! : "all";
}

export function operationPage(value?: string) {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 && page <= 1000000 ? page : 1;
}
