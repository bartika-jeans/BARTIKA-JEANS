import { describe, expect, it } from "vitest";
import { paymentMethodLabel, paymentMethodLabels } from "./payment-labels";

describe("payment method labels", () => {
  it("names every method the database can store", () => {
    // The invoice used to fall through to "فيزا" for anything that was not cash or InstaPay,
    // so a store-credit or points payment printed as a card payment. Pinned here.
    expect(paymentMethodLabel("cash")).toBe("كاش");
    expect(paymentMethodLabel("instapay")).toBe("InstaPay");
    expect(paymentMethodLabel("visa")).toBe("فيزا");
    expect(paymentMethodLabel("store_credit")).toBe("رصيد المتجر");
    expect(paymentMethodLabel("loyalty_points")).toBe("نقاط ولاء");
  });

  it("never invents a card label for an unknown method", () => {
    expect(paymentMethodLabel("something_new")).toBe("something_new");
  });

  it("covers the enum the database enforces", () => {
    const dbEnum = ["cash", "instapay", "visa", "store_credit", "loyalty_points"];
    for (const method of dbEnum) {
      expect(paymentMethodLabels[method], method).toBeTruthy();
    }
  });
});
