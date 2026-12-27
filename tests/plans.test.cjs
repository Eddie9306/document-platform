const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  pricing,
  entitlements,
  monthlyCents,
  seatCapacity,
  GiB,
  MiB,
} = require("../dist/billing/plans");
const { checkQuota } = require("../dist/billing/workspace-usage");

test("monthly workspace pricing depends on allocated seats only", () => {
  assert.deepEqual(Object.keys(pricing), ["FREE", "PRO", "TEAM"]);
  for (const [plan, extra, total, seats] of [
    ["FREE", 0, 0, 1],
    ["PRO", 1, 3900, 3],
    ["PRO", 2, 4900, 4],
    ["PRO", 3, 5900, 5],
    ["TEAM", 0, 5900, 5],
    ["TEAM", 3, 8300, 8],
    ["TEAM", 5, 9900, 10],
  ]) {
    assert.equal(monthlyCents(plan, extra), total);
    assert.equal(seatCapacity(plan, extra), seats);
  }
  assert.equal(seatCapacity("FREE", 3), 1);
});
test("workspace document, storage and per-file limits have independent exact boundaries", () => {
  for (const [plan, documents, storage, fileSize] of [
    ["FREE", 50, GiB, 25 * MiB],
    ["PRO", 250, 20 * GiB, 50 * MiB],
    ["TEAM", 1000, 50 * GiB, 100 * MiB],
  ]) {
    for (const [resource, limit] of Object.entries({
      documents,
      storage,
      fileSize,
    })) {
      assert.equal(entitlements[plan][resource], limit);
      checkQuota(resource, 0, limit, limit - 1);
      checkQuota(resource, 0, limit, limit);
      assert.throws(
        () => checkQuota(resource, 0, limit, limit + 1),
        (error) =>
          error.getStatus() === 409 &&
          error.getResponse().resource === resource,
      );
    }
  }
});
