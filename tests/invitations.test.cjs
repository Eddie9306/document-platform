const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { InvitationsService } = require("../dist/workspace/invitations.service");
const {
  ForbiddenException,
  BadRequestException,
  ConflictException,
  ServiceUnavailableException,
} = require("@nestjs/common");

const workspace = { id: "workspace", name: "Studio" };
const owner = {
  workspace,
  role: "Owner",
  user: { id: "owner", emailVerifiedAt: new Date() },
};
const email = "guest@example.test";
const hash = (token) => createHash("sha256").update(token).digest("hex");

for (const [label, access, role, error] of [
  [
    "members cannot invite",
    { ...owner, role: "Member" },
    "Member",
    ForbiddenException,
  ],
  [
    "admins cannot invite admins",
    { ...owner, role: "Admin" },
    "Admin",
    ForbiddenException,
  ],
  [
    "unverified owners cannot invite",
    { ...owner, user: { emailVerifiedAt: null } },
    "Member",
    ForbiddenException,
  ],
  [
    "ownership cannot be granted by invitation",
    owner,
    "Owner",
    BadRequestException,
  ],
]) {
  test(label, async () => {
    await assert.rejects(
      new InvitationsService({}, {}).issue(access, email, role),
      error,
    );
  });
}

function issueFixture(
  t,
  { exists = false, inserted = true, delivered = true } = {},
) {
  const insert = t.mock.fn(async () => ({ count: Number(inserted) }));
  const cleanup = t.mock.fn(async () => ({ count: 1 }));
  const send = t.mock.fn(async () => delivered);
  const tx = {
    $queryRaw: async () => [],
    membership: { findFirst: async () => (exists ? { id: "member" } : null) },
    invitation: {
      deleteMany: (args) => (args.where.digest ? cleanup(args) : { count: 0 }),
      createMany: insert,
    },
    auditEvent: { create: t.mock.fn() },
  };
  const service = new InvitationsService(
    { $transaction: (fn) => fn(tx), invitation: { deleteMany: cleanup } },
    { sendInvitation: send },
  );
  return { insert, cleanup, send, service, audit: tx.auditEvent.create };
}

test("an owner issues a seven-day invitation bound to the normalized email, workspace and role", async (t) => {
  const { service, insert, send } = issueFixture(t);
  const before = Date.now();
  await service.issue(owner, " Guest@Example.Test ", "Admin");
  const [recipient, name, token] = send.mock.calls[0].arguments;
  const { data } = insert.mock.calls[0].arguments[0];
  assert.deepEqual([recipient, name], [email, workspace.name]);
  assert.match(token, /^[a-f0-9]{64}$/);
  const week = 7 * 86400000;
  assert.ok(
    +data.expiresAt >= before + week && +data.expiresAt <= Date.now() + week,
  );
  assert.match(data.id, /^[0-9a-f-]{36}$/);
  assert.deepEqual(data, {
    id: data.id,
    email,
    workspaceId: workspace.id,
    invitedBy: owner.user.id,
    role: "Admin",
    digest: hash(token),
    expiresAt: data.expiresAt,
  });
});

for (const [label, opts] of [
  ["existing member", { exists: true }],
  ["pending invitation", { inserted: false }],
]) {
  test("no invitation email is sent for an " + label, async (t) => {
    const { service, send } = issueFixture(t, opts);
    await assert.rejects(
      service.issue(owner, email, "Member"),
      ConflictException,
    );
    assert.equal(send.mock.callCount(), 0);
  });
}
test("a delivery failure removes only the invitation whose token failed", async (t) => {
  const { service, send, cleanup, audit } = issueFixture(t, {
    delivered: false,
  });
  await assert.rejects(
    service.issue(owner, email, "Member"),
    ServiceUnavailableException,
  );
  assert.deepEqual(
    audit.mock.calls.map((call) => call.arguments[0].data.action),
    ["INVITATION_CREATED", "INVITATION_DELIVERY_FAILED"],
  );
  assert.deepEqual(cleanup.mock.calls[0].arguments, [
    { where: { digest: hash(send.mock.calls[0].arguments[2]) } },
  ]);
});

test("admin cancellation targets only member invitations in the current workspace", async (t) => {
  const remove = t.mock.fn(async () => ({ count: 1 }));
  const service = new InvitationsService(
    {
      $transaction: (fn) =>
        fn({
          $queryRaw: async () => [],
          invitation: {
            findFirst: async () => ({ id: "invite" }),
            deleteMany: remove,
          },
          auditEvent: { create: async () => {} },
        }),
    },
    {},
  );
  await service.cancel({ ...owner, role: "Admin" }, email.toUpperCase());
  assert.deepEqual(remove.mock.calls[0].arguments, [
    {
      where: { workspaceId: workspace.id, email, role: "Member", id: "invite" },
    },
  ]);
});

for (const [label, matching, consumed] of [
  ["verified recipient", true, true],
  ["different account", false, false],
  ["already consumed token", true, false],
]) {
  test("invitation acceptance with " + label, async (t) => {
    const create = t.mock.fn();
    const remove = t.mock.fn(async () => ({ count: Number(consumed) }));
    const tx = {
      $queryRaw: async () => (matching ? [{ id: "guest" }] : []),
      auditEvent: { create: t.mock.fn() },
      invitation: { deleteMany: remove },
      membership: {
        createMany: create,
        findUnique: async () => null,
        count: async () => 1,
      },
      workspace: {
        findUniqueOrThrow: async () => ({ plan: "PRO", additionalSeats: 0 }),
      },
    };
    const service = new InvitationsService(
      {
        invitation: {
          findFirst: async () => ({
            id: "invite",
            workspaceId: workspace.id,
            email,
            role: "Admin",
          }),
        },
        $transaction: (fn) => fn(tx),
      },
      {},
    );
    const result = service.accept("a".repeat(64), "guest");
    if (!matching) await assert.rejects(result, ForbiddenException);
    else assert.equal(await result, consumed ? workspace.id : null);
    assert.equal(remove.mock.callCount(), Number(matching));
    assert.equal(create.mock.callCount(), Number(consumed));
    if (consumed)
      assert.deepEqual(create.mock.calls[0].arguments, [
        {
          data: { workspaceId: workspace.id, userId: "guest", role: "Admin" },
          skipDuplicates: true,
        },
      ]);
  });
}
