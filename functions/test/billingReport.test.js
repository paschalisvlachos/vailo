const {
  parseMonthKey,
  monthDateRange,
  listRecentMonthKeys,
  placesFreeCap,
  isTaxService,
  aggregateMonthRows,
  evaluateBillingAlerts,
  normalizeAlertSettings,
} = require("../billingReport");

describe("billing month helpers", () => {
  it("parses valid month keys and falls back otherwise", () => {
    expect(parseMonthKey("2026-11", "2026-12")).toBe("2026-11");
    expect(parseMonthKey("November", "2026-12")).toBe("2026-12");
  });

  it("builds inclusive Athens month date ranges", () => {
    expect(monthDateRange("2026-11")).toEqual({start: "2026-11-01", end: "2026-11-30"});
    expect(monthDateRange("2026-02")).toEqual({start: "2026-02-01", end: "2026-02-28"});
  });

  it("lists twelve months ending at the selected month", () => {
    const keys = listRecentMonthKeys(12, "2026-12");
    expect(keys).toHaveLength(12);
    expect(keys[0]).toBe("2026-01");
    expect(keys[11]).toBe("2026-12");
  });
});

describe("Places free caps", () => {
  it("maps Places SKUs to published monthly free caps", () => {
    expect(placesFreeCap("PlacesAPITextSearchEnterprise+Atmosphere")).toBe(1000);
    expect(placesFreeCap("PlacesAPIPlaceDetailsPro")).toBe(5000);
    expect(placesFreeCap("PlacesAPIPlaceDetailsEssentials(IDs Only)")).toBe(10000);
    expect(placesFreeCap("PlacesAPIPlaceDetailsPhotos")).toBe(1000);
    expect(placesFreeCap("Cloud Run functions CPU")).toBeNull();
  });
});

describe("aggregateMonthRows", () => {
  it("separates VAT and groups services with SKU detail", () => {
    const report = aggregateMonthRows([
      {
        service_name: "Places API (New)",
        sku_name: "PlacesAPITextSearchEnterprise+Atmosphere",
        currency: "EUR",
        gross: 188.46,
        credits: 0,
        net: 188.46,
        usage_amount: 4877,
        pricing_unit: "count",
      },
      {
        service_name: "Invoice",
        sku_name: "Tax",
        currency: "EUR",
        gross: 45.25,
        credits: 0,
        net: 45.25,
        usage_amount: 2,
        pricing_unit: "count",
      },
      {
        service_name: "App Engine",
        sku_name: "Cloud Firestore Read Ops",
        currency: "EUR",
        gross: 0.1,
        credits: 0,
        net: 0.1,
        usage_amount: 731918,
        pricing_unit: "count",
      },
    ], "2026-11");

    expect(isTaxService("Invoice")).toBe(true);
    expect(report.usageCost).toBe(188.56);
    expect(report.taxCost).toBe(45.25);
    expect(report.totalCost).toBe(233.81);
    expect(report.services.map((service) => service.name)).toEqual([
      "Places API (New)",
      "App Engine",
    ]);
    expect(report.placesCaps[0].used).toBe(4877);
    expect(report.placesCaps[0].cap).toBe(1000);
  });
});

describe("evaluateBillingAlerts", () => {
  const settings = normalizeAlertSettings({
    monthlyUsageEur: 10,
    serviceEur: 5,
    placesCostEur: 0.5,
    placesCapPercent: 80,
  });

  it("fires monthly, service, Places cost, and cap alerts", () => {
    const report = aggregateMonthRows([
      {
        service_name: "Places API (New)",
        sku_name: "PlacesAPITextSearchEnterprise+Atmosphere",
        currency: "EUR",
        gross: 20,
        credits: 0,
        net: 20,
        usage_amount: 900,
        pricing_unit: "count",
      },
    ], "2026-12");
    const alerts = evaluateBillingAlerts(report, settings);
    expect(alerts.map((alert) => alert.type).sort()).toEqual([
      "monthly_usage",
      "places_cap",
      "places_cost",
      "service_cost",
    ]);
  });

  it("stays quiet under the configured thresholds", () => {
    const report = aggregateMonthRows([
      {
        service_name: "Cloud Run Functions",
        sku_name: "Invocations",
        currency: "EUR",
        gross: 1.2,
        credits: 0,
        net: 1.2,
        usage_amount: 100,
        pricing_unit: "count",
      },
    ], "2026-12");
    expect(evaluateBillingAlerts(report, settings)).toEqual([]);
  });
});
