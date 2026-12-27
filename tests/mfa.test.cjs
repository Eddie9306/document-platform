const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const {
  MfaService,
  challengeLifetime,
} = require("../dist/identity/mfa.service");

test("password verification alone starts a short, hashed challenge for an enrolled account", async (t) => {
  const update = t.mock.fn();
  const accountMfa = {
    findUnique: async () => ({
      enabledAt: new Date(),
      challengeExpiresAt: null,
    }),
    update,
  };
  const before = Date.now();
  const token = await new MfaService({}).challenge({ accountMfa }, "user");
  const { data, where } = update.mock.calls[0].arguments[0];
  assert.deepEqual(where, { userId: "user" });
  assert.equal(
    data.challengeDigest,
    createHash("sha256").update(token).digest("hex"),
  );
  assert.ok(
    +data.challengeExpiresAt >= before + challengeLifetime &&
      +data.challengeExpiresAt <= Date.now() + challengeLifetime,
  );
  assert.equal(data.failedAttempts, 0);
});

test("re-entering a password cannot restart the failed-attempt budget within the challenge window", async () => {
  const accountMfa = {
    findUnique: async () => ({
      enabledAt: new Date(),
      challengeExpiresAt: new Date(Date.now() + 60000),
      failedAttempts: 5,
    }),
  };
  await assert.rejects(
    new MfaService({}).challenge({ accountMfa }, "user"),
    (e) => e.getStatus() === 429,
  );
});

test("an incomplete authenticator setup does not challenge the account at login", async () => {
  const accountMfa = { findUnique: async () => ({ enabledAt: null }) };
  assert.equal(
    await new MfaService({}).challenge({ accountMfa }, "user"),
    null,
  );
});

test("finishing MFA without a valid challenge credential cannot open a session", async () => {
  const service = new MfaService({});
  for (const token of [undefined, "", "malformed"])
    assert.equal(await service.finish(token, "123456"), null);
});
