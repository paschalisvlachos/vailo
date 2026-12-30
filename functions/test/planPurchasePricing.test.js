import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { planAnnualTotal, planPricePerProperty } = require("../planPurchase.js");

describe("plan purchase pricing", () => {
  it("charges €35 × properties with VAT already included", () => {
    expect(planPricePerProperty()).toBe(35);
    expect(planAnnualTotal(1)).toBe(35);
    expect(planAnnualTotal(4)).toBe(140);
    expect(planAnnualTotal(4)).not.toBe(Math.round(140 * 1.24));
  });
});
