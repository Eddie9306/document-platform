const { test } = require("node:test");
const assert = require("node:assert/strict");
const { RoomsService } = require("../dist/rooms/rooms.service");

test("a member cannot manage recipient access in a room", async () => {
  const db = {
    $transaction: (work) =>
      work({
        $queryRaw: async () => [],
        membership: { findUnique: async () => ({ role: "Member" }) },
      }),
  };
  const access = {
    workspace: { id: "workspace" },
    user: { id: "member", emailVerifiedAt: new Date() },
  };
  const rooms = new RoomsService(db, {});
  await assert.rejects(
    rooms.invite(access, "room", "recipient@example.test"),
    (e) => e.getStatus() === 403,
  );
});

test("a workspace login cookie does not authorize external room reads", async () => {
  const rooms = new RoomsService({ clientRoom: {}, roomDocument: {} }, {});
  const cookie = "folio_session=" + "1".repeat(64);
  await assert.rejects(
    rooms.shared("room", cookie),
    (e) => e.getStatus() === 403,
  );
  await assert.rejects(
    rooms.sharedDocument("room", "document", cookie),
    (e) => e.getStatus() === 403,
  );
});
