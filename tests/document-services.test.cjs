const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { S3Client } = require("@aws-sdk/client-s3");
const { DocumentsService } = require("../dist/documents/documents.service");
const { StorageService } = require("../dist/documents/storage.service");

test("a competing upload completion deletes its own unused object", async (t) => {
  const doc = {
    workspaceId: randomUUID(),
    id: randomUUID(),
    size: 3,
    uploadedBy: "owner",
    status: "UPLOADING",
  };
  const put = t.mock.fn(),
    remove = t.mock.fn();
  const storage = { get: async () => Buffer.from("pdf"), put, remove };
  const update = t.mock.fn(async () => ({ count: 0 }));
  const service = new DocumentsService(
    { document: { findFirst: async () => doc, updateMany: update } },
    storage,
  );
  await service.complete(doc.workspaceId, doc.id, doc.uploadedBy);
  const [key, bytes] = put.mock.calls[0].arguments;
  assert.ok(key.startsWith(doc.workspaceId + "/" + doc.id + "/"));
  assert.match(key, /\.original$/);
  assert.equal(bytes.toString(), "pdf");
  assert.deepEqual(update.mock.calls[0].arguments, [
    {
      where: { id: doc.id, workspaceId: doc.workspaceId, status: "UPLOADING" },
      data: { originalKey: key, status: "PROCESSING" },
    },
  ]);
  assert.deepEqual(remove.mock.calls[0].arguments, [key]);
});

test("oversized storage objects are discarded before reading their body", async (t) => {
  const destroy = t.mock.fn(),
    read = t.mock.fn();
  t.mock.method(S3Client.prototype, "send", async () => ({
    ContentLength: 11,
    Body: { destroy, transformToByteArray: read },
  }));
  await assert.rejects(
    new StorageService().get("key", 10),
    /Invalid object size/,
  );
  assert.equal(destroy.mock.callCount(), 1);
  assert.equal(read.mock.callCount(), 0);
});
