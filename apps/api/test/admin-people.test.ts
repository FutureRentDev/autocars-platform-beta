import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { test } from "node:test";
import nodemailer from "nodemailer";
import { buildApp } from "../src/app";
import { hashPassword } from "../src/auth";

test(
  "admin staff invitations, account deactivation and session revocation",
  { timeout: 10_000 },
  async (t) => {
    const smtpUrl = process.env.SMTP_URL;
    process.env.SMTP_URL = "smtp://test.invalid";
    t.after(() => {
      if (smtpUrl === undefined) delete process.env.SMTP_URL;
      else process.env.SMTP_URL = smtpUrl;
    });
    const emails: { to: string; text: string }[] = [];
    t.mock.method(nodemailer, "createTransport", () => ({
      async sendMail(message: { to: string; text: string }) {
        emails.push(message);
      },
    }));
    const { app, db } = await buildApp({ dataDir: ":memory:", logger: false });
    const origin = "http://localhost:5173";
    const adminEmail = "owner@example.com";
    const customerEmail = "buyer@example.com";
    const password = "An account password 2026";
    const browser = { origin };
    const mobile = { origin, "x-client": "mobile" };
    const bearer = (token: string) => ({
      ...mobile,
      authorization: `Bearer ${token}`,
    });
    const login = (
      email: string,
      headers: Record<string, string> = mobile,
      credential = password,
    ) =>
      app.inject({
        method: "POST",
        url: "/api/auth/login",
        headers,
        payload: { email, password: credential },
      });
    const me = (headers: Record<string, string>) =>
      app.inject({ url: "/api/auth/me", headers });
    const sockets: Awaited<ReturnType<typeof app.injectWS>>[] = [];
    try {
      db.prepare("INSERT INTO users VALUES(?,?,?,?,?,?,?)").run(
        "owner",
        "Owner",
        adminEmail,
        await hashPassword(password),
        "admin",
        1,
        new Date().toISOString(),
      );
      const owner = await login(adminEmail);
      const admin = bearer(owner.json().token);
      const customer = await app.inject({
        method: "POST",
        url: "/api/auth/register",
        headers: mobile,
        payload: {
          name: "Buyer",
          email: customerEmail,
          password,
          consent: true,
        },
      });
      assert.equal(customer.statusCode, 201);
      const buyer = bearer(customer.json().token);
      const id = customer.json().user.id;
      const webLogin = await login(customerEmail, browser);
      assert.equal(webLogin.statusCode, 200);
      const web = { origin, cookie: `session=${webLogin.cookies[0].value}` };
      assert.equal((await me(web)).statusCode, 200);

      const invite = (headers: Record<string, string>, email: string) =>
        app.inject({
          method: "POST",
          url: "/api/admin/users",
          headers,
          payload: { name: "Staff member", email },
        });
      const change = (
        headers: Record<string, string>,
        id: string,
        active: boolean,
      ) =>
        app.inject({
          method: "PATCH",
          url: `/api/admin/users/${id}`,
          headers,
          payload: { active },
        });
      const directory = async (search: string) =>
        (
          await app.inject({
            url: `/api/admin/users?q=${encodeURIComponent(search)}`,
            headers: admin,
          })
        ).json().items;

      assert.equal((await invite(buyer, "staff@example.com")).statusCode, 403);
      assert.equal((await change(buyer, id, false)).statusCode, 403);
      assert.equal((await change(admin, "owner", false)).statusCode, 409);
      assert.equal((await invite(admin, customerEmail)).statusCode, 409);
      assert.equal((await directory(customerEmail))[0].active, true);

      const staffEmail = "staff@example.com";
      const invitation = await invite(admin, staffEmail);
      assert.equal(invitation.statusCode, 201);
      assert.deepEqual(invitation.json(), { inviteSent: true });
      assert.equal((await directory(staffEmail))[0].verified, false);
      const staffMail = emails.find((email) => email.to === staffEmail);
      assert.ok(staffMail);
      const setupToken = staffMail.text.match(/\/account\?reset=(\S+)/)?.[1];
      assert.ok(setupToken);
      const reset = (token: string) =>
        app.inject({
          method: "POST",
          url: "/api/auth/reset",
          headers: browser,
          payload: { token, password },
        });
      assert.equal((await reset(setupToken)).statusCode, 200);
      assert.equal((await reset(setupToken)).statusCode, 400);
      const staff = await login(staffEmail);
      assert.equal(staff.statusCode, 200);
      assert.equal(staff.json().user.role, "admin");
      assert.equal(staff.json().user.verified, true);

      const recovery = await app.inject({
        method: "POST",
        url: "/api/auth/forgot",
        headers: browser,
        payload: { email: customerEmail },
      });
      assert.equal(recovery.statusCode, 200);
      const recoveryToken = emails
        .at(-1)
        ?.text.match(/\/account\?reset=(\S+)/)?.[1];
      assert.ok(recoveryToken);
      const push = await app.inject({
        method: "POST",
        url: "/api/me/push",
        headers: buyer,
        payload: {
          platform: "expo",
          token: "ExpoPushToken[admin-people-test]",
        },
      });
      assert.ok(push.statusCode < 300);

      const expiryEvents = [];
      const signal = AbortSignal.timeout(3000);
      for (const headers of [buyer, web]) {
        const events = new EventEmitter();
        const ready = once(events, "ready", { signal });
        const socket = await app.injectWS(
          "/api/live",
          { headers },
          {
            onInit(ws) {
              ws.on("message", (data) => {
                events.emit(JSON.parse(data.toString()).type);
              });
            },
          },
        );
        sockets.push(socket);
        expiryEvents.push(once(events, "session-expired", { signal }));
        await ready;
      }
      assert.equal((await change(admin, id, false)).statusCode, 200);
      await Promise.all(expiryEvents);
      assert.equal((await directory(customerEmail))[0].active, false);
      assert.equal((await me(buyer)).statusCode, 401);
      assert.equal((await me(web)).statusCode, 401);
      assert.equal((await reset(recoveryToken)).statusCode, 400);
      assert.equal(
        db
          .prepare("SELECT id FROM notification_subscriptions WHERE user_id=?")
          .get(id),
        undefined,
      );
      const blocked = await login(customerEmail);
      assert.equal(blocked.statusCode, 403);
      assert.equal(
        blocked.json().message,
        "Your account has been deactivated. Please contact an administrator.",
      );
      assert.equal(
        (await login(customerEmail, browser, "Incorrect password")).statusCode,
        401,
      );

      assert.equal((await change(admin, id, true)).statusCode, 200);
      assert.equal((await directory(customerEmail))[0].active, true);
      assert.equal((await me(buyer)).statusCode, 401);
      assert.equal((await login(customerEmail)).statusCode, 200);
      assert.deepEqual(
        db
          .prepare("SELECT action FROM audit WHERE target=? ORDER BY rowid")
          .all(id)
          .map((r) => r.action),
        ["user.deactivated", "user.activated"],
      );
    } finally {
      for (const socket of sockets) socket.terminate();
      await app.close();
    }
  },
);
