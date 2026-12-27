const { test } = require("node:test");
const assert = require("node:assert/strict");
const { DemoService } = require("../dist/demo.service");
test("a new document, link and visit contribute to the same document report", () => {
  const s = new DemoService();
  const doc = s.saveDoc(null, { name: "Demo proposal", folder: "proposals" });
  const link = s.saveLink(doc, {
    name: "Review",
    protect: "on",
    password: "demo",
    email: "on",
  });
  assert.ok(s.matches(link, "demo"));
  assert.ok(!s.matches(link, "wrong"));
  assert.equal(link.download, false);
  const visit = s.visit(link, "visitor@example.test");
  visit.pages = { 1: 9, 2: 20 };
  const report = s.report(7, doc.id);
  assert.equal(report.views, 2);
  assert.equal(report.average, 29);
  assert.equal(report.completion, 67);
  s.deleteDoc(doc.id);
  assert.equal(s.state(link), "Revoked");
});
test("invalid folder leaves document metadata intact", () => {
  const s = new DemoService();
  const d = s.docs[0],
    before = { ...d };
  assert.throws(() => s.saveDoc(d.id, { name: "Changed", folder: "missing" }));
  assert.deepEqual(d, before);
});
test("editing access rules invalidates the previous grant revision", () => {
  const s = new DemoService();
  const l = s.links[0],
    revision = l.revision;
  s.saveLink(
    s.doc(l.doc),
    { name: "Review", expire: "on", expires: "2020-01-01" },
    l,
  );
  assert.equal(l.revision, revision + 1);
  assert.equal(s.state(l), "Expired");
});

test("folders must be empty before deletion", () => {
  const store = new DemoService(false);
  const parent = store.addFolder("Parent");
  const child = store.addFolder("Child", parent.id);
  assert.throws(() => store.removeFolder(parent.id), /Empty this folder first/);
  store.renameFolder(child.id, "Renamed");
  assert.equal(store.folder(child.id).name, "Renamed");
  store.removeFolder(child.id);
  const doc = store.saveDoc(null, { name: "Proposal", folder: parent.id });
  assert.throws(() => store.removeFolder(parent.id), /Empty this folder first/);
  store.deleteDoc(doc.id);
  store.removeFolder(parent.id);
  assert.equal(store.folders.length, 0);
});
