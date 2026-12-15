"use client";

import { Button } from "@/components/ui/button";

export function PrintPackingSlipButton() {
  return (
    <Button
      className="print:hidden"
      onClick={() => window.print()}
      type="button"
      variant="secondary"
    >
      Print packing slip
    </Button>
  );
}
