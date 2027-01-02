import {describe, expect, it, vi} from "vitest";
import {createRequire} from "node:module";

const require = createRequire(import.meta.url);
const {
  buildPasswordResetEmailHtml,
  buildPasswordResetEmailSubject,
  buildPasswordResetEmailText,
} = require("../passwordResetEmail.js");
const {
  GENERIC_OK,
  buildAppResetUrl,
  extractOobCode,
  requestPasswordResetHandler,
  resolveResetOrigin,
} = require("../passwordReset.js");

describe("password reset email", () => {
  it("uses the Vailo branded layout and reset link", () => {
    const resetUrl = "https://vailo.app/admin/reset-password?mode=resetPassword&oobCode=abc123";
    const html = buildPasswordResetEmailHtml({resetUrl});
    const text = buildPasswordResetEmailText({resetUrl});

    expect(buildPasswordResetEmailSubject()).toBe("Reset your Vailo admin password");
    expect(html).toContain("vailoLogo.png");
    expect(html).toContain("Reset your password");
    expect(html).toContain("Admin access");
    expect(html).toContain("https://vailo.app/admin/reset-password?mode=resetPassword&amp;oobCode=abc123");
    expect(html).toContain("#0B4F5C");
    expect(text).toContain(resetUrl);
    expect(text).toContain("The Vailo Team");
  });

  it("escapes HTML in the reset URL", () => {
    const html = buildPasswordResetEmailHtml({
      resetUrl: 'https://vailo.app/admin/reset-password?oobCode="><script>',
    });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&quot;&gt;&lt;script&gt;");
  });
});

describe("password reset helpers", () => {
  it("rewrites Firebase action links onto the admin reset page", () => {
    const firebaseLink =
      "https://vailoapp-497113.firebaseapp.com/__/auth/action?mode=resetPassword&oobCode=CODE123&apiKey=xyz";
    expect(extractOobCode(firebaseLink)).toBe("CODE123");
    expect(buildAppResetUrl("https://vailo.app", "CODE123")).toBe(
      "https://vailo.app/admin/reset-password?mode=resetPassword&oobCode=CODE123"
    );
  });

  it("allows known origins and falls back for unknown hosts", () => {
    expect(resolveResetOrigin("http://localhost:5173")).toBe("http://localhost:5173");
    expect(resolveResetOrigin("https://www.vailo.app")).toBe("https://www.vailo.app");
    expect(resolveResetOrigin("https://evil.example")).toBe("https://vailo.app");
  });
});

describe("requestPasswordResetHandler", () => {
  function makeDeps(overrides = {}) {
    const store = new Map();
    return {
      nowMs: 1_700_000_000_000,
      resendApiKey: "re_test",
      logger: {warn: vi.fn(), error: vi.fn()},
      firestore: {
        collection: () => ({
          doc: (id) => ({
            get: async () => ({
              exists: store.has(id),
              data: () => store.get(id),
            }),
            set: async (value) => {
              store.set(id, value);
            },
          }),
        }),
      },
      auth: {
        getUserByEmail: vi.fn(),
        generatePasswordResetLink: vi.fn(),
      },
      ...overrides,
    };
  }

  it("rejects invalid emails", async () => {
    const deps = makeDeps();
    await expect(
      requestPasswordResetHandler({data: {email: "not-an-email"}}, deps)
    ).rejects.toMatchObject({code: "invalid-argument"});
  });

  it("returns the generic success message when the user does not exist", async () => {
    const deps = makeDeps();
    deps.auth.getUserByEmail.mockRejectedValue({code: "auth/user-not-found"});
    const result = await requestPasswordResetHandler(
      {data: {email: "missing@example.com"}, rawRequest: {ip: "1.1.1.1"}},
      deps
    );
    expect(result).toEqual(GENERIC_OK);
    expect(deps.auth.generatePasswordResetLink).not.toHaveBeenCalled();
  });

  it("sends a branded reset email for an existing user", async () => {
    const deps = makeDeps();
    deps.auth.getUserByEmail.mockResolvedValue({uid: "u1", disabled: false});
    deps.auth.generatePasswordResetLink.mockResolvedValue(
      "https://vailoapp-497113.firebaseapp.com/__/auth/action?mode=resetPassword&oobCode=LIVECODE"
    );
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => JSON.stringify({id: "email_1"}),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await requestPasswordResetHandler(
      {
        data: {email: "Admin@Vailo.app", origin: "https://vailo.app"},
        rawRequest: {ip: "8.8.8.8"},
      },
      deps
    );

    expect(result).toEqual(GENERIC_OK);
    expect(deps.auth.generatePasswordResetLink).toHaveBeenCalledWith(
      "admin@vailo.app",
      expect.objectContaining({url: "https://vailo.app/admin"})
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.to).toEqual(["admin@vailo.app"]);
    expect(body.subject).toBe("Reset your Vailo admin password");
    expect(body.html).toContain("oobCode=LIVECODE");
    expect(body.html).toContain("vailoLogo.png");
    vi.unstubAllGlobals();
  });
});
