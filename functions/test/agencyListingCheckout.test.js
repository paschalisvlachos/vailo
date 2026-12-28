const { checkoutSessionIsPaid } = require("../agencyListingCheckout");

describe("checkoutSessionIsPaid", () => {
  it("treats paid Checkout sessions as paid", () => {
    expect(checkoutSessionIsPaid({ payment_status: "paid" })).toBe(true);
    expect(checkoutSessionIsPaid({ payment_status: "no_payment_required" })).toBe(true);
  });

  it("does not fulfill unpaid or incomplete sessions", () => {
    expect(checkoutSessionIsPaid({ payment_status: "unpaid", status: "complete" })).toBe(false);
    expect(checkoutSessionIsPaid({ payment_status: "unpaid", status: "open" })).toBe(false);
    expect(checkoutSessionIsPaid({})).toBe(false);
    expect(checkoutSessionIsPaid(null)).toBe(false);
  });
});
