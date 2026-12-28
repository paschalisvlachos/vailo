const {BigQuery} = require("@google-cloud/bigquery");
const {onCall, HttpsError} = require("firebase-functions/v2/https");
const {onSchedule} = require("firebase-functions/v2/scheduler");
const {defineSecret} = require("firebase-functions/params");
const {requirePlatformAdmin} = require("./platformAdmin");

const resendApiKey = defineSecret("RESEND_API_KEY");

const BILLING_TIMEZONE = "Europe/Athens";
const DEFAULT_PROJECT_ID = "vailoapp-497113";
const SETTINGS_DOC = "alertSettings";
const STATE_DOC = "alertState";
const FROM_EMAIL = "Vailo <info@vailo.app>";

const DEFAULT_ALERT_SETTINGS = {
  enabled: true,
  emailEnabled: true,
  notifyEmails: [],
  monthlyUsageEur: 10,
  serviceEur: 5,
  placesCostEur: 0.5,
  placesCapPercent: 80,
};

const TAX_SERVICE_NAMES = new Set(["Invoice"]);

function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function currentMonthKey(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: BILLING_TIMEZONE,
    year: "numeric",
    month: "2-digit",
  }).format(now).slice(0, 7);
}

function parseMonthKey(raw, fallback = currentMonthKey()) {
  const key = String(raw || "").trim();
  return /^\d{4}-\d{2}$/.test(key) ? key : fallback;
}

function monthDateRange(monthKey) {
  const [year, month] = monthKey.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    start: `${monthKey}-01`,
    end: `${monthKey}-${String(lastDay).padStart(2, "0")}`,
  };
}

function shiftMonthKey(monthKey, delta) {
  const [year, month] = monthKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function listRecentMonthKeys(count = 12, endMonthKey = currentMonthKey()) {
  const keys = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    keys.push(shiftMonthKey(endMonthKey, -i));
  }
  return keys;
}

function assertBillingTableId(tableId) {
  const id = String(tableId || "").trim();
  if (!/^[A-Za-z0-9._-]+$/.test(id) || id.split(".").length !== 3) {
    throw new Error("BILLING_BQ_TABLE must be project.dataset.table");
  }
  return id;
}

function billingProjectId() {
  return String(
      process.env.BILLING_PROJECT_ID ||
      process.env.GCLOUD_PROJECT ||
      process.env.GCP_PROJECT ||
      DEFAULT_PROJECT_ID,
  ).trim() || DEFAULT_PROJECT_ID;
}

function isTaxService(serviceName) {
  return TAX_SERVICE_NAMES.has(String(serviceName || "").trim());
}

function placesFreeCap(skuName) {
  const sku = String(skuName || "");
  if (!/places/i.test(sku)) return null;
  if (/photo/i.test(sku)) return 1000;
  if (/essentials|ids only/i.test(sku)) return 10000;
  if (/enterprise|atmosphere/i.test(sku)) return 1000;
  if (/pro/i.test(sku)) return 5000;
  return null;
}

function normalizeAlertSettings(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const notifyEmails = Array.isArray(source.notifyEmails) ?
    source.notifyEmails.map((email) => String(email || "").trim().toLowerCase()).filter(Boolean) :
    [];
  const numberOr = (value, fallback) => {
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  return {
    enabled: source.enabled !== false,
    emailEnabled: source.emailEnabled !== false,
    notifyEmails: [...new Set(notifyEmails)],
    monthlyUsageEur: numberOr(source.monthlyUsageEur, DEFAULT_ALERT_SETTINGS.monthlyUsageEur),
    serviceEur: numberOr(source.serviceEur, DEFAULT_ALERT_SETTINGS.serviceEur),
    placesCostEur: numberOr(source.placesCostEur, DEFAULT_ALERT_SETTINGS.placesCostEur),
    placesCapPercent: Math.min(100, numberOr(source.placesCapPercent, DEFAULT_ALERT_SETTINGS.placesCapPercent)),
  };
}

function aggregateMonthRows(rows, monthKey) {
  const servicesMap = new Map();
  let currency = "EUR";
  let usageCost = 0;
  let taxCost = 0;
  let creditsTotal = 0;

  for (const row of rows || []) {
    const serviceName = String(row.service_name || "Unknown service");
    const skuName = String(row.sku_name || "Unknown SKU");
    const net = Number(row.net) || 0;
    const gross = Number(row.gross) || 0;
    const credits = Number(row.credits) || 0;
    const usageAmount = Number(row.usage_amount) || 0;
    if (row.currency) currency = String(row.currency);
    creditsTotal += credits;

    if (isTaxService(serviceName)) {
      taxCost += net;
      continue;
    }

    usageCost += net;
    if (!servicesMap.has(serviceName)) {
      servicesMap.set(serviceName, {
        name: serviceName,
        cost: 0,
        gross: 0,
        credits: 0,
        skus: [],
      });
    }
    const service = servicesMap.get(serviceName);
    service.cost += net;
    service.gross += gross;
    service.credits += credits;
    service.skus.push({
      name: skuName,
      cost: roundMoney(net),
      gross: roundMoney(gross),
      credits: roundMoney(credits),
      usageAmount,
      pricingUnit: row.pricing_unit || null,
    });
  }

  const services = [...servicesMap.values()]
      .map((service) => ({
        ...service,
        cost: roundMoney(service.cost),
        gross: roundMoney(service.gross),
        credits: roundMoney(service.credits),
        skus: service.skus
            .filter((sku) => Math.abs(sku.cost) >= 0.005 || sku.usageAmount > 0)
            .sort((a, b) => Math.abs(b.cost) - Math.abs(a.cost) || b.usageAmount - a.usageAmount),
      }))
      .filter((service) => Math.abs(service.cost) >= 0.005 || service.skus.length > 0)
      .sort((a, b) => b.cost - a.cost);

  const placesCaps = [];
  for (const service of services) {
    if (!/places/i.test(service.name)) continue;
    for (const sku of service.skus) {
      const cap = placesFreeCap(sku.name);
      if (!cap) continue;
      const used = sku.usageAmount;
      placesCaps.push({
        sku: sku.name,
        used,
        cap,
        percent: Math.round((used / cap) * 1000) / 10,
        cost: sku.cost,
      });
    }
  }
  placesCaps.sort((a, b) => b.percent - a.percent);

  usageCost = roundMoney(usageCost);
  taxCost = roundMoney(taxCost);

  return {
    monthKey,
    currency,
    usageCost,
    taxCost,
    totalCost: roundMoney(usageCost + taxCost),
    creditsTotal: roundMoney(creditsTotal),
    services,
    placesCaps,
  };
}

function evaluateBillingAlerts(report, settings) {
  const alerts = [];
  if (!settings.enabled || !report) return alerts;
  const monthKey = report.monthKey;
  const currency = report.currency || "EUR";

  if (report.usageCost >= settings.monthlyUsageEur && settings.monthlyUsageEur > 0) {
    alerts.push({
      key: `${monthKey}:monthly:${settings.monthlyUsageEur}`,
      type: "monthly_usage",
      severity: report.usageCost >= settings.monthlyUsageEur * 2 ? "critical" : "warning",
      title: "Monthly usage above alert",
      message: `Vailo usage for ${monthKey} is ${report.usageCost.toFixed(2)} ${currency}, above the ${settings.monthlyUsageEur.toFixed(2)} ${currency} alert.`,
      current: report.usageCost,
      threshold: settings.monthlyUsageEur,
      service: null,
      sku: null,
    });
  }

  for (const service of report.services || []) {
    if (settings.serviceEur > 0 && service.cost >= settings.serviceEur) {
      alerts.push({
        key: `${monthKey}:service:${service.name}:${settings.serviceEur}`,
        type: "service_cost",
        severity: service.cost >= settings.serviceEur * 2 ? "critical" : "warning",
        title: `${service.name} above alert`,
        message: `${service.name} cost ${service.cost.toFixed(2)} ${currency} in ${monthKey}, above the ${settings.serviceEur.toFixed(2)} ${currency} service alert.`,
        current: service.cost,
        threshold: settings.serviceEur,
        service: service.name,
        sku: null,
      });
    }
    if (/places/i.test(service.name) && settings.placesCostEur > 0 && service.cost >= settings.placesCostEur) {
      alerts.push({
        key: `${monthKey}:places-cost:${settings.placesCostEur}`,
        type: "places_cost",
        severity: "critical",
        title: "Places API is billing",
        message: `Places API (New) cost ${service.cost.toFixed(2)} ${currency} in ${monthKey}. Free caps may already be used up.`,
        current: service.cost,
        threshold: settings.placesCostEur,
        service: service.name,
        sku: null,
      });
    }
  }

  for (const cap of report.placesCaps || []) {
    if (settings.placesCapPercent > 0 && cap.percent >= settings.placesCapPercent) {
      alerts.push({
        key: `${monthKey}:places-cap:${cap.sku}:${settings.placesCapPercent}`,
        type: "places_cap",
        severity: cap.percent >= 100 ? "critical" : "warning",
        title: "Places free cap running out",
        message: `${cap.sku} used ${cap.used.toLocaleString("en-US")} of ${cap.cap.toLocaleString("en-US")} free calls (${cap.percent}%) in ${monthKey}.`,
        current: cap.percent,
        threshold: settings.placesCapPercent,
        service: "Places API (New)",
        sku: cap.sku,
      });
    }
  }

  return alerts;
}

async function runBillingQuery(tableId, query, params) {
  const bigquery = new BigQuery();
  const location = process.env.BILLING_BQ_LOCATION || "EU";
  const [job] = await bigquery.createQueryJob({
    query,
    params,
    location,
  });
  const [rows] = await job.getQueryResults();
  return rows;
}

function skuCostQuery(tableId) {
  return `
    SELECT
      service.description AS service_name,
      sku.description AS sku_name,
      ANY_VALUE(currency) AS currency,
      SUM(cost) AS gross,
      SUM(IFNULL((SELECT SUM(c.amount) FROM UNNEST(credits) c), 0)) AS credits,
      SUM(cost) + SUM(IFNULL((SELECT SUM(c.amount) FROM UNNEST(credits) c), 0)) AS net,
      SUM(usage.amount_in_pricing_units) AS usage_amount,
      ANY_VALUE(usage.pricing_unit) AS pricing_unit
    FROM \`${tableId}\`
    WHERE project.id = @projectId
      AND DATE(usage_start_time, @timeZone) BETWEEN @startDate AND @endDate
    GROUP BY service.description, sku.description
  `;
}

function monthlyTotalsQuery(tableId) {
  return `
    SELECT
      FORMAT_DATE('%Y-%m', DATE(usage_start_time, @timeZone)) AS month_key,
      ANY_VALUE(currency) AS currency,
      SUM(IF(service.description = 'Invoice', 0,
        cost + IFNULL((SELECT SUM(c.amount) FROM UNNEST(credits) c), 0))) AS usage_cost,
      SUM(IF(service.description = 'Invoice',
        cost + IFNULL((SELECT SUM(c.amount) FROM UNNEST(credits) c), 0), 0)) AS tax_cost
    FROM \`${tableId}\`
    WHERE project.id = @projectId
      AND DATE(usage_start_time, @timeZone) BETWEEN @startDate AND @endDate
    GROUP BY month_key
    ORDER BY month_key
  `;
}

async function queryMonthReport(tableId, monthKey) {
  tableId = assertBillingTableId(tableId);
  const range = monthDateRange(monthKey);
  const rows = await runBillingQuery(tableId, skuCostQuery(tableId), {
    projectId: billingProjectId(),
    timeZone: BILLING_TIMEZONE,
    startDate: range.start,
    endDate: range.end,
  });
  return aggregateMonthRows(rows, monthKey);
}

async function queryMonthlyHistory(tableId, monthKeys) {
  tableId = assertBillingTableId(tableId);
  if (!monthKeys.length) return [];
  const start = monthDateRange(monthKeys[0]).start;
  const end = monthDateRange(monthKeys[monthKeys.length - 1]).end;
  const rows = await runBillingQuery(tableId, monthlyTotalsQuery(tableId), {
    projectId: billingProjectId(),
    timeZone: BILLING_TIMEZONE,
    startDate: start,
    endDate: end,
  });
  const byMonth = new Map(rows.map((row) => [row.month_key, row]));
  return monthKeys.map((monthKey) => {
    const row = byMonth.get(monthKey) || {};
    const usageCost = roundMoney(row.usage_cost);
    const taxCost = roundMoney(row.tax_cost);
    return {
      monthKey,
      currency: row.currency || "EUR",
      usageCost,
      taxCost,
      totalCost: roundMoney(usageCost + taxCost),
    };
  });
}

async function loadAlertSettings(firestore) {
  const snap = await firestore.collection("platformBilling").doc(SETTINGS_DOC).get();
  return normalizeAlertSettings(snap.exists ? snap.data() : DEFAULT_ALERT_SETTINGS);
}

async function loadOpenAlerts(firestore, monthKey) {
  const snap = await firestore.collection("platformBillingAlerts")
      .where("monthKey", "==", monthKey)
      .limit(50)
      .get();
  return snap.docs
      .map((doc) => ({id: doc.id, ...doc.data()}))
      .filter((alert) => alert.acknowledged !== true)
      .sort((a, b) => String(b.firedAt || "").localeCompare(String(a.firedAt || "")));
}

async function persistMonthSnapshot(firestore, admin, report) {
  await firestore.collection("platformBilling").doc(report.monthKey).set({
    source: "bigquery",
    projectId: billingProjectId(),
    monthKey: report.monthKey,
    currency: report.currency,
    usageCost: report.usageCost,
    taxCost: report.taxCost,
    totalCost: report.totalCost,
    creditsTotal: report.creditsTotal,
    services: report.services,
    placesCaps: report.placesCaps,
    lineItems: report.services.map((service) => ({
      label: service.name,
      cost: service.cost,
    })),
    syncedAt: admin.firestore.FieldValue.serverTimestamp(),
  }, {merge: true});
}

async function resolveNotifyEmails(firestore, settings) {
  if (settings.notifyEmails.length) return settings.notifyEmails;
  const snap = await firestore.collection("owners").where("role", "==", "admin").limit(20).get();
  const emails = snap.docs
      .map((doc) => String(doc.data()?.email || "").trim().toLowerCase())
      .filter(Boolean);
  return [...new Set(emails)];
}

function escapeHtml(text) {
  return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
}

async function sendAlertEmail(apiKey, recipients, report, alerts) {
  if (!apiKey || !recipients.length || !alerts.length) {
    return {sent: false, skipped: true};
  }
  const rows = alerts.map((alert) => (
    `<li style="margin:0 0 8px;"><strong>${escapeHtml(alert.title)}</strong><br/>${escapeHtml(alert.message)}</li>`
  )).join("");
  const html = `
    <div style="font-family:system-ui,sans-serif;max-width:560px;color:#12202b;">
      <p style="margin:0 0 12px;font-size:16px;"><strong>Vailo billing alert</strong></p>
      <p style="margin:0 0 16px;">Month ${escapeHtml(report.monthKey)} usage is
        ${report.usageCost.toFixed(2)} ${escapeHtml(report.currency)}
        before VAT. Total with VAT: ${report.totalCost.toFixed(2)} ${escapeHtml(report.currency)}.</p>
      <ul style="padding-left:18px;margin:0 0 16px;">${rows}</ul>
      <p style="margin:0;"><a href="https://vailo.app/admin/billing">Open Billing &amp; Usage</a></p>
    </div>`;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: FROM_EMAIL,
      to: recipients,
      subject: `Vailo billing alert — ${report.monthKey} ${report.usageCost.toFixed(2)} ${report.currency}`,
      html,
      text: alerts.map((alert) => `${alert.title}: ${alert.message}`).join("\n"),
    }),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Resend ${response.status}: ${body}`);
  }
  return {sent: true};
}

async function persistAndNotifyAlerts({
  firestore,
  admin,
  logger,
  report,
  settings,
  apiKey,
}) {
  const evaluated = evaluateBillingAlerts(report, settings);
  const fresh = [];
  const nowIso = new Date().toISOString();

  for (const alert of evaluated) {
    const ref = firestore.collection("platformBillingAlerts").doc(alert.key.replace(/[^\w:.-]+/g, "_"));
    const existing = await ref.get();
    const prev = existing.exists ? existing.data() : null;
    await ref.set({
      ...alert,
      monthKey: report.monthKey,
      currency: report.currency,
      acknowledged: prev?.acknowledged === true,
      firedAt: prev?.firedAt || nowIso,
      updatedAt: nowIso,
      emailedAt: prev?.emailedAt || null,
    }, {merge: true});
    if (!prev?.emailedAt) fresh.push({ref, alert});
  }

  let emailed = 0;
  if (settings.enabled && settings.emailEnabled && fresh.length) {
    try {
      const recipients = await resolveNotifyEmails(firestore, settings);
      const result = await sendAlertEmail(apiKey, recipients, report, fresh.map((item) => item.alert));
      if (result.sent) {
        emailed = fresh.length;
        await Promise.all(fresh.map((item) => item.ref.set({emailedAt: nowIso}, {merge: true})));
      }
    } catch (error) {
      logger.error("billing alert email failed", error.message || error);
    }
  }

  await firestore.collection("platformBilling").doc(STATE_DOC).set({
    lastCheckAt: admin.firestore.FieldValue.serverTimestamp(),
    lastMonthKey: report.monthKey,
    lastUsageCost: report.usageCost,
    openAlertCount: evaluated.length,
  }, {merge: true});

  return {evaluated, emailed};
}

function projectedUsageCost(report, now = new Date()) {
  if (!report || report.monthKey !== currentMonthKey(now)) return null;
  const day = Number(new Intl.DateTimeFormat("en-GB", {
    timeZone: BILLING_TIMEZONE,
    day: "numeric",
  }).format(now));
  const [year, month] = report.monthKey.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (!day) return null;
  return roundMoney((report.usageCost / day) * daysInMonth);
}

async function buildBillingReport({firestore, admin, logger, monthKey, apiKey, notify}) {
  const tableId = assertBillingTableId(process.env.BILLING_BQ_TABLE);
  const settings = await loadAlertSettings(firestore);
  const monthKeys = listRecentMonthKeys(12, currentMonthKey());
  const [report, history] = await Promise.all([
    queryMonthReport(tableId, monthKey),
    queryMonthlyHistory(tableId, monthKeys),
  ]);
  await persistMonthSnapshot(firestore, admin, report);

  let alertResult = {evaluated: evaluateBillingAlerts(report, settings), emailed: 0};
  if (notify) {
    alertResult = await persistAndNotifyAlerts({
      firestore,
      admin,
      logger,
      report,
      settings,
      apiKey,
    });
  }

  const storedAlerts = await loadOpenAlerts(firestore, monthKey);
  return {
    source: "bigquery",
    configured: true,
    projectId: billingProjectId(),
    monthKey,
    currency: report.currency,
    usageCost: report.usageCost,
    taxCost: report.taxCost,
    totalCost: report.totalCost,
    creditsTotal: report.creditsTotal,
    projectedUsageCost: projectedUsageCost(report),
    services: report.services,
    placesCaps: report.placesCaps,
    history,
    settings,
    alerts: storedAlerts.length ? storedAlerts : alertResult.evaluated.map((alert) => ({
      ...alert,
      id: alert.key,
      monthKey,
      acknowledged: false,
    })),
    lineItems: report.services.map((service) => ({
      label: service.name,
      cost: service.cost,
    })),
  };
}

function registerBillingReport({firestore, admin, logger, firebaseExports}) {
  firebaseExports.getBillingReport = onCall(
      {
        timeoutSeconds: 60,
        memory: "512MiB",
        secrets: [resendApiKey],
        enforceAppCheck: false,
      },
      async (request) => {
        await requirePlatformAdmin(request, firestore);
        const monthKey = parseMonthKey(request.data?.monthKey);
        try {
          return await buildBillingReport({
            firestore,
            admin,
            logger,
            monthKey,
            apiKey: resendApiKey.value(),
            notify: monthKey === currentMonthKey(),
          });
        } catch (error) {
          logger.error("getBillingReport failed", error.message || error);
          throw new HttpsError("internal", error.message || "Could not load billing report.");
        }
      },
  );

  firebaseExports.saveBillingAlertSettings = onCall(
      {enforceAppCheck: false},
      async (request) => {
        await requirePlatformAdmin(request, firestore);
        const settings = normalizeAlertSettings(request.data || {});
        await firestore.collection("platformBilling").doc(SETTINGS_DOC).set({
          ...settings,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, {merge: true});
        return {ok: true, settings};
      },
  );

  firebaseExports.acknowledgeBillingAlert = onCall(
      {enforceAppCheck: false},
      async (request) => {
        await requirePlatformAdmin(request, firestore);
        const alertId = String(request.data?.alertId || "").trim();
        if (!alertId) {
          throw new HttpsError("invalid-argument", "alertId is required.");
        }
        await firestore.collection("platformBillingAlerts").doc(alertId).set({
          acknowledged: true,
          acknowledgedAt: new Date().toISOString(),
        }, {merge: true});
        return {ok: true};
      },
  );

  firebaseExports.checkBillingAlerts = onSchedule(
      {
        schedule: "0 */6 * * *",
        timeZone: BILLING_TIMEZONE,
        region: "us-central1",
        timeoutSeconds: 120,
        memory: "512MiB",
        secrets: [resendApiKey],
      },
      async () => {
        const monthKey = currentMonthKey();
        try {
          const result = await buildBillingReport({
            firestore,
            admin,
            logger,
            monthKey,
            apiKey: resendApiKey.value(),
            notify: true,
          });
          logger.info("checkBillingAlerts complete", {
            monthKey,
            usageCost: result.usageCost,
            alerts: result.alerts.length,
          });
        } catch (error) {
          logger.error("checkBillingAlerts failed", error.message || error);
        }
      },
  );
}

module.exports = {
  registerBillingReport,
  currentMonthKey,
  parseMonthKey,
  monthDateRange,
  listRecentMonthKeys,
  placesFreeCap,
  isTaxService,
  aggregateMonthRows,
  evaluateBillingAlerts,
  normalizeAlertSettings,
  DEFAULT_ALERT_SETTINGS,
  queryMonthReport,
  assertBillingTableId,
};
