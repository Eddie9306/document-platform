const { test } = require("node:test");
const assert = require("node:assert/strict");
const { RoomRequestsService } = require("../dist/rooms/room-requests.service");

test("request checklists reject oversized lists and invalid calendar dates", async () => {
  const requests = new RoomRequestsService({}, {}, {});
  const form = {
    email: "client@example.test",
    title: "Review",
    items: "Agreement",
    action: "draft",
  };
  for (const invalid of [
    { items: Array(21).fill("File").join("\n") },
    { dueDate: "2026-02-31" },
    { items: " " },
  ]) {
    await assert.rejects(
      requests.create({}, "room", { ...form, ...invalid }),
      (error) => error.getStatus() === 400,
    );
  }
});

test("a workspace member cannot list private assignments or read submitted files", async () => {
  const requests = new RoomRequestsService({}, {}, {});
  const access = { role: "Member" };
  assert.throws(
    () => requests.list(access, "room"),
    (error) => error.getStatus() === 403,
  );
  await assert.rejects(
    requests.staffFile(access, "room", "doc"),
    (error) => error.getStatus() === 403,
  );
});

test("request verification requires the assigned address and discards an undelivered key", async () => {
  const {
    RequestAccessService,
  } = require("../dist/rooms/request-access.service");
  const updates = [];
  const sent = [];
  const service = new RequestAccessService(
    {
      documentRequest: {
        updateMany: async (args) => {
          updates.push(args);
          return { count: 1 };
        },
      },
    },
    {
      sendViewerVerification: async (...args) => {
        sent.push(args);
        return false;
      },
    },
  );
  await service.send("request-id", "Recipient@example.test");
  const filter = updates[0].where.AND[1];
  assert.equal(filter.email, "recipient@example.test");
  assert.equal(filter.publicToken, "request-id");
  assert.deepEqual(sent[0].slice(0, 2), [
    "recipient@example.test",
    "request-id",
  ]);
  assert.equal(sent[0][3], "request");
  assert.notEqual(updates[0].data.verificationDigest, sent[0][2]);
  assert.deepEqual(updates[1].where, {
    publicToken: "request-id",
    verificationDigest: updates[0].data.verificationDigest,
  });
  assert.equal(updates[1].data.verificationDigest, null);
  assert.throws(
    () => service.session("request-id", "folio_room=" + "a".repeat(64)),
    (error) => error.getStatus() === 403,
  );
});
