const { test } = require("node:test");
const assert = require("node:assert/strict");
const { ForbiddenException } = require("@nestjs/common");
const { IdentityService } = require("../dist/identity/identity.service");
const {
  EmailVerificationService,
} = require("../dist/identity/email-verification.service");
const {
  PasswordRecoveryService,
} = require("../dist/identity/password-recovery.service");

test("only owners can change member roles and an owner cannot be demoted", async (t) => {
  const update = t.mock.fn(async () => ({ count: 1 }));
  const service = new IdentityService(
    {
      $transaction: (fn) =>
        fn({
          $queryRaw: async () => [],
          membership: {
            findFirst: async () => ({ role: "Member" }),
            updateMany: update,
          },
          auditEvent: { create: async () => {} },
        }),
    },
    {},
  );
  const workspace = { id: "studio" };
  await assert.rejects(
    service.changeMember({ workspace, role: "Admin" }, "guest", "Admin"),
    ForbiddenException,
  );
  await service.changeMember(
    { workspace, role: "Owner", user: { id: "owner" } },
    "guest",
    "Admin",
  );
  assert.equal(update.mock.callCount(), 1);
  assert.deepEqual(update.mock.calls[0].arguments, [
    {
      where: { workspaceId: "studio", userId: "guest", role: { not: "Owner" } },
      data: { role: "Admin" },
    },
  ]);
});

test("confirming an email change consumes verification and clears recovery for the previous address", async (t) => {
  const update = t.mock.fn(async () => ({ count: 1 }));
  const pendingEmail = "new@example.test";
  const service = new EmailVerificationService(
    {
      user: {
        findFirst: async () => ({ id: "account", pendingEmail }),
        updateMany: update,
      },
    },
    {},
  );
  assert.equal(await service.confirm("a".repeat(64)), true);
  const { data, where } = update.mock.calls[0].arguments[0];
  assert.equal(where.pendingEmail, pendingEmail);
  assert.ok(data.emailVerifiedAt instanceof Date);
  assert.deepEqual(data, {
    email: pendingEmail,
    pendingEmail: null,
    emailVerifiedAt: data.emailVerifiedAt,
    resetDigest: null,
    resetIssuedAt: null,
    verificationDigest: null,
    verificationIssuedAt: null,
  });
});

test("a consumed password reset token does not revoke sessions or clear a pending email change", async (t) => {
  const update = t.mock.fn(async () => ({ count: 0 }));
  const revoke = t.mock.fn();
  const service = new PasswordRecoveryService(
    {
      user: { findFirst: async () => ({ id: "account" }) },
      $transaction: (fn) =>
        fn({ user: { updateMany: update }, session: { deleteMany: revoke } }),
    },
    {},
  );
  assert.equal(
    await service.reset("b".repeat(64), "sample-long-passphrase"),
    false,
  );
  assert.equal(update.mock.callCount(), 1);
  assert.equal(revoke.mock.callCount(), 0);
});
