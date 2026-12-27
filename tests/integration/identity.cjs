// Run inside the app container. Only the schema created by this test is removed.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { execFileSync, spawn } = require("node:child_process");
const { once } = require("node:events");
const { createServer } = require("node:net");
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
  async function start() {
    server = spawn(process.execPath, ["dist/main.js"], {
      env: { ...env, PORT: String(port) },
      stdio: ["ignore", "ignore", "inherit"],
    });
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
    const workspace = res.headers.get("location");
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
});
