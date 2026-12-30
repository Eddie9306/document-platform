const { test } = require("node:test");
const assert = require("node:assert/strict");
const { WorkspaceDemos } = require("../dist/workspace/workspace-demos.service");
const {
  WorkspaceSnapshotService,
} = require("../dist/workspace/workspace-snapshot.service");
const {
  WorkspaceViewService,
} = require("../dist/workspace/workspace-view.service");
const {
  PrismaService,
} = require("../dist/infrastructure/database/prisma.service");

test("workspace demo state is isolated from other workspaces and the public sample", () => {
  const demos = new WorkspaceDemos();
  const studio = demos.forWorkspace("studio");
  studio.addFolder("Drafts");
  assert.equal(demos.forWorkspace("studio").folders[0].name, "Drafts");
  assert.deepEqual(demos.forWorkspace("other").folders, []);
  assert.ok(
    !demos.publicSample.folders.some((folder) => folder.name === "Drafts"),
  );
});

test("loading a workspace snapshot without history skips analytics and scopes document queries", async (t) => {
  const docs = t.mock.fn(async () => [
    { id: "doc", createdAt: new Date(0), folderId: null },
  ]);
  const folders = t.mock.fn(async () => []),
    links = t.mock.fn(async () => []),
    history = t.mock.fn();
  const service = new WorkspaceSnapshotService(
    {
      document: { findMany: docs },
      folder: { findMany: folders },
      shareLink: { findMany: links },
    },
    { history },
    new WorkspaceDemos(),
  );
  const snapshot = await service.load("studio", false);
  assert.deepEqual(docs.mock.calls[0].arguments[0].where, {
    workspaceId: "studio",
    requestItemId: null,
    status: { notIn: ["DELETED", "UPLOADING"] },
  });
  assert.equal(folders.mock.calls[0].arguments[0].where.workspaceId, "studio");
  assert.equal(
    links.mock.calls[0].arguments[0].where.document.workspaceId,
    "studio",
  );
  assert.equal(snapshot.docs[0].folder, "");
  assert.equal(history.mock.callCount(), 0);
  assert.deepEqual(snapshot.visits, []);
});

for (const [htmx, expected] of [
  [true, "workspace/overview"],
  [false, "layouts/app"],
]) {
  test(
    "workspace overview renders " + expected + " with a supported report range",
    (t) => {
      const report = t.mock.fn(() => ({ views: 42 })),
        render = t.mock.fn();
      const view = new WorkspaceViewService({
        get: () => htmx,
        access: { workspace: { id: "studio", plan: "FREE" } },
        query: { range: "-1" },
        store: { report },
        path: "/app/studio",
      });
      view.page({ render }, "Overview", "overview");
      const [template, context] = render.mock.calls[0].arguments;
      assert.equal(template, expected);
      assert.equal(context.base, "/app/studio");
      assert.deepEqual(report.mock.calls[0].arguments, [30]);
      assert.deepEqual(context.report, { views: 42 });
    },
  );
}

test("application shutdown disconnects Prisma", async (t) => {
  const disconnect = t.mock.fn();
  await PrismaService.prototype.onModuleDestroy.call({
    $disconnect: disconnect,
  });
  assert.equal(disconnect.mock.callCount(), 1);
});

test("audit history pages are restricted to the workspace and keep a stable cursor", async () => {
  const {
    WorkspaceAuditService,
  } = require("../dist/workspace/workspace-audit.service");
  const rows = Array.from({ length: 26 }, (_, i) => ({ id: BigInt(99 - i) }));
  const service = new WorkspaceAuditService({
    auditEvent: {
      findMany: async (query) => {
        assert.deepEqual(query.where, {
          workspaceId: "studio",
          id: { lt: 100n },
        });
        assert.deepEqual(query.orderBy, { id: "desc" });
        assert.equal(query.take, 26);
        return rows;
      },
    },
  });
  const page = await service.list(
    { workspace: { id: "studio" }, role: "Admin" },
    "100",
  );
  assert.equal(page.older, "75");
  assert.deepEqual(page.events, rows.slice(0, 25));
});
