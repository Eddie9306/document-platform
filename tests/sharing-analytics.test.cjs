const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID, createHash } = require("node:crypto");
const { NotFoundException } = require("@nestjs/common");
const { SharingService } = require("../dist/sharing/sharing.service");
const {
  ViewerAccessService,
} = require("../dist/sharing/viewer-access.service");
const { ActivityService } = require("../dist/analytics/activity.service");

test("a public link must be active on the UTC calendar day and its document ready", async (t) => {
  const now = new Date("2026-12-27T23:59:59Z");
  t.mock.timers.enable({ apis: ["Date"], now });
  const find = t.mock.fn(async () => null);
  const service = new SharingService({ shareLink: { findFirst: find } });
  const token = "a".repeat(64);
  await assert.rejects(service.active(token), NotFoundException);
  assert.deepEqual(find.mock.calls[0].arguments[0].where, {
    token,
    revoked: false,
    OR: [
      { expires: null },
      { expires: { gte: new Date("2026-12-27T00:00:00Z") } },
    ],
    document: { status: "READY" },
  });
});

test("viewer grants bind a hashed cookie to its link, current revision and expiry", async (t) => {
  const find = t.mock.fn(async () => null);
  const service = new ViewerAccessService({ viewerGrant: { findFirst: find } });
  const link = { id: "link", revision: 3, token: "a".repeat(64) };
  const cookie = "b".repeat(64);
  assert.equal(
    await service.grant({ headers: { cookie: "folio_view=invalid" } }, link),
    null,
  );
  assert.equal(find.mock.callCount(), 0);
  const before = Date.now();
  await service.grant({ headers: { cookie: "folio_view=" + cookie } }, link);
  const { where } = find.mock.calls[0].arguments[0];
  assert.deepEqual(where, {
    digest: createHash("sha256").update(cookie).digest("hex"),
    linkId: link.id,
    revision: 3,
    expiresAt: { gt: where.expiresAt.gt },
  });
  assert.ok(+where.expiresAt.gt >= before && +where.expiresAt.gt <= Date.now());
});

test("active time excludes overlapping intervals and credits only the gaps", async (t) => {
  const create = t.mock.fn();
  const intervals = [
    { startMs: 0, endMs: 300 },
    { startMs: 200, endMs: 400 },
    { startMs: 700, endMs: 800 },
  ];
  const service = new ActivityService(
    {
      $transaction: (fn) =>
        fn({
          $queryRaw: async () => [],
          pageInterval: { findMany: async () => intervals, createMany: create },
        }),
    },
    {},
  );
  const id = randomUUID(),
    event = { eventId: randomUUID(), page: 2, startMs: 100, endMs: 1000 };
  await service.record({ id, startedAt: new Date(Date.now() - 2000) }, 2, {
    events: [event],
  });
  assert.deepEqual(create.mock.calls[0].arguments, [
    { data: { ...event, visitId: id, creditedMs: 500 }, skipDuplicates: true },
  ]);
});

test("restricted links cannot issue a viewer cookie from self-reported credentials", async () => {
  const service = new ViewerAccessService({}, {});
  await assert.rejects(
    service.issue(
      {},
      { allowedEmails: ["ana@example.test"] },
      "ana@example.test",
    ),
    (error) => error.getStatus() === 403,
  );
});

test("a restricted viewer grant must match both verified identity and current recipients", async (t) => {
  const find = t.mock.fn(async () => null);
  const service = new ViewerAccessService(
    { viewerGrant: { findFirst: find } },
    {},
  );
  const link = {
    id: "link",
    token: "a".repeat(64),
    revision: 4,
    allowedEmails: ["ana@example.test"],
  };
  await service.grant(
    { headers: { cookie: "folio_view=" + "b".repeat(64) } },
    link,
  );
  const { where } = find.mock.calls[0].arguments[0];
  assert.equal(where.verifiedEmail, true);
  assert.deepEqual(where.email, { in: link.allowedEmails });
  assert.equal(where.revision, 4);
});
