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
