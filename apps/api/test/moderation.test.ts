import assert from "node:assert/strict";
import { test } from "node:test";
import { hashToken } from "../src/auth";
import { buildApp } from "../src/app";

test("reports stay private, staff can remove reported content, and a block stops contact across clients", async (t) => {
  const { app, db } = await buildApp({ dataDir: ":memory:", logger: false });
  t.after(async () => app.close());
  const timestamp = new Date().toISOString();
  for (const [id, role] of [
    ["seller", "user"],
    ["buyer", "user"],
    ["visitor", "user"],
    ["staff", "admin"],
  ]) {
    db.prepare("INSERT INTO users VALUES(?,?,?,?,?,?,?)").run(
      id,
      id,
      `${id}@example.test`,
      "unused",
      role,
      1,
      timestamp,
    );
    db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(
      hashToken(id),
      id,
      Date.now() + 3600000,
    );
  }
  for (const [id, owner] of [
    ["car", "seller"],
    ["other", "buyer"],
  ]) {
    db.prepare("INSERT INTO listings VALUES(?,?,?,?,?,?,?)").run(
      id,
      owner,
      "published",
      0,
      JSON.stringify({
        year: 2024,
        make: "Toyota",
        model: "Corolla",
        sellerName: owner,
      }),
      timestamp,
      timestamp,
    );
  }
  db.prepare("INSERT INTO leads VALUES(?,?,?,?,?,?,?,?,?)").run(
    "thread",
    "car",
    "buyer",
    "Buyer",
    "buyer@example.test",
    "0871234567",
    "Original enquiry",
    "new",
    timestamp,
  );
  db.prepare("INSERT INTO messages VALUES(?,?,?,?,?)").run(
    "reply",
    "thread",
    "seller",
    "A reply for the test",
    timestamp,
  );
  db.prepare("INSERT INTO favourites VALUES(?,?)").run("buyer", "car");

  const request = (
    method: "GET" | "POST" | "PATCH" | "DELETE",
    url: string,
    actor?: string,
    payload?: object,
  ) =>
    app.inject({
      method,
      url,
      payload,
      headers: actor ? { authorization: `Bearer ${actor}` } : {},
    });
  const reason = "Offensive or inappropriate content";
  const listingReport = { kind: "listing", reason };
  const messageReport = { kind: "message", messageId: "reply", reason };
  assert.equal(
    (
      await request(
        "POST",
        "/api/listings/car/reports",
        undefined,
        listingReport,
      )
    ).statusCode,
    401,
  );
  assert.equal(
    (
      await request(
        "POST",
        "/api/listings/car/reports",
        "seller",
        listingReport,
      )
    ).statusCode,
    400,
  );
  assert.equal(
    (
      await request(
        "POST",
        "/api/leads/thread/reports",
        "visitor",
        messageReport,
      )
    ).statusCode,
    403,
  );
  assert.equal(
    (
      await request("POST", "/api/leads/thread/reports", "buyer", {
        ...messageReport,
        messageId: "missing",
      })
    ).statusCode,
    404,
  );
  assert.equal(
    (
      await request("POST", "/api/leads/thread/reports", "buyer", {
        ...messageReport,
        messageId: "thread:enquiry",
      })
    ).statusCode,
    400,
  );
  assert.equal(
    (await request("POST", "/api/listings/car/reports", "buyer", listingReport))
      .statusCode,
    200,
  );
  assert.equal(
    (await request("POST", "/api/listings/car/reports", "buyer", listingReport))
      .statusCode,
    200,
  );
  assert.equal(
    (await request("POST", "/api/leads/thread/reports", "buyer", messageReport))
      .statusCode,
    200,
  );
  assert.equal(
    (
      await request("POST", "/api/leads/thread/reports", "seller", {
        ...messageReport,
        messageId: "thread:enquiry",
      })
    ).statusCode,
    200,
  );
  assert.equal(
    (
      await request("POST", "/api/leads/thread/reports", "buyer", {
        kind: "user",
        reason,
      })
    ).statusCode,
    200,
  );
  assert.equal(
    (await request("GET", "/api/admin/reports", "buyer")).statusCode,
    403,
  );
  const queue = (await request("GET", "/api/admin/reports", "staff")).json()
    .items;
  assert.equal(queue.length, 4);
  const reply = queue.find(
    (entry: { snapshot: string }) => entry.snapshot === "A reply for the test",
  );
  const original = queue.find(
    (entry: { snapshot: string }) => entry.snapshot === "Original enquiry",
  );
  const listing = queue.find(
    (entry: { kind: string }) => entry.kind === "listing",
  );
  const account = queue.find(
    (entry: { kind: string }) => entry.kind === "user",
  );
  assert.equal(account.subjectId, "seller");
  const { items: staffNotices } = (
    await request("GET", "/api/me/notifications", "staff")
  ).json();
  assert.equal(
    staffNotices.filter(
      (notice: { path: string }) => notice.path === "/workspace?tab=reports",
    ).length,
    4,
  );
  assert.equal(
    (
      await request("PATCH", `/api/admin/reports/${reply.id}`, "buyer", {
        action: "resolve",
      })
    ).statusCode,
    403,
  );
  assert.equal(
    (
      await request("PATCH", `/api/admin/reports/${account.id}`, "staff", {
        action: "remove-content",
      })
    ).statusCode,
    400,
  );
  assert.equal(
    (
      await request("POST", "/api/leads/thread/messages", "buyer", {
        body: "I will shoot you",
      })
    ).statusCode,
    400,
  );

  assert.equal(
    (await request("POST", "/api/me/blocks/buyer", "buyer")).statusCode,
    400,
  );
  assert.equal(
    (await request("POST", "/api/me/blocks/seller", "buyer")).statusCode,
    200,
  );
  assert.equal(
    (await request("POST", "/api/me/blocks/seller", "buyer")).statusCode,
    200,
  );
  assert.deepEqual(
    (await request("GET", "/api/me/blocks", "buyer"))
      .json()
      .items.map((p: { id: string }) => p.id),
    ["seller"],
  );
  assert.equal(
    (await request("GET", "/api/listings/car", "buyer")).statusCode,
    404,
  );
  assert.equal(
    (await request("GET", "/api/listings/car", "visitor")).statusCode,
    200,
  );
  assert.equal(
    (await request("GET", "/api/listings", "buyer")).json().total,
    1,
  );
  assert.deepEqual(
    (await request("GET", "/api/me/favourites", "buyer")).json().items,
    [],
  );
  assert.equal(
    (await request("GET", "/api/leads/thread/messages", "buyer")).json().contact
      .canUnblock,
    true,
  );
  assert.equal(
    (await request("GET", "/api/leads/thread/messages", "seller")).json()
      .contact.canUnblock,
    false,
  );
  for (const actor of ["buyer", "seller"])
    assert.equal(
      (
        await request("POST", "/api/leads/thread/messages", actor, {
          body: "Still interested?",
        })
      ).statusCode,
      403,
    );
  assert.equal(
    (
      await request("POST", "/api/listings/other/enquire", "seller", {
        name: "Seller",
        email: "seller@example.test",
        phone: "0871234567",
        message: "Is this vehicle still available?",
        consent: true,
      })
    ).statusCode,
    403,
  );
  assert.equal(
    (await request("DELETE", "/api/me/blocks/buyer", "seller")).statusCode,
    200,
  );
  assert.equal(
    (await request("GET", "/api/leads/thread/messages", "seller")).json()
      .contact.blocked,
    true,
  );
  assert.equal(
    (await request("DELETE", "/api/me/blocks/seller", "buyer")).statusCode,
    200,
  );
  assert.equal(
    (await request("GET", "/api/leads/thread/messages", "seller")).json()
      .contact.blocked,
    false,
  );
  assert.equal(
    (
      await request("POST", "/api/leads/thread/messages", "seller", {
        body: "Still available.",
      })
    ).statusCode,
    200,
  );

  for (const report of [reply, original, listing])
    assert.equal(
      (
        await request("PATCH", `/api/admin/reports/${report.id}`, "staff", {
          action: "remove-content",
        })
      ).statusCode,
      200,
    );
  const thread = (
    await request("GET", "/api/leads/thread/messages", "buyer")
  ).json().items;
  assert.equal(thread[0].body, "This message was removed by AutoCars.");
  assert.equal(
    thread.find((message: { id: string }) => message.id === "reply").body,
    "This message was removed by AutoCars.",
  );
  assert.equal((await request("GET", "/api/listings/car")).statusCode, 404);
  assert.equal(
    (await request("GET", "/api/admin/overview", "staff")).json().reportsOpen,
    1,
  );
  assert.equal(
    (
      await request("PATCH", `/api/admin/reports/${account.id}`, "staff", {
        action: "dismiss",
      })
    ).statusCode,
    200,
  );
  assert.equal(
    (await request("GET", "/api/admin/overview", "staff")).json().reportsOpen,
    0,
  );
  db.prepare("DELETE FROM users WHERE id=?").run("buyer");
  assert.equal(
    (await request("GET", "/api/admin/reports", "staff")).json().items.length,
    0,
  );
});
