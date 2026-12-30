// Run inside the app container. Only the schema created by this test is removed.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { execFileSync, spawn } = require("node:child_process");
const { once } = require("node:events");
const { createServer } = require("node:net");
const http = require("node:http");
const { setTimeout: delay } = require("node:timers/promises");
const { PrismaClient } = require("@prisma/client");

test("workspace identity, private document uploads and Office previews", async (t) => {
  const schema = "identity_test_" + randomUUID().replaceAll("-", "");
  const url = new URL(process.env.DATABASE_URL);
  url.searchParams.set("schema", schema);
  const env = {
    ...process.env,
    MFA_ENCRYPTION_KEY: require("node:crypto").randomBytes(32).toString("hex"),
    DATABASE_URL: url.href,
    S3_BUCKET: schema.replaceAll("_", "-"),
    S3_PUBLIC_ENDPOINT: process.env.S3_ENDPOINT,
    COOKIE_SECURE: "false",
    HOST: "127.0.0.1",
  };
  const db = new PrismaClient({ datasourceUrl: url.href });
  const portProbe = createServer().listen(0, env.HOST);
  await once(portProbe, "listening");
  const port = portProbe.address().port;
  await new Promise((resolve) => portProbe.close(resolve));
  const origin = "http://127.0.0.1:" + port;
  let server;
  async function stop() {
    if (server && server.exitCode === null && server.signalCode === null) {
      const stopped = once(server, "exit");
      server.kill();
      await stopped;
    }
  }
  t.after(async () => {
    await stop();
    try {
      await db.$executeRawUnsafe(
        'DROP SCHEMA IF EXISTS "' + schema + '" CASCADE',
      );
    } finally {
      await db.$disconnect();
    }
  });
  // Exercise the upgrade from populated room requests before testing the HTTP flow.
  const fs = require("node:fs");
  const { join, basename } = require("node:path");
  const prior = fs.mkdtempSync(
    join(require("node:os").tmpdir(), "folio-migration-"),
  );
  t.after(() => fs.rmSync(prior, { recursive: true, force: true }));
  fs.cpSync("prisma", prior, {
    recursive: true,
    filter: (path) =>
      !/^\d{14}_/.test(basename(path)) ||
      basename(path) < "20261229120000_workspace_requests",
  });
  const deploy = (file) =>
    execFileSync(
      "./node_modules/.bin/prisma",
      ["migrate", "deploy", "--schema", file],
      { env, stdio: "pipe" },
    );
  deploy(join(prior, "schema.prisma"));
  const legacyWorkspace = await db.workspace.create({
    data: { name: "Migration fixture" },
  });
  const legacyRoom = await db.clientRoom.create({
    data: { workspaceId: legacyWorkspace.id, name: "Legacy room" },
  });
  const legacyGrant = await db.roomRecipient.create({
    data: { roomId: legacyRoom.id, email: "existing@example.test" },
  });
  const oldId = randomUUID(),
    removedId = randomUUID();
  for (const [id, grant] of [
    [oldId, legacyGrant.grantId],
    [removedId, randomUUID()],
  ]) {
    await db.$executeRaw`INSERT INTO "DocumentRequest" (id,"workspaceId","roomId","grantId",email,title,status)
      VALUES (${id}::uuid,${legacyWorkspace.id}::uuid,${legacyRoom.id}::uuid,${grant}::uuid,${legacyGrant.email},'Original checklist','COMPLETED')`;
  }
  const legacyItem = await db.requestItem.create({
    data: {
      workspaceId: legacyWorkspace.id,
      requestId: oldId,
      label: "Signed PDF",
      position: 0,
    },
  });
  const legacyFile = await db.document.create({
    data: {
      workspaceId: legacyWorkspace.id,
      requestItemId: legacyItem.id,
      name: "Signed PDF",
      filename: "signed.pdf",
      format: "pdf",
      size: 123,
      status: "READY",
      review: "APPROVED",
    },
  });
  deploy("prisma/schema.prisma");
  const migrated = await db.documentRequest.findUniqueOrThrow({
    where: { id: oldId },
    include: { items: { include: { documents: true } } },
  });
  assert.equal(migrated.roomId, legacyRoom.id);
  assert.equal(migrated.grantId, legacyGrant.grantId);
  assert.equal(migrated.accessRevokedAt, null);
  assert.ok(migrated.publicToken);
  assert.equal(migrated.items[0].documents[0].id, legacyFile.id);
  assert.equal(migrated.items[0].documents[0].review, "APPROVED");
  assert.ok(
    (await db.documentRequest.findUniqueOrThrow({ where: { id: removedId } }))
      .accessRevokedAt,
  );
  await db.document.delete({ where: { id: legacyFile.id } });
  await db.workspace.delete({ where: { id: legacyWorkspace.id } });
  // Capture provider requests on loopback; the child process never uses a real sending key.
  const messages = [];
  const viewerMessages = [];
  const sharedDocumentEmails = [];
  const roomMessages = [];
  const requestVerifications = [];
  const capture = http
    .createServer(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      const message = JSON.parse(body);
      if (message.to.includes("rejected-room@example.test"))
        return res.writeHead(403, { "Content-Type": "application/json" }).end(
          JSON.stringify({
            message:
              "You can only send testing emails to your own email address.",
          }),
        );

      (message.subject === "Verify your email to open a document request"
        ? requestVerifications
        : message.subject === "A document was shared with you"
          ? sharedDocumentEmails
          : message.subject === "Verify your email to open a document"
            ? viewerMessages
            : message.subject === "Your private room invitation"
              ? roomMessages
              : messages
      ).push(message);
      res
        .writeHead(200, { "Content-Type": "application/json" })
        .end('{"id":"test-message"}');
    })
    .listen(0, "127.0.0.1");
  await once(capture, "listening");
  t.after(() => new Promise((resolve) => capture.close(resolve)));
  const mockUrl = "http://127.0.0.1:" + capture.address().port;
  const mockModule =
    "const original=globalThis.fetch;globalThis.fetch=(url,opts)=>original(url==='https://api.resend.com/emails'?" +
    JSON.stringify(mockUrl) +
    ":url,opts);";
  env.RESEND_API_KEY = "test-only";
  env.PUBLIC_APP_URL = origin;
  env.EMAIL_FROM = "onboarding@resend.dev";
  async function start() {
    server = spawn(
      process.execPath,
      [
        "--import",
        "data:text/javascript," + encodeURIComponent(mockModule),
        "dist/main.js",
      ],
      {
        env: { ...env, PORT: String(port) },
        stdio: ["ignore", "ignore", "inherit"],
      },
    );
    for (let i = 0; i < 100; i++) {
      if (server.exitCode !== null) throw Error("Test server stopped");
      if (
        await fetch(origin + "/login")
          .then((r) => r.ok)
          .catch(() => false)
      )
        return;
      await delay(100);
    }
    throw Error("Test server failed to start");
  }
  function request(
    path,
    { method = "GET", cookie = "", body, headers = {} } = {},
  ) {
    return fetch(origin + path, {
      method,
      headers: { Origin: origin, Cookie: cookie, ...headers },
      redirect: "manual",
      body: body ? new URLSearchParams(body) : undefined,
    });
  }
  const password = randomUUID();
  async function register(name) {
    const email = name + "@example.test";
    const res = await request("/register", {
      method: "POST",
      body: { name, email, password },
    });
    assert.equal(res.status, 303);
    const header = res.headers.get("set-cookie");
    assert.match(header, /HttpOnly/i);
    const workspace = new URL(res.headers.get("location"), origin).pathname;
    assert.match(workspace, /^\/app\/[a-f0-9-]{36}$/);
    return { workspace, cookie: header.split(";")[0], email };
  }
  await start();
  for (const [path, fields, message] of [
    ["/login", { email: "invalid", password }, "Enter a valid email address."],
    [
      "/register",
      { name: "  ", email: "test@example.test", password },
      "Enter a valid name.",
    ],
    [
      "/register",
      {
        name: "Example",
        email: "test@example.test",
        password: "x".repeat(129),
      },
      "Use a password between 12 and 128 characters.",
    ],
  ]) {
    const invalid = await request(path, { method: "POST", body: fields });
    assert.equal(invalid.status, 400);
    assert.match(invalid.headers.get("content-type"), /text\/html/);
    const html = await invalid.text();
    assert.ok(html.includes(message));
    assert.ok(html.includes('action="' + path + '"'));
  }
  const alice = await register("Alice"),
    bob = await register("Bob");
  assert.equal(messages.length, 2);
  assert.deepEqual(messages[0].to, [alice.email.toLowerCase()]);
  const link = new URL(messages[0].text.split("\n").at(-1));
  assert.equal(link.origin, origin);
  assert.match(messages[0].html, /Verify your email address/);
  assert.deepEqual(
    [...messages[0].html.matchAll(/href="([^"]+)"/g)].map((match) => match[1]),
    [link.href, link.href],
  );
  assert.equal((await request(link.pathname + link.search)).status, 200);
  const account = () =>
    db.user.findUniqueOrThrow({ where: { email: alice.email.toLowerCase() } });
  assert.equal((await account()).emailVerifiedAt, null);
  const confirm = () =>
    request("/verify-email", {
      method: "POST",
      body: { token: link.searchParams.get("token") },
    });
  assert.equal((await confirm()).status, 200);
  assert.ok((await account()).emailVerifiedAt);
  assert.equal((await confirm()).status, 400);
  const bobToken = new URL(
    messages[1].text.split("\n").at(-1),
  ).searchParams.get("token");
  await db.user.update({
    where: { email: bob.email.toLowerCase() },
    data: { verificationIssuedAt: new Date(0) },
  });
  assert.equal(
    (
      await request("/verify-email", {
        method: "POST",
        body: { token: bobToken },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await request("/verify-email/resend", {
        method: "POST",
        cookie: bob.cookie,
      })
    ).status,
    303,
  );
  assert.equal(messages.length, 3);
  assert.equal(
    (
      await request("/verify-email", {
        method: "POST",
        body: { token: bobToken },
      })
    ).status,
    400,
  );
  const newestBobToken = new URL(
    messages[2].text.split("\n").at(-1),
  ).searchParams.get("token");
  await request("/verify-email/resend", { method: "POST", cookie: bob.cookie });
  assert.equal(messages.length, 3);
  const confirmEmail = (token) =>
    request("/verify-email", { method: "POST", body: { token } });
  assert.equal((await confirmEmail(newestBobToken)).status, 200);
  const newEmail = "bob-updated@example.test";
  const profileChange = (email, currentPassword) =>
    request(bob.workspace + "/settings", {
      method: "PATCH",
      cookie: bob.cookie,
      body: { name: "Bob", email, currentPassword },
    });
  assert.equal((await profileChange(newEmail, "wrong")).status, 400);
  assert.equal((await profileChange(alice.email, password)).status, 409);
  assert.equal((await profileChange(newEmail, password)).status, 200);
  assert.equal(messages.length, 4);
  const changeMessage = messages.at(-1);
  assert.deepEqual(changeMessage.to, [newEmail]);
  assert.match(changeMessage.subject, /new Folio email/);
  const confirmLink = new URL(changeMessage.text.split("\n").at(-1));
  assert.equal(
    (await request(confirmLink.pathname + confirmLink.search)).status,
    200,
  );
  const pending = await db.user.findUniqueOrThrow({
    where: { email: bob.email.toLowerCase() },
  });
  assert.equal(pending.pendingEmail, newEmail);
  assert.ok(pending.emailVerifiedAt);
  assert.match(
    await (
      await request(bob.workspace + "/settings", { cookie: bob.cookie })
    ).text(),
    /Resend confirmation email/,
  );
  const tryLogin = (email) =>
    request("/login", { method: "POST", body: { email, password } });
  assert.equal((await tryLogin(bob.email)).status, 303);
  assert.equal((await tryLogin(newEmail)).status, 401);
  const resendChange = () =>
    request("/verify-email/resend", { method: "POST", cookie: bob.cookie });
  await resendChange();
  assert.equal(messages.length, 4);
  await db.user.update({
    where: { id: pending.id },
    data: { verificationIssuedAt: new Date(0) },
  });
  const stale = confirmLink.searchParams.get("token");
  assert.equal((await confirmEmail(stale)).status, 400);
  await resendChange();
  assert.equal(messages.length, 5);
  assert.deepEqual(messages.at(-1).to, [newEmail]);
  const freshToken = new URL(
    messages.at(-1).text.split("\n").at(-1),
  ).searchParams.get("token");
  assert.equal((await confirmEmail(stale)).status, 400);
  await request("/forgot-password", {
    method: "POST",
    body: { email: bob.email },
  });
  for (let i = 0; i < 100 && messages.length < 6; i++) await delay(25);
  assert.equal(messages.length, 6);
  assert.deepEqual(messages.at(-1).to, [bob.email.toLowerCase()]);
  const oldRecovery = new URL(messages.at(-1).text.split("\n").at(-1));
  assert.equal(
    (await request(oldRecovery.pathname + oldRecovery.search)).status,
    200,
  );
  assert.equal((await confirmEmail(freshToken)).status, 200);
  assert.equal(
    (await request(oldRecovery.pathname + oldRecovery.search)).status,
    400,
  );
  assert.equal((await confirmEmail(freshToken)).status, 400);
  assert.equal((await tryLogin(bob.email)).status, 401);
  assert.equal((await tryLogin(newEmail)).status, 303);
  const updated = await db.user.findUniqueOrThrow({
    where: { id: pending.id },
  });
  assert.equal(updated.pendingEmail, null);
  assert.equal(updated.email, newEmail);
  assert.ok(updated.emailVerifiedAt);
  bob.email = newEmail;
  assert.notEqual(alice.workspace, bob.workspace);
  const own = (path, options = {}) =>
    request(alice.workspace + path, { cookie: alice.cookie, ...options });
  assert.equal(
    (
      await request("/register", {
        method: "POST",
        body: { name: "Alice", email: alice.email.toUpperCase(), password },
      })
    ).status,
    409,
  );
  assert.equal(await db.workspace.count(), 2);
  assert.equal(
    (
      await request("/login", {
        method: "POST",
        body: { email: alice.email, password: "incorrect" },
      })
    ).status,
    401,
  );
  for (const path of [
    "",
    "/documents",
    "/links",
    "/analytics",
    "/settings",
    "/settings/members",
    "/settings/billing",
  ])
    assert.equal((await own(path)).status, 200, path);
  assert.equal(
    (await request(alice.workspace)).headers.get("location"),
    "/login",
  );
  assert.equal(
    (await request(alice.workspace, { cookie: bob.cookie })).status,
    404,
  );
  assert.equal(
    (
      await request(alice.workspace + "/documents/uploads", {
        cookie: bob.cookie,
        method: "POST",
        body: { name: "Other" },
        headers: { "HX-Request": "true" },
      })
    ).status,
    404,
  );
  const prefix = alice.workspace + "/documents/";
  const workspaceId = alice.workspace.split("/").at(-1);
  const otherWorkspaceId = bob.workspace.split("/").at(-1);
  const quotaDoc = {
    workspaceId,
    uploadedBy: (await account()).id,
    name: "quota fixture",
    filename: "fixture.pdf",
    format: "pdf",
    size: 1,
    status: "READY",
  };
  const reserve = (size, who = alice) =>
    fetch(origin + who.workspace + "/documents/uploads", {
      method: "POST",
      headers: {
        Origin: origin,
        Cookie: who.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ filename: "quota.pdf", size }),
    });
  const quotaError = async (response, resource) => {
    assert.equal(response.status, 409);
    const error = await response.json();
    assert.equal(error.code, "QUOTA_EXCEEDED");
    assert.equal(error.resource, resource);
  };
  await quotaError(await reserve(25 * 1024 ** 2 + 1), "fileSize");
  await db.document.createMany({
    data: Array.from({ length: 49 }, () => quotaDoc),
  });
  const staleUpload = await db.document.create({
    data: {
      ...quotaDoc,
      status: "UPLOADING",
      createdAt: new Date(Date.now() - 11 * 60_000),
    },
  });
  assert.ok(
    [404, 409].includes(
      (
        await own("/documents/" + staleUpload.id + "/complete", {
          method: "POST",
        })
      ).status,
    ),
  );
  const lastSlot = await Promise.all([reserve(1), reserve(1)]);
  assert.deepEqual(lastSlot.map((r) => r.status).sort(), [201, 409]);
  await quotaError(
    lastSlot.find((r) => r.status === 409),
    "documents",
  );
  assert.equal((await reserve(1, bob)).status, 201);
  await db.document.deleteMany({ where: { workspaceId } });
  // Seed an existing retained original at the storage limit after a downgrade.
  const retained = await db.document.create({
    data: { ...quotaDoc, size: 1024 ** 3 - 1 },
  });
  assert.equal((await reserve(1)).status, 201);
  await quotaError(await reserve(1), "storage");
  assert.equal(
    (await own("/documents/" + retained.id, { method: "DELETE" })).status,
    200,
  );
  await quotaError(await reserve(1), "storage");
  await db.document.update({
    where: { id: retained.id },
    data: { leaseUntil: new Date(0) },
  });
  for (
    let i = 0;
    i < 80 && (await db.document.count({ where: { id: retained.id } }));
    i++
  )
    await delay(100);
  assert.equal((await reserve(25 * 1024 ** 2)).status, 201);
  await db.document.deleteMany({ where: { workspaceId } });
  await db.document.deleteMany({ where: { workspaceId: otherWorkspaceId } });
  const inputPDF = require("node:fs").readFileSync("samples/proposal.pdf");
  const {
    S3Client,
    ListObjectsV2Command,
    DeleteObjectsCommand,
    DeleteBucketCommand,
  } = require("@aws-sdk/client-s3");
  const storage = new S3Client({
    region: env.S3_REGION,
    endpoint: env.S3_ENDPOINT,
    forcePathStyle: true,
    credentials: {
      accessKeyId: env.S3_ACCESS_KEY,
      secretAccessKey: env.S3_SECRET_KEY,
    },
  });
  t.after(async () => {
    const Bucket = env.S3_BUCKET;
    const listed = await storage.send(new ListObjectsV2Command({ Bucket }));
    if (listed.Contents?.length)
      await storage.send(
        new DeleteObjectsCommand({
          Bucket,
          Delete: { Objects: listed.Contents.map(({ Key }) => ({ Key })) },
        }),
      );
    await storage.send(new DeleteBucketCommand({ Bucket }));
    storage.destroy();
  });
  const folderResponse = await own("/folders", {
    method: "POST",
    body: { name: "Proposals" },
  });
  assert.equal(folderResponse.status, 200);
  const folder = await db.folder.findFirstOrThrow({
    where: { workspaceId: alice.workspace.split("/").at(-1) },
  });
  async function uploadFile(filename, bytes, expected) {
    const start = await fetch(origin + prefix + "uploads", {
      method: "POST",
      headers: {
        Origin: origin,
        Cookie: alice.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ filename, size: bytes.length, folder: folder.id }),
    });
    if (expected === "unsupported") {
      assert.equal(start.status, 400);
      return;
    }
    assert.equal(start.status, 201);
    const { id, upload } = await start.json();
    const data = new FormData();
    for (const [key, value] of Object.entries(upload.fields))
      data.append(key, value);
    data.append("file", new Blob([bytes]), filename);
    const sent = await fetch(upload.url, { method: "POST", body: data });
    assert.ok(sent.ok, "signed upload: " + sent.status);
    const path = prefix + id;
    assert.equal(
      (
        await request(path + "/complete", {
          cookie: alice.cookie,
          method: "POST",
        })
      ).status,
      200,
    );
    let document;
    for (let i = 0; i < 400; i++) {
      document = await db.document.findUniqueOrThrow({ where: { id } });
      if (document.status !== "PROCESSING") break;
      await delay(200);
    }
    assert.equal(document.status, expected, filename);
    const content = await request(path + "/content", { cookie: alice.cookie });
    assert.equal(content.status, expected === "READY" ? 200 : 404);
    if (expected === "READY") {
      assert.ok(document.pages > 0);
      assert.equal(
        Buffer.from(await content.arrayBuffer())
          .subarray(0, 5)
          .toString(),
        "%PDF-",
      );
      assert.equal(
        (await request(path + "/preview", { cookie: alice.cookie })).status,
        200,
      );
    }
    return path;
  }
  const doc = await uploadFile("Private proposal.pdf", inputPDF, "READY");
  for (const [ext, encoded] of Object.entries(globalThis.officeFixtures ?? {}))
    await uploadFile(
      "Office fixture." + ext,
      Buffer.from(encoded, "base64"),
      "READY",
    );
  await uploadFile("Invalid.docx", inputPDF, "FAILED");
  await uploadFile("Unsupported.xlsx", inputPDF, "unsupported");
  assert.ok(doc.startsWith(alice.workspace + "/documents/"));
  assert.equal(
    (
      await request(doc.replace(alice.workspace, bob.workspace), {
        cookie: bob.cookie,
      })
    ).status,
    404,
  );
  const roomsPath = alice.workspace + "/rooms";
  const roomPost = (path, body = {}) =>
    request(path, { method: "POST", cookie: alice.cookie, body });
  const emptyRooms = await (
    await request(roomsPath, { cookie: alice.cookie })
  ).text();
  assert.match(emptyRooms, /Create your first client room/);
  assert.ok(emptyRooms.includes('hx-post="' + roomsPath + '"'));
  const createModal = await request(roomsPath + "/modals/create", {
    cookie: alice.cookie,
    headers: { "HX-Request": "true" },
  });
  assert.equal(createModal.status, 200);
  const createForm = await createModal.text();
  assert.match(createForm, /<dialog/);
  assert.ok(createForm.includes('hx-post="' + roomsPath + '"'));
  const createdRooms = await Promise.all([
    roomPost(roomsPath, { name: "Client review" }),
    roomPost(roomsPath, { name: "Client review" }),
  ]);
  assert.deepEqual(createdRooms.map((r) => r.status).sort(), [303, 409]);
  await quotaError(
    createdRooms.find((r) => r.status === 409),
    "rooms",
  );
  const roomPath = createdRooms
    .find((r) => r.status === 303)
    .headers.get("location");
  const roomId = roomPath.split("/").at(-1);
  const externalRoom = "/room/" + roomId;
  const documentId = doc.split("/").at(-1);
  const roomContent = externalRoom + "/documents/" + documentId + "/content";
  const beforeRoomDocs = await db.document.count({ where: { workspaceId } });
  const outside = await db.document.create({
    data: { ...quotaDoc, workspaceId: otherWorkspaceId },
  });
  assert.equal(
    (await roomPost(roomPath + "/documents", { documentId: outside.id }))
      .status,
    404,
  );
  await db.document.delete({ where: { id: outside.id } });
  for (let i = 0; i < 2; i++)
    assert.equal(
      (await roomPost(roomPath + "/documents", { documentId })).status,
      303,
    );
  assert.equal(await db.roomDocument.count({ where: { roomId } }), 1);
  assert.equal(
    await db.document.count({ where: { workspaceId } }),
    beforeRoomDocs,
  );
  assert.equal(
    (
      await request(roomPath.replace(alice.workspace, bob.workspace), {
        cookie: bob.cookie,
      })
    ).status,
    404,
  );
  assert.equal((await request(roomContent)).status, 403);
  assert.match(
    await (await request(roomPath, { cookie: alice.cookie })).text(),
    /Private proposal/,
  );
  const refusedInvitation = await roomPost(roomPath + "/invitations", {
    email: "rejected-room@example.test",
  });
  assert.equal(refusedInvitation.status, 503);
  assert.match(refusedInvitation.headers.get("content-type"), /text\/html/);
  const refusedPage = await refusedInvitation.text();
  assert.match(
    refusedPage,
    /use the email address associated with the Resend account/,
  );
  assert.match(refusedPage, /value="rejected-room@example.test"/);
  const roomEmail = "room-recipient@example.test";
  const enterRoom = async () => {
    assert.equal(
      (await roomPost(roomPath + "/invitations", { email: roomEmail })).status,
      303,
    );
    const invitation = roomMessages.at(-1);
    assert.deepEqual(invitation.to, [roomEmail]);
    const url = new URL(invitation.text.split("\n").at(-1));
    const landing = await request(url.pathname + url.search);
    assert.equal(landing.status, 200);
    assert.ok(!(await landing.text()).includes("Client review"));
    const redeem = () =>
      request(url.pathname, {
        method: "POST",
        body: { key: url.searchParams.get("key") },
      });
    const confirmed = await redeem();
    assert.equal(confirmed.status, 303);
    assert.equal((await redeem()).status, 403);
    return confirmed.headers.get("set-cookie").split(";")[0];
  };
  const initialVisitor = await enterRoom();
  assert.ok(
    roomMessages.at(-1).html.includes('href="' + origin + externalRoom + '"'),
  );
  await db.roomRecipient.update({
    where: { roomId_email: { roomId, email: roomEmail } },
    data: { sessionExpiresAt: new Date(0) },
  });
  const expiredPage = await request(externalRoom, { cookie: initialVisitor });
  assert.match(await expiredPage.text(), /Send verification link/);
  const renewRoom = (email) =>
    request(externalRoom + "/access", { method: "POST", body: { email } });
  const genericResponse = await (
    await renewRoom("uninvited@example.test")
  ).text();
  const previousMessages = roomMessages.length;
  assert.equal(await (await renewRoom(roomEmail)).text(), genericResponse);
  await renewRoom(roomEmail);
  for (let i = 0; i < 100 && roomMessages.length === previousMessages; i++)
    await delay(20);
  assert.equal(roomMessages.length, previousMessages + 1);
  const freshRoomUrl = new URL(roomMessages.at(-1).text.split("\n").at(-1));
  const redeemFresh = () =>
    request(freshRoomUrl.pathname, {
      method: "POST",
      body: { key: freshRoomUrl.searchParams.get("key") },
    });
  const verifiedAgain = await redeemFresh();
  assert.equal(verifiedAgain.status, 303);
  const roomVisitor = verifiedAgain.headers.get("set-cookie").split(";")[0];
  const deadline = (date) => roomPost(roomPath + "/access/end-date", { date });
  assert.equal((await deadline("2026-02-31")).status, 400);
  assert.equal(
    (await deadline(new Date().toISOString().slice(0, 10))).status,
    303,
  );

  assert.match(
    await (await request(externalRoom, { cookie: roomVisitor })).text(),
    /Private proposal/,
  );
  assert.equal(
    (await request(roomContent, { cookie: roomVisitor })).status,
    200,
  );
  assert.equal(
    (
      await request(externalRoom + "/documents/" + randomUUID() + "/content", {
        cookie: roomVisitor,
      })
    ).status,
    404,
  );
  // Requests remain private even between verified recipients in the same room.
  const otherVisitorToken = require("node:crypto")
    .randomBytes(32)
    .toString("hex");
  const otherVisitorCookie = "folio_room=" + otherVisitorToken;
  await db.roomRecipient.create({
    data: {
      roomId,
      email: "observer@example.test",
      sessionDigest: require("node:crypto")
        .createHash("sha256")
        .update(otherVisitorToken)
        .digest("hex"),
      sessionExpiresAt: new Date(Date.now() + 600000),
    },
  });
  const requestsPath = roomPath + "/requests";
  const requestForm = {
    email: roomEmail,
    title: "Signed engagement",
    items: "Signed agreement\nCertificate",
    action: "draft",
    dueDate: "2027-01-30",
  };
  assert.equal((await roomPost(requestsPath, requestForm)).status, 303);
  const privateRequest = await db.documentRequest.findFirstOrThrow({
    where: { roomId, title: requestForm.title },
    include: { items: { orderBy: { position: "asc" } } },
  });
  const publicRequests = (cookie) =>
    request(externalRoom + "?tab=requests", { cookie }).then((r) => r.text());
  assert.ok(!(await publicRequests(roomVisitor)).includes(requestForm.title));
  assert.equal(
    (
      await roomPost(requestsPath + "/" + privateRequest.id + "/state", {
        action: "open",
      })
    ).status,
    303,
  );
  assert.ok((await publicRequests(roomVisitor)).includes(requestForm.title));
  assert.ok(
    !(await publicRequests(otherVisitorCookie)).includes(requestForm.title),
  );
  assert.ok(
    (
      await (
        await request(roomPath + "?tab=requests", { cookie: alice.cookie })
      ).text()
    ).includes(requestForm.title),
  );
  const {
    RequestNoticesService,
  } = require("./dist/rooms/request-notices.service");
  const sentNotifications = [];
  const requestNotices = new RequestNoticesService(db, {
    sendRequestNotice: async (...args) => {
      sentNotifications.push(args);
      return true;
    },
  });
  await Promise.all([requestNotices.process(), requestNotices.process()]);
  assert.deepEqual(sentNotifications, [
    [roomEmail, privateRequest.publicToken, privateRequest.id, false],
  ]);
  await db.documentRequest.update({
    where: { id: privateRequest.id },
    data: { openingNoticeAt: new Date(0), dueDate: new Date(0) },
  });
  await Promise.all([requestNotices.process(), requestNotices.process()]);
  assert.deepEqual(sentNotifications.slice(1), [
    [roomEmail, privateRequest.publicToken, privateRequest.id, true],
  ]);
  const itemPath = externalRoom + "/items/" + privateRequest.items[0].id;
  const startSubmission = (cookie, filename, target = itemPath) =>
    fetch(origin + target + "/uploads", {
      method: "POST",
      headers: {
        Origin: origin,
        Cookie: cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ filename, size: inputPDF.length }),
    });
  assert.equal(
    (await startSubmission(otherVisitorCookie, "hidden.pdf")).status,
    404,
  );
  assert.equal((await startSubmission(roomVisitor, "bad.doc")).status, 400);
  const originals = await db.document.count({ where: { workspaceId } });
  const submitPdf = async (
    target = itemPath,
    recipientCookie = roomVisitor,
  ) => {
    const reserved = await startSubmission(
      recipientCookie,
      "contract.pdf",
      target,
    );
    assert.equal(reserved.status, 201);
    const { id, upload } = await reserved.json();
    const data = new FormData();
    for (const [key, value] of Object.entries(upload.fields))
      data.append(key, value);
    data.append("file", new Blob([inputPDF]), "contract.pdf");
    assert.ok((await fetch(upload.url, { method: "POST", body: data })).ok);
    assert.equal(
      (
        await request(target + "/" + id + "/complete", {
          method: "POST",
          cookie: otherVisitorCookie,
        })
      ).status,
      recipientCookie === roomVisitor ? 404 : 403,
    );
    assert.equal(
      (
        await request(target + "/" + id + "/complete", {
          method: "POST",
          cookie: recipientCookie,
        })
      ).status,
      200,
    );
    for (
      let i = 0;
      i < 100 &&
      (await db.document.findUniqueOrThrow({ where: { id } })).status ===
        "PROCESSING";
      i++
    )
      await delay(100);
    return id;
  };
  const firstSubmission = await submitPdf();
  const submissionContent = "/submissions/" + firstSubmission + "/content";
  assert.equal(
    (await request(roomPath + submissionContent, { cookie: alice.cookie }))
      .status,
    200,
  );
  assert.equal(
    (await request(externalRoom + submissionContent, { cookie: roomVisitor }))
      .status,
    200,
  );
  assert.equal(
    (
      await request(externalRoom + submissionContent, {
        cookie: otherVisitorCookie,
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await request(
        alice.workspace + "/documents/" + firstSubmission + "/content",
        { cookie: alice.cookie },
      )
    ).status,
    404,
  );
  assert.equal(
    (await roomPost(roomPath + "/documents", { documentId: firstSubmission }))
      .status,
    404,
  );
  assert.equal((await startSubmission(roomVisitor, "again.pdf")).status, 409);
  assert.equal(
    (
      await roomPost(roomPath + "/submissions/" + firstSubmission + "/review", {
        action: "reject",
        note: "Please sign page two.",
      })
    ).status,
    303,
  );
  assert.ok(
    (await publicRequests(roomVisitor)).includes("Please sign page two."),
  );
  const revisedSubmission = await submitPdf();
  assert.equal(
    (
      await roomPost(
        roomPath + "/submissions/" + revisedSubmission + "/review",
        { action: "approve" },
      )
    ).status,
    303,
  );
  assert.equal(
    (
      await db.documentRequest.findUniqueOrThrow({
        where: { id: privateRequest.id },
      })
    ).status,
    "OPEN",
  );
  const checklist = await publicRequests(roomVisitor);
  assert.match(checklist, /Approved/);
  assert.match(checklist, /Pending/);
  const certificate = await submitPdf(
    externalRoom + "/items/" + privateRequest.items[1].id,
  );
  assert.equal(
    (
      await roomPost(roomPath + "/submissions/" + certificate + "/review", {
        action: "approve",
      })
    ).status,
    303,
  );
  assert.equal(
    (
      await db.documentRequest.findUniqueOrThrow({
        where: { id: privateRequest.id },
      })
    ).status,
    "COMPLETED",
  );
  assert.equal(
    await db.document.count({ where: { workspaceId } }),
    originals + 3,
  );
  const collection = alice.workspace + "/requests";
  const standaloneForm = {
    ...requestForm,
    title: "April invoice",
    items: "Invoice PDF",
    email: "accounting@example.test",
    action: "open",
  };
  const createdRequest = await roomPost(collection, standaloneForm);
  assert.equal(createdRequest.status, 303);
  const standalone = await db.documentRequest.findFirstOrThrow({
    where: { workspaceId, roomId: null },
    include: { items: true },
  });
  const direct = "/request/" + standalone.publicToken;
  const staffPage = createdRequest.headers.get("location");
  assert.ok(
    (
      await (await request(staffPage, { cookie: alice.cookie })).text()
    ).includes(direct),
  );
  assert.equal(
    (
      await request(bob.workspace + "/requests/" + standalone.id, {
        cookie: bob.cookie,
      })
    ).status,
    404,
  );
  const forwarded = await request(direct, { cookie: roomVisitor });
  assert.equal(forwarded.status, 403);
  assert.ok(!(await forwarded.text()).includes(standalone.title));
  const askVerification = (email) =>
    request(direct + "/access", { method: "POST", body: { email } });
  const wrongAddress = await (
    await askVerification("observer@example.test")
  ).text();
  assert.equal(requestVerifications.length, 0);
  assert.equal(
    await (await askVerification(standalone.email)).text(),
    wrongAddress,
  );
  for (let i = 0; i < 100 && !requestVerifications.length; i++) await delay(20);
  const verifyUrl = new URL(requestVerifications[0].text.split("\n").at(-1));
  assert.equal(verifyUrl.pathname, direct + "/access/verify");
  const confirmRequest = () =>
    request(verifyUrl.pathname, {
      method: "POST",
      body: { key: verifyUrl.searchParams.get("key") },
    });
  const accessReply = await confirmRequest();
  assert.equal(accessReply.status, 303);
  const scopedCookie = accessReply.headers.get("set-cookie").split(";")[0];
  assert.equal((await confirmRequest()).status, 403);
  assert.ok(
    (await (await request(direct, { cookie: scopedCookie })).text()).includes(
      standalone.title,
    ),
  );
  assert.equal(
    (
      await request("/request/" + privateRequest.publicToken, {
        cookie: scopedCookie,
      })
    ).status,
    403,
  );
  const directItem = direct + "/items/" + standalone.items[0].id;
  const directDoc = await submitPdf(directItem, scopedCookie);
  const submittedFile = "/submissions/" + directDoc + "/content";
  assert.equal(
    (await request(collection + submittedFile, { cookie: alice.cookie }))
      .status,
    200,
  );
  assert.equal(
    (await request(direct + submittedFile, { cookie: roomVisitor })).status,
    403,
  );
  assert.equal(
    (
      await roomPost(collection + "/submissions/" + directDoc + "/review", {
        action: "approve",
      })
    ).status,
    303,
  );
  assert.match(
    await (await request(direct, { cookie: scopedCookie })).text(),
    /Approved/,
  );
  assert.equal(
    (await startSubmission(scopedCookie, "again.pdf", directItem)).status,
    404,
  );
  await db.documentRequest.update({
    where: { id: standalone.id },
    data: { sessionExpiresAt: new Date(0) },
  });
  assert.equal(
    (await request(direct + submittedFile, { cookie: scopedCookie })).status,
    404,
  );

  for (let n = 0; n < 2; n++)
    assert.equal(
      (await roomPost(requestsPath, { ...requestForm, action: "open" })).status,
      303,
    );
  const lastRequestSlot = await Promise.all([
    roomPost(collection, standaloneForm),
    roomPost(requestsPath, { ...requestForm, action: "open" }),
  ]);
  assert.deepEqual(lastRequestSlot.map((r) => r.status).sort(), [303, 409]);
  await quotaError(
    await roomPost(requestsPath, { ...requestForm, action: "open" }),
    "requests",
  );
  await roomPost(roomPath + "/documents/" + documentId + "/remove");
  assert.equal(
    (await request(roomContent, { cookie: roomVisitor })).status,
    404,
  );
  await roomPost(roomPath + "/documents", { documentId });
  await roomPost(roomPath + "/access/revoke", { email: roomEmail });
  assert.equal(
    (await request(externalRoom, { cookie: roomVisitor })).status,
    403,
  );
  const renewed = await enterRoom();
  const messageCount = roomMessages.length;
  await renewRoom(roomEmail);
  for (let i = 0; i < 100 && roomMessages.length === messageCount; i++)
    await delay(20);
  assert.equal(roomMessages.length, messageCount + 1);
  const pendingRoomKey = new URL(
    roomMessages.at(-1).text.split("\n").at(-1),
  ).searchParams.get("key");
  assert.equal((await deadline("2000-01-01")).status, 303);
  assert.equal((await request(roomContent, { cookie: renewed })).status, 404);
  assert.equal(await (await renewRoom(roomEmail)).text(), genericResponse);
  assert.equal(
    (
      await request(externalRoom + "/access/verify", {
        method: "POST",
        body: { key: pendingRoomKey },
      })
    ).status,
    403,
  );
  assert.equal((await deadline("")).status, 303);
  assert.equal((await request(roomContent, { cookie: renewed })).status, 200);
  assert.equal(
    (
      await roomPost(requestsPath, {
        ...requestForm,
        title: "Awaiting archive",
        action: "open",
      })
    ).status,
    303,
  );
  const archivedAssignment = await db.documentRequest.findFirstOrThrow({
    where: { roomId, title: "Awaiting archive" },
  });
  const archiveVerify =
    "/request/" + archivedAssignment.publicToken + "/access";
  await request(archiveVerify, { method: "POST", body: { email: roomEmail } });
  for (let i = 0; i < 100 && requestVerifications.length < 2; i++)
    await delay(20);
  const archiveKey = new URL(
    requestVerifications.at(-1).text.split("\n").at(-1),
  ).searchParams.get("key");
  assert.equal((await roomPost(roomPath + "/archive")).status, 303);
  assert.equal((await request(roomContent, { cookie: renewed })).status, 404);
  assert.equal(
    (
      await request(archiveVerify + "/verify", {
        method: "POST",
        body: { key: archiveKey },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await db.documentRequest.findUniqueOrThrow({
        where: { id: archivedAssignment.id },
      })
    ).status,
    "OPEN",
  );
  assert.equal(
    (
      await roomPost(requestsPath + "/" + archivedAssignment.id + "/state", {
        action: "cancel",
      })
    ).status,
    303,
  );
  assert.equal(
    (
      await db.documentRequest.findUniqueOrThrow({
        where: { id: archivedAssignment.id },
      })
    ).status,
    "CANCELED",
  );
  const nextRoom = await request(roomsPath, {
    method: "POST",
    cookie: alice.cookie,
    body: { name: "Next room" },
    headers: { "HX-Request": "true" },
  });
  assert.equal(nextRoom.status, 200);
  const nextRoomPage = await request(nextRoom.headers.get("HX-Redirect"), {
    cookie: alice.cookie,
  });
  assert.equal(nextRoomPage.status, 200);
  assert.match(
    await nextRoomPage.text(),
    /Add a document, then invite your client by email/,
  );
  const linkResponse = await request(doc + "/links", {
    method: "POST",
    cookie: alice.cookie,
    body: { name: "Review", download: "on" },
  });
  assert.equal(linkResponse.status, 200);
  const linksHtml = await (await own("/links")).text();
  const tokenPath = linksHtml.match(/href="(\/view\/[a-f0-9-]+)"/)?.[1];
  assert.ok(tokenPath);
  const viewer = await request(tokenPath);
  assert.equal(viewer.status, 200);
  const grant = viewer.headers.get("set-cookie").split(";")[0];
  assert.equal(
    (await request(tokenPath + "/content", { cookie: grant })).status,
    200,
  );

  const shared = await db.shareLink.findUniqueOrThrow({
    where: { token: tokenPath.split("/").at(-1) },
  });
  const editPath = "/links/" + shared.id;
  const sharePage = editPath + "/share";
  assert.ok(
    linkResponse.headers
      .get("HX-Redirect")
      .startsWith(alice.workspace + sharePage + "?"),
  );
  const sharingOptions = await (await own(sharePage)).text();
  assert.ok(sharingOptions.includes('value="' + origin + tokenPath + '"'));
  assert.ok(
    sharingOptions.includes(
      "https://wa.me/?text=" +
        encodeURIComponent("Here is the document link: " + origin + tokenPath),
    ),
  );
  assert.equal(
    (await request(bob.workspace + sharePage, { cookie: bob.cookie })).status,
    404,
  );
  const emailDocument = (email) =>
    own(editPath + "/email", { method: "POST", body: { email } });
  assert.equal((await emailDocument("client@example.test")).status, 200);
  assert.deepEqual(sharedDocumentEmails[0].to, ["client@example.test"]);
  assert.ok(sharedDocumentEmails[0].text.endsWith(origin + tokenPath));
  const auditWhere = { workspaceId, targetId: shared.id };
  const createdEvent = await db.auditEvent.findFirstOrThrow({
    where: auditWhere,
  });
  assert.equal(createdEvent.action, "SHARE_LINK_CREATED");
  assert.equal(createdEvent.actorId, (await account()).id);
  assert.equal(
    (await request(alice.workspace + "/settings/audit", { cookie: bob.cookie }))
      .status,
    404,
  );
  assert.equal((await own("/settings/audit?before=invalid")).status, 400);
  for (const path of [
    "/modals/upload",
    "/modals/folder",
    "/modals/rename?doc=" + shared.documentId,
    "/modals/share?doc=" + shared.documentId,
    "/modals/revoke?link=" + shared.id,
    editPath + "/edit",
  ]) {
    const modal = await own(path, { headers: { "HX-Request": "true" } });
    assert.equal(modal.status, 200, path);
    assert.match(await modal.text(), /<dialog/);
    assert.equal(
      (await request(alice.workspace + path, { cookie: bob.cookie })).status,
      404,
      path,
    );
  }
  const changeLink = (body) => own(editPath, { method: "PATCH", body });
  const access = (body) =>
    request(tokenPath + "/access", { method: "POST", body });
  assert.equal((await request(tokenPath + "/content")).status, 403);
  assert.equal(
    (
      await request(bob.workspace + editPath, {
        cookie: bob.cookie,
        method: "PATCH",
        body: { name: "Other" },
      })
    ).status,
    404,
  );
  const restricted = {
    name: "Verified review",
    audience: "restricted",
    allowedEmails: " ANA@example.test, ana@example.test\n second@example.test",
    download: "on",
    protect: "on",
    password: "Client passphrase",
  };
  assert.equal(
    (await changeLink({ ...restricted, allowedEmails: "" })).status,
    400,
  );
  assert.equal(await db.auditEvent.count({ where: auditWhere }), 1);
  assert.equal((await changeLink(restricted)).status, 200);
  assert.equal((await emailDocument("outside@example.test")).status, 400);
  assert.equal(sharedDocumentEmails.length, 1);
  const updatedEvent = await db.auditEvent.findFirstOrThrow({
    where: { ...auditWhere, action: "SHARE_LINK_UPDATED" },
  });
  assert.ok(updatedEvent.changedFields.includes("Authorized recipients"));
  assert.ok(updatedEvent.changedFields.includes("Passphrase"));
  const auditPage = await (await own("/settings/audit")).text();
  assert.match(auditPage, /Link updated/);
  for (const secret of [shared.token, restricted.password, "ana@example.test"])
    assert.ok(!auditPage.includes(secret));
  assert.ok(
    !(
      await (
        await request(bob.workspace + "/settings/audit", { cookie: bob.cookie })
      ).text()
    ).includes(shared.id),
  );
  const publicPage = await request(tokenPath);
  assert.equal(publicPage.headers.get("set-cookie"), null);
  assert.ok(!(await publicPage.text()).includes("ana@example.test"));
  const ask = (email) => access({ email, password: restricted.password });
  const denied = await ask("unlisted@example.test");
  const sent = await ask("Ana@Example.Test");
  assert.equal(sent.status, 200);
  assert.equal(sent.headers.get("set-cookie"), null);
  assert.equal(await denied.text(), await sent.text());
  assert.equal((await ask("ana@example.test")).status, 200);
  async function verificationKey(index, email) {
    for (let i = 0; i < 100 && viewerMessages.length <= index; i++)
      await delay(25);
    assert.equal(viewerMessages.length, index + 1);
    const message = viewerMessages[index];
    assert.deepEqual(message.to, [email]);
    const url = new URL(message.text.split("\n").at(-1));
    assert.equal(url.origin, origin);
    assert.equal(url.pathname, tokenPath + "/access/verify");
    const landing = await request(url.pathname + url.search);
    assert.equal(landing.status, 200);
    assert.equal(landing.headers.get("set-cookie"), null);
    assert.match(await landing.text(), /Confirm and open document/);
    return url.searchParams.get("key");
  }
  const key = await verificationKey(0, "ana@example.test");
  const confirmViewer = (key) =>
    request(tokenPath + "/access/verify", { method: "POST", body: { key } });
  const outcomes = await Promise.all([confirmViewer(key), confirmViewer(key)]);
  assert.deepEqual(outcomes.map((r) => r.status).sort(), [303, 410]);
  const verifiedCookie = outcomes
    .find((r) => r.status === 303)
    .headers.get("set-cookie")
    .split(";")[0];
  for (const path of ["/content", "/download"])
    assert.equal(
      (await request(tokenPath + path, { cookie: verifiedCookie })).status,
      200,
    );
  const verifiedSession = await request(tokenPath + "/sessions", {
    method: "POST",
    cookie: verifiedCookie,
  });
  assert.equal(verifiedSession.status, 201);
  const verifiedVisit = await db.analyticsVisit.findUniqueOrThrow({
    where: { id: (await verifiedSession.json()).id },
  });
  assert.equal(verifiedVisit.verifiedEmail, true);
  assert.equal(verifiedVisit.email, "ana@example.test");
  await ask("second@example.test");
  const expiredKey = await verificationKey(1, "second@example.test");
  await db.viewerChallenge.updateMany({
    where: { linkId: shared.id },
    data: { expiresAt: new Date(0) },
  });
  assert.equal((await confirmViewer(expiredKey)).status, 410);
  await ask("second@example.test");
  const pendingKey = await verificationKey(2, "second@example.test");
  assert.equal(
    (await changeLink({ ...restricted, allowedEmails: "third@example.test" }))
      .status,
    200,
  );
  assert.equal((await confirmViewer(pendingKey)).status, 410);
  for (const path of ["/content", "/download"])
    assert.equal(
      (await request(tokenPath + path, { cookie: verifiedCookie })).status,
      403,
    );
  assert.equal(
    (
      await changeLink({
        name: "Private review",
        audience: "collect",
        protect: "on",
        password: "Client passphrase",
        email: "on",
      })
    ).status,
    200,
  );
  assert.equal(
    (await request(tokenPath + "/content", { cookie: grant })).status,
    403,
  );
  const gate = await request(tokenPath);
  assert.equal(gate.headers.get("set-cookie"), null);
  assert.match(await gate.text(), /name="password"/);
  assert.equal(
    (await access({ email: "invalid", password: "Client passphrase" })).status,
    403,
  );
  assert.equal(
    (await access({ email: "guest@example.test", password: "wrong" })).status,
    403,
  );
  const approved = await access({
    email: "guest@example.test",
    password: "Client passphrase",
  });
  assert.equal(approved.status, 303);
  const cookie = approved.headers.get("set-cookie");
  assert.match(cookie, /HttpOnly/);
  assert.ok(cookie.includes("Path=" + tokenPath));
  const visitor = cookie.split(";")[0];
  assert.equal(
    (await request(tokenPath + "/download", { cookie: visitor })).status,
    403,
  );
  const requestId = randomUUID();
  const openVisit = (id) =>
    request(tokenPath + "/sessions", {
      body: { requestId: id },
      method: "POST",
      cookie: visitor,
    });
  const startVisit = await openVisit(requestId);
  assert.equal(startVisit.status, 201);
  const sessionId = (await startVisit.json()).id;
  assert.equal((await (await openVisit(requestId)).json()).id, sessionId);
  assert.notEqual((await (await openVisit(randomUUID())).json()).id, sessionId);
  const event = { eventId: randomUUID(), page: 1, startMs: 0, endMs: 1000 };
  const heartbeat = (events = [event]) =>
    fetch(origin + tokenPath + "/events", {
      method: "POST",
      headers: {
        Origin: origin,
        Cookie: visitor,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ id: sessionId, events }),
    });
  await Promise.all([heartbeat(), heartbeat()]);
  assert.equal(
    await db.pageInterval.count({ where: { visitId: sessionId } }),
    1,
  );
  assert.equal(
    (
      await heartbeat([
        { eventId: randomUUID(), page: 2, startMs: 500, endMs: 1500 },
      ])
    ).status,
    201,
  );
  const credit = await db.pageInterval.aggregate({
    where: { visitId: sessionId },
    _sum: { creditedMs: true },
  });
  assert.equal(credit._sum.creditedMs, 1500);
  assert.equal(
    (await heartbeat([{ ...event, eventId: randomUUID(), page: 99999 }]))
      .status,
    400,
  );
  assert.equal((await heartbeat()).status, 201);

  assert.equal(
    (await request("/view/northline-preview/content", { cookie: visitor }))
      .status,
    403,
  );
  const secondVisitor = (
    await access({
      email: "another@example.test",
      password: "Client passphrase",
    })
  ).headers
    .get("set-cookie")
    .split(";")[0];
  assert.equal(
    (
      await fetch(origin + tokenPath + "/events", {
        method: "POST",
        headers: {
          Origin: origin,
          Cookie: secondVisitor,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ id: sessionId, page: 1, seconds: 5 }),
      })
    ).status,
    403,
  );
  await db.viewerGrant.updateMany({
    where: { email: "another@example.test" },
    data: { expiresAt: new Date(0) },
  });
  assert.equal(
    (await request(tokenPath + "/content", { cookie: secondVisitor })).status,
    403,
  );

  const bobUser = await db.user.findUniqueOrThrow({
    where: { email: bob.email.toLowerCase() },
  });
  const issue = (role = "Member") =>
    own("/invitations", {
      method: "POST",
      body: { email: bob.email.toUpperCase(), role },
    });
  assert.equal((await issue("Owner")).status, 400);
  assert.equal((await issue("Admin")).status, 200);
  const invitationLink = () => new URL(messages.at(-1).text.split("\n").at(-1));
  const canceled = invitationLink();
  assert.equal(
    (
      await own("/invitations/cancel", {
        method: "POST",
        body: { email: bob.email },
      })
    ).status,
    200,
  );
  assert.equal(
    (await request(canceled.pathname + canceled.search)).status,
    410,
  );
  assert.equal((await issue()).status, 200);
  const expired = invitationLink();
  await db.invitation.updateMany({
    where: { email: bob.email },
    data: { expiresAt: new Date(0) },
  });
  assert.equal((await request(expired.pathname + expired.search)).status, 410);
  assert.equal((await issue()).status, 200);
  assert.deepEqual(messages.at(-1).to, [bob.email]);
  const pendingInvite = await db.invitation.findUniqueOrThrow({
    where: { workspaceId_email: { workspaceId, email: bob.email } },
  });
  const inviteEvents = () =>
    db.auditEvent.findMany({
      where: { workspaceId, targetId: pendingInvite.id },
      orderBy: { id: "asc" },
    });
  assert.deepEqual(
    (await inviteEvents()).map((e) => e.action),
    ["INVITATION_CREATED"],
  );
  const invitation = invitationLink();
  const invitationToken = invitation.searchParams.get("token");
  assert.equal((await issue()).status, 409);
  await stop();
  await start();
  assert.match(
    await (await own("/settings/members")).text(),
    /bob-updated@example.test/,
  );
  assert.match(
    await (await request(invitation.pathname + invitation.search)).text(),
    /Create an account/,
  );
  const signIn = await request("/login", {
    method: "POST",
    body: { email: bob.email, password, invitation: invitationToken },
  });
  assert.equal(
    signIn.headers.get("location"),
    invitation.pathname + invitation.search,
  );
  const accept = (cookie) =>
    request("/invitation", {
      method: "POST",
      cookie,
      body: { token: invitationToken },
    });
  assert.equal((await accept(alice.cookie)).status, 403);
  await quotaError(await accept(bob.cookie), "seats");
  assert.equal((await own("/analytics/sessions/" + sessionId)).status, 403);
  await db.workspace.update({
    where: { id: workspaceId },
    data: { plan: "PRO" },
  });
  await db.workspace.update({
    where: { id: otherWorkspaceId },
    data: { plan: "PRO" },
  });
  const accepted = await Promise.all([accept(bob.cookie), accept(bob.cookie)]);
  const teamHistory = await inviteEvents();
  assert.deepEqual(
    teamHistory.map((e) => e.action),
    ["INVITATION_CREATED", "INVITATION_ACCEPTED"],
  );
  assert.equal(teamHistory[1].actorId, bobUser.id);
  assert.deepEqual(teamHistory[1].changedFields, ["Member"]);
  assert.deepEqual(accepted.map((r) => r.status).sort(), [303, 410]);
  assert.equal(
    accepted.find((r) => r.status === 303).headers.get("location"),
    alice.workspace,
  );
  assert.equal(
    (await request(alice.workspace + "/settings/audit", { cookie: bob.cookie }))
      .status,
    403,
  );
  assert.equal((await issue()).status, 409);
  assert.equal(
    (
      await request(alice.workspace + "/invitations", {
        method: "POST",
        cookie: bob.cookie,
        body: { role: "Member", email: "other@example.test" },
      })
    ).status,
    403,
  );
  assert.equal(
    (await request(alice.workspace, { cookie: bob.cookie })).status,
    200,
  );
  assert.equal(
    (
      await request(alice.workspace + "/settings", {
        cookie: bob.cookie,
        method: "PATCH",
        body: { workspace: "Renamed" },
      })
    ).status,
    403,
  );
  for (let i = 0; i < 2; i++)
    assert.equal(
      (
        await own("/members/" + bobUser.id, {
          method: "PATCH",
          body: { role: "Admin" },
        })
      ).status,
      200,
    );
  assert.equal(
    (await own("/members/" + bobUser.id, { method: "DELETE" })).status,
    200,
  );
  const memberEvents = await db.auditEvent.findMany({
    where: { workspaceId, targetId: bobUser.id },
    orderBy: { id: "asc" },
  });
  assert.deepEqual(
    memberEvents.map((e) => e.action),
    ["MEMBER_ROLE_CHANGED", "MEMBER_REMOVED"],
  );
  assert.deepEqual(
    memberEvents.map((e) => e.changedFields),
    [["Member → Admin"], ["Admin"]],
  );
  const teamPage = await (await own("/settings/audit")).text();
  for (const label of [
    "Invitation canceled",
    "Invitation accepted",
    "Member role changed",
    "Member removed",
  ])
    assert.ok(teamPage.includes(label));
  assert.ok(!teamPage.includes(invitationToken));
  assert.equal(
    (await request(alice.workspace, { cookie: bob.cookie })).status,
    404,
  );

  await own("/settings", {
    method: "PATCH",
    body: { workspace: "Alice Studio" },
  });
  await stop();
  await start();
  assert.equal(
    (await request(tokenPath + "/content", { cookie: visitor })).status,
    200,
  );
  assert.equal((await heartbeat()).status, 201);
  const details = await own("/analytics/sessions/" + sessionId);
  assert.equal(details.status, 200);
  assert.match(await details.text(), /guest@example.test/);
  assert.equal(
    (
      await request(bob.workspace + "/analytics/sessions/" + sessionId, {
        cookie: bob.cookie,
      })
    ).status,
    404,
  );
  const notices = messages.filter(
    (m) => m.subject === "Your document was opened",
  );
  assert.equal(notices.length, 1);
  assert.deepEqual(notices[0].to, [alice.email.toLowerCase()]);
  assert.ok((await (await own("/links")).text()).includes(tokenPath));
  await db.shareLink.update({
    where: { id: shared.id },
    data: { expires: new Date(0) },
  });
  assert.equal((await own(sharePage)).status, 404);
  assert.equal((await emailDocument("ana@example.test")).status, 404);
  assert.equal((await request(tokenPath)).status, 410);
  assert.equal(
    (await request(tokenPath + "/content", { cookie: visitor })).status,
    404,
  );
  await db.shareLink.update({
    where: { id: shared.id },
    data: { expires: null },
  });
  assert.equal(
    (await own(editPath + "/revoke", { method: "POST" })).status,
    200,
  );
  assert.equal(
    (await own(editPath + "/revoke", { method: "POST" })).status,
    200,
  );
  assert.equal(
    await db.auditEvent.count({
      where: { ...auditWhere, action: "SHARE_LINK_REVOKED" },
    }),
    1,
  );
  assert.equal((await request(tokenPath)).status, 410);
  assert.equal((await heartbeat()).status, 404);

  assert.equal(
    (await request(doc + "/content", { cookie: alice.cookie })).status,
    200,
  );
  assert.match(
    await (await own("/documents?q=Private&folderId=" + folder.id)).text(),
    /Private proposal/,
  );
  assert.equal(
    (await request("/app", { cookie: alice.cookie })).headers.get("location"),
    alice.workspace,
  );
  assert.equal(
    (
      await request(doc + "/links", {
        method: "POST",
        cookie: alice.cookie,
        body: { name: "Final review", download: "on" },
      })
    ).status,
    200,
  );
  const otherLink = await db.shareLink.findFirstOrThrow({
    where: { documentId: shared.documentId, name: "Final review" },
  });
  const otherPath = "/view/" + otherLink.token;
  const otherCookie = (await request(otherPath)).headers
    .get("set-cookie")
    .split(";")[0];
  assert.equal(
    (await request(otherPath + "/download", { cookie: otherCookie })).status,
    200,
  );
  assert.equal(
    await db.analyticsDownload.count({ where: { linkId: otherLink.id } }),
    1,
  );
  assert.equal(
    (await request(doc, { method: "DELETE", cookie: alice.cookie })).status,
    200,
  );
  const retainedAudit = await (await own("/settings/audit")).text();
  assert.match(retainedAudit, /Deleted document/);
  assert.ok(retainedAudit.includes(shared.id));
  assert.equal(
    (await request(otherPath + "/download", { cookie: otherCookie })).status,
    404,
  );
  assert.match(
    await (await own("/analytics/sessions/" + sessionId)).text(),
    /guest@example.test/,
  );
  assert.match(await (await own("")).text(), /Alice Studio/);
  assert.equal(
    (await request("/app", { cookie: bob.cookie })).headers.get("location"),
    bob.workspace,
  );
  assert.equal(
    (await request("/logout", { method: "POST", cookie: alice.cookie })).status,
    303,
  );
  assert.equal(
    (await own("/documents", { headers: { "HX-Request": "true" } })).status,
    401,
  );
  assert.equal(
    (
      await request("/login", {
        method: "POST",
        body: { email: alice.email, password },
      })
    ).headers.get("location"),
    alice.workspace,
  );

  const post = (path, body) => request(path, { method: "POST", body });
  const forgot = (email) => post("/forgot-password", { email });
  assert.match(
    await (await request("/login")).text(),
    /href="\/forgot-password"/,
  );
  assert.match(
    await (await request("/forgot-password")).text(),
    /Send reset link/,
  );
  const unknown = await forgot("unknown@example.test");
  const known = await forgot(bob.email);
  assert.equal(unknown.status, known.status);
  assert.equal(await unknown.text(), await known.text());

  async function resetMessage(count) {
    for (let i = 0; i < 100 && messages.length < count; i++) await delay(25);
    assert.equal(messages.length, count);
    const message = messages.at(-1);
    assert.deepEqual(message.to, [bob.email]);
    assert.match(message.html, /30 minutes/);
    const url = new URL(message.text.split("\n").at(-1));
    assert.equal(url.origin, origin);
    assert.equal(url.pathname, "/reset-password");
    assert.ok(message.html.includes('href="' + url.href + '"'));
    return url;
  }
  const first = await resetMessage(11);
  const newPassword = randomUUID();
  const reset = (url, candidate) =>
    post(url.pathname, {
      token: url.searchParams.get("token"),
      password: candidate,
    });
  await forgot(bob.email);
  assert.equal((await request(first.pathname + first.search)).status, 200);
  await db.user.update({
    where: { id: bobUser.id },
    data: { resetIssuedAt: new Date(Date.now() - 31 * 60_000) },
  });
  assert.equal((await request(first.pathname + first.search)).status, 400);
  assert.equal((await reset(first, newPassword)).status, 400);
  await forgot(bob.email);
  const fresh = await resetMessage(12);
  const form = await request(fresh.pathname + fresh.search);
  assert.match(await form.text(), /autocomplete="new-password"/);
  const weak = await reset(fresh, "short");
  assert.equal(weak.status, 400);
  assert.ok((await weak.text()).includes(fresh.searchParams.get("token")));
  const login = (email, candidate) =>
    post("/login", { email, password: candidate });
  const secondSession = (await login(bob.email, password)).headers
    .get("set-cookie")
    .split(";")[0];
  const attempts = await Promise.all([
    reset(fresh, newPassword),
    reset(fresh, newPassword),
  ]);
  assert.deepEqual(attempts.map((r) => r.status).sort(), [303, 400]);
  const success = attempts.find((r) => r.status === 303);
  assert.equal(success.headers.get("set-cookie"), null);
  assert.match(
    await (await request(success.headers.get("location"))).text(),
    /Password updated/,
  );
  assert.equal((await request(fresh.pathname + fresh.search)).status, 400);
  for (const cookie of [bob.cookie, secondSession])
    assert.equal(
      (await request("/app", { cookie })).headers.get("location"),
      "/login",
    );
  assert.equal((await login(bob.email, password)).status, 401);
  assert.equal(
    (await login(bob.email, newPassword)).headers.get("location"),
    bob.workspace,
  );

  const invitedEmail = "new-admin@example.test";
  const bobLogin = await login(bob.email, newPassword);
  const ownerCookie = bobLogin.headers.get("set-cookie").split(";")[0];
  const teamInvite = (cookie, email, role) =>
    request(bob.workspace + "/invitations", {
      method: "POST",
      cookie,
      body: { email, role },
    });
  assert.equal(
    (await teamInvite(ownerCookie, invitedEmail, "Admin")).status,
    200,
  );
  const adminLink = invitationLink();
  const adminToken = adminLink.searchParams.get("token");
  const registered = await post("/register", {
    email: invitedEmail,
    name: "New admin",
    password,
    invitation: adminToken,
  });
  assert.equal(
    registered.headers.get("location"),
    adminLink.pathname + adminLink.search,
  );
  const invitedCookie = registered.headers.get("set-cookie").split(";")[0];
  const acceptAdmin = () =>
    request("/invitation", {
      method: "POST",
      cookie: invitedCookie,
      body: { token: adminToken },
    });
  assert.equal((await acceptAdmin()).status, 403);
  const verification = new URL(messages.at(-1).text.split("\n").at(-1));
  assert.equal(
    (await confirmEmail(verification.searchParams.get("token"))).status,
    200,
  );
  assert.equal((await acceptAdmin()).headers.get("location"), bob.workspace);
  assert.equal(
    (await teamInvite(invitedCookie, "more@example.test", "Admin")).status,
    403,
  );
  assert.equal(
    (await teamInvite(invitedCookie, "more@example.test", "Member")).status,
    200,
  );
  const overview = await request(bob.workspace, { cookie: invitedCookie });
  assert.match(await overview.text(), /New admin&#39;s workspace/);

  // The two invitees race for one allocated seat. Losing acceptance leaves its invitation usable.
  const next = await register("Next");
  const verifyNext = new URL(messages.at(-1).text.split("\n").at(-1));
  assert.equal(
    (await confirmEmail(verifyNext.searchParams.get("token"))).status,
    200,
  );
  const aliceLogin = await login(alice.email, password);
  const applicants = [
    {
      email: alice.email,
      cookie: aliceLogin.headers.get("set-cookie").split(";")[0],
    },
    next,
  ];
  const claims = [];
  for (const applicant of applicants) {
    assert.equal(
      (await teamInvite(ownerCookie, applicant.email, "Member")).status,
      200,
    );
    const token = invitationLink().searchParams.get("token");
    claims.push(() =>
      request("/invitation", {
        method: "POST",
        cookie: applicant.cookie,
        body: { token },
      }),
    );
  }
  await db.workspace.update({
    where: { id: otherWorkspaceId },
    data: { additionalSeats: 1 },
  });
  const results = await Promise.all(claims.map((claim) => claim()));
  assert.deepEqual(results.map((r) => r.status).sort(), [303, 409]);
  await quotaError(
    results.find((r) => r.status === 409),
    "seats",
  );
  assert.equal(
    await db.membership.count({ where: { workspaceId: otherWorkspaceId } }),
    3,
  );
  await db.workspace.update({
    where: { id: otherWorkspaceId },
    data: { plan: "FREE", additionalSeats: 0 },
  });
  assert.equal(
    (await request(bob.workspace, { cookie: invitedCookie })).status,
    200,
  );
  assert.match(
    await (
      await request(bob.workspace + "/settings/billing", {
        cookie: ownerCookie,
      })
    ).text(),
    /exceed the seat limit/,
  );

  // Exercise enrollment, account-wide session invalidation and both second factors.
  await stop();
  await start();
  const { generateSync } = require("otplib");
  const security = next.workspace + "/settings/security";
  const manageMfa = (action, body, cookie = next.cookie) =>
    request(security + "/" + action, { method: "POST", cookie, body });
  const pendingLogin = () => login(next.email, password);
  const oldSession = (await pendingLogin()).headers
    .get("set-cookie")
    .split(";")[0];
  assert.equal((await manageMfa("setup", { password: "wrong" })).status, 400);
  const setup = await manageMfa("setup", { password });
  assert.equal(setup.status, 200);
  const setupPage = await setup.text();
  assert.match(setupPage, /data:image\/png;base64,/);
  const seed = setupPage.match(/<code>([A-Z2-7]+)<\/code>/)[1];
  const enrollmentCode = generateSync({
    secret: seed,
    epoch: Math.floor(Date.now() / 1000) - 30,
  });
  assert.equal(
    (await manageMfa("activate", { code: enrollmentCode }, oldSession)).status,
    400,
  );
  const enrollment = await manageMfa("activate", { code: enrollmentCode });
  assert.equal(enrollment.status, 200);
  const codes = [
    ...(await enrollment.text()).matchAll(/<code>([a-f0-9]{20})<\/code>/g),
  ].map((m) => m[1]);
  assert.equal(new Set(codes).size, 8);
  const enrolled = await db.accountMfa.findFirstOrThrow({
    where: { user: { email: next.email.toLowerCase() } },
  });
  assert.ok(!enrolled.encryptedSeed.includes(seed));
  assert.ok(!enrolled.recoveryDigests.includes(codes[0]));
  assert.equal(
    (await request(next.workspace, { cookie: oldSession })).headers.get(
      "location",
    ),
    "/login",
  );
  const challenge = async () => {
    const response = await pendingLogin();
    assert.equal(response.status, 200);
    assert.match(await response.text(), /Verify and log in/);
    const cookie = response.headers.get("set-cookie");
    assert.ok(cookie.startsWith("folio_mfa="));
    assert.ok(!cookie.includes("folio_session="));
    return cookie.split(";")[0];
  };
  const finish = (cookie, code) =>
    request("/login/mfa", { method: "POST", cookie, body: { code } });
  const pendingCookie = await challenge();
  assert.equal(
    (await request(next.workspace, { cookie: pendingCookie })).headers.get(
      "location",
    ),
    "/login",
  );
  const freshCode = generateSync({ secret: seed });
  const attemptsMfa = await Promise.all([
    finish(pendingCookie, freshCode),
    finish(pendingCookie, freshCode),
  ]);
  assert.deepEqual(attemptsMfa.map((r) => r.status).sort(), [303, 401]);
  const backupChallenge = await challenge();
  assert.equal((await finish(backupChallenge, freshCode)).status, 401);
  assert.equal((await finish(backupChallenge, codes[0])).status, 303);
  const retryChallenge = await challenge();
  assert.equal((await finish(retryChallenge, codes[0])).status, 401);
  for (let i = 0; i < 4; i++)
    assert.equal((await finish(retryChallenge, "invalid")).status, 401);
  assert.equal((await pendingLogin()).status, 429);
  await db.accountMfa.update({
    where: { userId: enrolled.userId },
    data: { challengeExpiresAt: new Date(0) },
  });
  assert.equal((await finish(retryChallenge, codes[1])).status, 401);
  const beforeReset = await challenge();
  await forgot(next.email);
  for (
    let i = 0;
    i < 100 && messages.at(-1).subject !== "Reset your Folio password";
    i++
  )
    await delay(25);
  const resetUrl = new URL(messages.at(-1).text.split("\n").at(-1));
  const replacementPassword = randomUUID();
  assert.equal((await reset(resetUrl, replacementPassword)).status, 303);
  assert.equal((await finish(beforeReset, codes[1])).status, 401);
  const afterReset = await login(next.email, replacementPassword);
  const recovered = await finish(
    afterReset.headers.get("set-cookie").split(";")[0],
    codes[1],
  );
  assert.equal(recovered.status, 303);
  const recoverySession = recovered.headers
    .getSetCookie()
    .find((c) => c.startsWith("folio_session="))
    .split(";")[0];
  assert.equal(
    (
      await manageMfa(
        "disable",
        { password: replacementPassword, code: codes[1] },
        recoverySession,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await manageMfa(
        "disable",
        { password: replacementPassword, code: codes[2] },
        recoverySession,
      )
    ).status,
    303,
  );
  const activity = await db.accountSecurityEvent.findMany({
    where: { userId: enrolled.userId },
    orderBy: { id: "desc" },
    select: { action: true },
  });
  assert.deepEqual(
    activity.map((event) => event.action),
    [
      "MFA_DISABLED",
      "RECOVERY_CODE_USED",
      "RECOVERY_CODE_USED",
      "RECOVERY_CODE_USED",
      "MFA_ENABLED",
    ],
  );
  const personalHistory = await request(security, { cookie: recoverySession });
  assert.equal(personalHistory.status, 200);
  const historyHtml = await personalHistory.text();
  assert.match(historyHtml, /Two-step verification disabled/);
  assert.equal([...historyHtml.matchAll(/Recovery code used/g)].length, 3);
  for (const value of [seed, ...codes]) assert.ok(!historyHtml.includes(value));
  const otherHistory = await request(
    bob.workspace + "/settings/security?userId=" + enrolled.userId,
    { cookie: ownerCookie },
  );
  assert.equal(otherHistory.status, 200);
  assert.match(
    await otherHistory.text(),
    /No two-step verification activity recorded yet/,
  );
  assert.equal((await login(next.email, replacementPassword)).status, 303);
});
