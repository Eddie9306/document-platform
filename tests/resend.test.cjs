const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Logger } = require("@nestjs/common");
const {
  ResendService,
} = require("../dist/infrastructure/email/resend.service");

test("Resend test-sender rejections identify the restriction without logging addresses", async (t) => {
  const before = {
    key: process.env.RESEND_API_KEY,
    url: process.env.PUBLIC_APP_URL,
  };
  t.after(() => {
    for (const [name, value] of [
      ["RESEND_API_KEY", before.key],
      ["PUBLIC_APP_URL", before.url],
    ]) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  process.env.RESEND_API_KEY = "test-only";
  process.env.PUBLIC_APP_URL = "http://localhost:3000";
  t.mock.method(globalThis, "fetch", async () =>
    Response.json(
      {
        name: "validation_error",
        message:
          "You can only send testing emails to your own email address (owner@example.test).",
      },
      { status: 403 },
    ),
  );
  const warn = t.mock.method(Logger.prototype, "warn", () => {});
  assert.equal(
    await new ResendService().sendVerification(
      "visitor@example.test",
      "example-token",
    ),
    false,
  );
  assert.equal(
    warn.mock.calls[0].arguments[0],
    "Resend rejected verification email (HTTP 403). Test sender restricted to the Resend account email.",
  );
});

test("workspace invitation email includes the single-use review link and escapes the workspace name", async (t) => {
  const previousKey = process.env.RESEND_API_KEY,
    previousUrl = process.env.PUBLIC_APP_URL;
  t.after(() => {
    if (previousKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = previousKey;
    if (previousUrl === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = previousUrl;
  });
  process.env.RESEND_API_KEY = "test-only";
  process.env.PUBLIC_APP_URL = "https://folio.example.test";
  const fetchMail = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ id: "example" }),
  );
  const token = "a".repeat(64);
  assert.equal(
    await new ResendService().sendInvitation(
      "guest@example.test",
      "Studio <A>",
      token,
    ),
    true,
  );
  const [endpoint, options] = fetchMail.mock.calls[0].arguments;
  assert.equal(endpoint, "https://api.resend.com/emails");
  const payload = JSON.parse(options.body);
  assert.deepEqual(payload.to, ["guest@example.test"]);
  const link = "https://folio.example.test/invitation?token=" + token;
  assert.ok(payload.text.endsWith(link));
  assert.ok(payload.html.includes('href="' + link + '"'));
  assert.match(payload.html, /Studio &lt;A&gt;/);
  assert.match(payload.html, /7 days/);
});
