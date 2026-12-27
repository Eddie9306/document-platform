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
    createdAt: new Date(),
    uploadedBy: "owner",
    status: "UPLOADING",
  };
  const put = t.mock.fn(),
    remove = t.mock.fn();
  const storage = { get: async () => Buffer.from("pdf"), put, remove };
  const update = t.mock.fn(async () => {
    doc.status = "PROCESSING";
    return { count: 0 };
  });
  const service = new DocumentsService(
    {
      document: { findFirst: async () => doc },
      $transaction: (fn) =>
        fn({ $queryRaw: async () => [], document: { updateMany: update } }),
    },
    storage,
  );
  await service.complete(doc.workspaceId, doc.id, doc.uploadedBy);
  const [key, bytes] = put.mock.calls[0].arguments;
  assert.ok(key.startsWith(doc.workspaceId + "/" + doc.id + "/"));
  assert.match(key, /\.original$/);
  assert.equal(bytes.toString(), "pdf");
  assert.deepEqual(update.mock.calls[0].arguments, [
    {
      where: {
        id: doc.id,
        workspaceId: doc.workspaceId,
        status: "UPLOADING",
        createdAt: { gt: update.mock.calls[0].arguments[0].where.createdAt.gt },
      },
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

test("a signing failure releases only the unpublished upload reservation", async (t) => {
  const doc = { workspaceId: randomUUID(), id: randomUUID() };
  const cleanup = t.mock.fn(async () => ({ count: 1 }));
  const tx = {
    $queryRaw: async () => [{ documents: 0n, storage: 0n }],
    workspace: { findUniqueOrThrow: async () => ({ plan: "FREE" }) },
    document: { create: async () => doc, deleteMany: cleanup },
  };
  const service = new DocumentsService(
    { $transaction: (fn) => fn(tx) },
    {
      sign: async () => {
        throw Error("Signing failed");
      },
    },
  );
  await assert.rejects(
    service.begin(doc.workspaceId, "owner", { filename: "small.pdf", size: 1 }),
    /Signing failed/,
  );
  assert.deepEqual(cleanup.mock.calls[0].arguments, [
    {
      where: { workspaceId: doc.workspaceId, id: doc.id, status: "UPLOADING" },
    },
  ]);
});

test("finalizing a committed upload again does not reserve or write another original", async () => {
  const doc = {
    id: randomUUID(),
    workspaceId: randomUUID(),
    status: "READY",
    uploadedBy: "owner",
  };
  const service = new DocumentsService(
    { document: { findFirst: async () => doc } },
    {},
  );
  await service.complete(doc.workspaceId, doc.id, doc.uploadedBy);
});
