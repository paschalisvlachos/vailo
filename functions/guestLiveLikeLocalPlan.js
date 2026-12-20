/**
 * Guest Live like a local plan generation via Google AI Studio API key.
 * Bypasses client Firebase AI Logic / Vertex App Check 401s.
 */

const axios = require("axios");
const {onCall, HttpsError} = require("firebase-functions/v2/https");
const {defineSecret} = require("firebase-functions/params");
const logger = require("firebase-functions/logger");

const geminiApiKeySecret = defineSecret("GEMINI_API_KEY");

/** Prefer lite first — 3.8 defaults to medium thinking and often exceeds guest wait time. */
const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const FALLBACK_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
  "gemini-flash-latest",
];
const GEMINI_MAX_ATTEMPTS_PER_MODEL = 2;
const GEMINI_TIMEOUT_MS = 40000;
const MAX_SYSTEM_CHARS = 120000;
const MAX_PROMPT_CHARS = 200000;
const MAX_OUTPUT_TOKENS = 8192;

/**
 * @param {*} value raw input
 * @return {string}
 */
function asTrimmed(value) {
  return typeof value === "string" ?
    value.trim() :
    value == null ? "" : String(value).trim();
}

/**
 * @param {number} ms delay
 * @return {Promise<void>}
 */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * @return {string}
 */
function geminiApiKey() {
  const apiKey = asTrimmed(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
  if (!apiKey) {
    throw new HttpsError(
        "failed-precondition",
        "GEMINI_API_KEY is not configured on Cloud Functions.",
    );
  }
  if (!apiKey.startsWith("AIza")) {
    throw new HttpsError(
        "failed-precondition",
        "GEMINI_API_KEY must be a Google AI Studio API key (starts with AIza…).",
    );
  }
  return apiKey;
}

/**
 * @return {string}
 */
function resolvePrimaryModel() {
  const configured = asTrimmed(process.env.GEMINI_LIVE_LIKE_LOCAL_MODEL);
  return configured || DEFAULT_MODEL;
}

/**
 * Gemini 3.8 Flash does not support MINIMAL. Flash-Lite defaults to MINIMAL.
 * @param {string} model model id
 * @return {{thinkingLevel: string}}
 */
function thinkingConfigForModel(model) {
  const id = String(model || "").toLowerCase();
  if (id.includes("flash-lite")) {
    return {thinkingLevel: "MINIMAL"};
  }
  return {thinkingLevel: "LOW"};
}

/**
 * @param {number} status HTTP status
 * @param {string} detail error text
 * @return {boolean}
 */
function isTransientGeminiFailure(status, detail) {
  return (
    status === 429 ||
    status === 503 ||
    /timeout|quota|rate limit|resource_exhausted|high demand|temporarily|unavailable|try again later|overloaded|capacity/i
        .test(String(detail || ""))
  );
}

/**
 * @param {{apiKey: string, model: string, systemInstruction: string, prompt: string}} params request
 * @return {Promise<string>}
 */
async function callGeminiOnce({apiKey, model, systemInstruction, prompt}) {
  const url =
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const body = {
    systemInstruction: {
      parts: [{text: systemInstruction.slice(0, MAX_SYSTEM_CHARS)}],
    },
    contents: [{role: "user", parts: [{text: prompt.slice(0, MAX_PROMPT_CHARS)}]}],
    generationConfig: {
      temperature: 0.7,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      responseMimeType: "application/json",
      thinkingConfig: thinkingConfigForModel(model),
    },
  };

  let res;
  try {
    res = await axios.post(url, body, {
      params: {key: apiKey},
      headers: {"Content-Type": "application/json"},
      timeout: GEMINI_TIMEOUT_MS,
      validateStatus: () => true,
    });
  } catch (err) {
    const detail = err?.message || "Gemini request failed";
    const wrapped = new Error(detail);
    wrapped.status = err?.response?.status;
    wrapped.detail = detail;
    wrapped.transient = true;
    throw wrapped;
  }

  if (res.status >= 400) {
    const detail =
      res.data?.error?.message ||
      res.data?.error?.status ||
      `HTTP ${res.status}`;
    const err = new Error(detail);
    err.status = res.status;
    err.detail = detail;
    err.transient = isTransientGeminiFailure(res.status, detail);
    throw err;
  }

  const parts = res.data?.candidates?.[0]?.content?.parts || [];
  return parts
      .map((p) => (typeof p.text === "string" ? p.text : ""))
      .filter(Boolean)
      .join("\n")
      .trim();
}

/**
 * @param {{apiKey: string, systemInstruction: string, prompt: string}} params request
 * @return {Promise<{text: string, model: string}>}
 */
async function generateLiveLikeLocalPlan({apiKey, systemInstruction, prompt}) {
  const primary = resolvePrimaryModel();
  const models = [primary, ...FALLBACK_MODELS.filter((m) => m !== primary)];
  let lastErr = null;

  for (const model of models) {
    for (let attempt = 0; attempt < GEMINI_MAX_ATTEMPTS_PER_MODEL; attempt += 1) {
      try {
        // eslint-disable-next-line no-await-in-loop
        const text = await callGeminiOnce({
          apiKey,
          model,
          systemInstruction,
          prompt,
        });
        if (!text) {
          throw new Error("empty model response");
        }
        return {text, model};
      } catch (err) {
        lastErr = err;
        const canRetryModel = Boolean(err?.transient) &&
          attempt < GEMINI_MAX_ATTEMPTS_PER_MODEL - 1;
        if (canRetryModel) {
          const delayMs = 800 * 2 ** attempt;
          logger.warn("guestLiveLikeLocalPlan Gemini busy, retrying", {
            model,
            attempt: attempt + 1,
            delayMs,
            detail: err?.detail || err?.message,
          });
          // eslint-disable-next-line no-await-in-loop
          await sleep(delayMs);
          continue;
        }
        logger.warn("guestLiveLikeLocalPlan Gemini model failed, trying next", {
          model,
          status: err?.status,
          detail: err?.detail || err?.message,
        });
        break;
      }
    }
  }

  throw new HttpsError(
      "unavailable",
      `Plan generator is busy right now (${lastErr?.detail || lastErr?.message || "high demand"}). Please try again in a moment.`,
  );
}

/**
 * @param {{firebaseExports: object}} params registrar
 */
function registerGuestLiveLikeLocalPlan({firebaseExports}) {
  if (!firebaseExports) {
    throw new Error("registerGuestLiveLikeLocalPlan requires firebaseExports");
  }

  firebaseExports.generateGuestLiveLikeLocalPlan = onCall(
      {
        timeoutSeconds: 120,
        memory: "512MiB",
        enforceAppCheck: false,
        secrets: [geminiApiKeySecret],
      },
      async (request) => {
        const data = request.data || {};
        const propertyId = asTrimmed(data.propertyId);
        const typeId = asTrimmed(data.typeId);
        const systemInstruction = asTrimmed(data.systemInstruction);
        const prompt = asTrimmed(data.prompt);

        if (!propertyId || !typeId) {
          throw new HttpsError(
              "invalid-argument",
              "propertyId and typeId are required.",
          );
        }
        if (!systemInstruction) {
          throw new HttpsError(
              "invalid-argument",
              "systemInstruction is required.",
          );
        }
        if (!prompt) {
          throw new HttpsError("invalid-argument", "prompt is required.");
        }

        logger.info("guestLiveLikeLocalPlan request", {
          propertyId,
          typeId,
          systemChars: systemInstruction.length,
          promptChars: prompt.length,
        });

        const apiKey = geminiApiKey();
        const {text, model} = await generateLiveLikeLocalPlan({
          apiKey,
          systemInstruction,
          prompt,
        });

        return {text, model};
      },
  );
}

module.exports = {registerGuestLiveLikeLocalPlan};
