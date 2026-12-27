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

test("personal workspaces, access rules, and persistent login sessions", async (t) => {
  const schema = "identity_test_" + randomUUID().replaceAll("-", "");
  const url = new URL(process.env.DATABASE_URL);
  url.searchParams.set("schema", schema);
  const env = {
    ...process.env,
    DATABASE_URL: url.href,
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
  execFileSync("./node_modules/.bin/prisma", ["migrate", "deploy"], {
    env,
    stdio: "pipe",
  });
  // Capture provider requests on loopback; the child process never uses a real sending key.
  const messages = [];
  const capture = http
    .createServer(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      messages.push(JSON.parse(body));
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
  const upload = await own("/documents/uploads", {
    method: "POST",
    body: { name: "Private proposal" },
  });
  const doc = upload.headers.get("HX-Redirect").split("?")[0];
  assert.ok(doc.startsWith(alice.workspace + "/documents/"));
  assert.equal(
    (
      await request(doc.replace(alice.workspace, bob.workspace), {
        cookie: bob.cookie,
      })
    ).status,
    404,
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

  const bobUser = await db.user.findUniqueOrThrow({
    where: { email: bob.email.toLowerCase() },
  });
  await db.membership.create({
    data: {
      userId: bobUser.id,
      workspaceId: alice.workspace.split("/").pop(),
      role: "Member",
    },
  });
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
  assert.equal(
    (await own("/members/" + bobUser.id, { method: "DELETE" })).status,
    200,
  );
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
    (await request("/app", { cookie: alice.cookie })).headers.get("location"),
    alice.workspace,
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
  const first = await resetMessage(7);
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
  const fresh = await resetMessage(8);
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
});
