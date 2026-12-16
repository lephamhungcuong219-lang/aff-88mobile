import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { readIdToken, safeNext } from "../src/auth/google-oauth.js";
import { boot, dropSchema, type Api, type Client } from "./helpers.js";

const CLIENT_ID = "test-client.apps.googleusercontent.com";

interface Claims {
  sub: string;
  email: string;
  email_verified?: boolean;
  name?: string;
}

/** Máy chủ Google giả: /token đổi code (kiểm PKCE) lấy id_token với claim đặt trước theo code. */
function fakeGoogle() {
  const challenges = new Map<string, string>();
  const byCode = new Map<string, Claims>();
  const server: Server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const form = new URLSearchParams(raw);
      const claims = byCode.get(form.get("code") ?? "");
      const challenge = createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url");
      const ok =
        claims &&
        form.get("client_id") === CLIENT_ID &&
        form.get("client_secret") === "test-secret" &&
        form.get("grant_type") === "authorization_code" &&
        [...challenges.values()].includes(challenge);
      res.setHeader("content-type", "application/json");
      if (!ok) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "invalid_grant" }));
        return;
      }
      const payload = { iss: "https://accounts.google.com", aud: CLIENT_ID, exp: Math.floor(Date.now() / 1000) + 3600, email_verified: true, ...claims };
      const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
      res.end(JSON.stringify({ id_token: `${part({ alg: "RS256" })}.${part(payload)}.sig` }));
    });
  });
  return {
    server,
    /** Ghi nhận code_challenge của một lần start, và code Google sẽ trả về cho lần đó. */
    authorize(location: string, code: string, claims: Claims) {
      const url = new URL(location);
      challenges.set(url.searchParams.get("state")!, url.searchParams.get("code_challenge")!);
      byCode.set(code, claims);
      return url.searchParams.get("state")!;
    },
  };
}

describe("đăng nhập Google", () => {
  let api: Api;
  let google: ReturnType<typeof fakeGoogle>;

  before(async () => {
    google = fakeGoogle();
    await new Promise<void>((r) => google.server.listen(0, "127.0.0.1", r));
    const port = (google.server.address() as AddressInfo).port;
    api = await boot({
      GOOGLE_CLIENT_ID: CLIENT_ID,
      GOOGLE_CLIENT_SECRET: "test-secret",
      PUBLIC_URL: "https://app.example.com",
      GOOGLE_AUTH_URL: "https://accounts.example.test/auth",
      GOOGLE_TOKEN_URL: `http://127.0.0.1:${port}/token`,
    });
  });
  after(async () => {
    await api.close();
    await dropSchema(api.schema);
    google.server.close();
    for (const k of ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "PUBLIC_URL", "GOOGLE_AUTH_URL", "GOOGLE_TOKEN_URL"]) delete process.env[k];
  });

  function browser(): Client {
    const c = api.client();
    c.redirect = "manual";
    return c;
  }

  /** start → Google (giả) → callback; trả về Location cuối cùng. */
  async function signIn(c: Client, code: string, claims: Claims, next = ""): Promise<string> {
    const start = await c.get(`/api/auth/google/start?mode=signup${next ? `&next=${encodeURIComponent(next)}` : ""}`);
    assert.equal(start.status, 302);
    const state = google.authorize(start.headers.get("location")!, code, claims);
    const back = await c.get(`/api/auth/google/callback?state=${state}&code=${code}`);
    assert.equal(back.status, 302);
    return back.headers.get("location")!;
  }

  it("auth/config báo Google đã cấu hình", async () => {
    const r = await api.client().get("/api/auth/config");
    assert.equal(r.body.google, true);
  });

  it("start chuyển sang Google với client_id, redirect_uri, state và PKCE S256", async () => {
    const r = await browser().get("/api/auth/google/start?mode=signin");
    assert.equal(r.status, 302);
    const url = new URL(r.headers.get("location")!);
    assert.equal(url.origin + url.pathname, "https://accounts.example.test/auth");
    assert.equal(url.searchParams.get("client_id"), CLIENT_ID);
    assert.equal(url.searchParams.get("redirect_uri"), "https://app.example.com/api/auth/google/callback");
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.equal(url.searchParams.get("scope"), "openid email profile");
    assert.ok((url.searchParams.get("state") ?? "").length >= 20);
    assert.match(r.headers.getSetCookie().join(";"), /acme_oauth=.+HttpOnly/i);
  });

  it("tài khoản mới: tạo user Google kèm ví, đăng nhập được, về trang next", async () => {
    const c = browser();
    const loc = await signIn(c, "code-new", { sub: "g-1", email: "New.User@Gmail.com", name: "New User" }, "/billing");
    assert.equal(loc, "/billing");
    const me = await c.get("/api/me");
    assert.equal(me.body.user.email, "new.user@gmail.com");
    assert.equal(me.body.user.authMethod, "google");
    assert.equal(me.body.user.name, "New User");
    assert.ok(me.body.wallet);
    const [row] = await api.sql`select google_sub from users where email = 'new.user@gmail.com'`;
    assert.equal(row!.google_sub, "g-1");
  });

  it("lần sau cùng tài khoản Google: vào đúng user cũ, kể cả khi email Google đã đổi", async () => {
    const c = browser();
    await signIn(c, "code-again", { sub: "g-1", email: "renamed@gmail.com" });
    const me = await c.get("/api/me");
    assert.equal(me.body.user.email, "new.user@gmail.com");
    const [{ n }] = (await api.sql`select count(*)::int as n from users`) as unknown as [{ n: number }];
    assert.equal(n, 1);
  });

  it("liên kết với tài khoản có sẵn cùng email (tạo bằng đăng nhập dev)", async () => {
    const dev = api.client();
    const id = await dev.login("linked@example.com");
    const c = browser();
    await signIn(c, "code-link", { sub: "g-2", email: "linked@example.com" });
    const me = await c.get("/api/me");
    assert.equal(me.body.user.id, id);
  });

  it("email đã gắn với tài khoản Google khác: từ chối", async () => {
    const loc = await signIn(browser(), "code-taken", { sub: "g-3", email: "linked@example.com" });
    assert.equal(loc, "/signin/google?mode=signup&error=taken");
  });

  it("email chưa xác minh: từ chối, không tạo tài khoản", async () => {
    const loc = await signIn(browser(), "code-unverified", { sub: "g-4", email: "nope@example.com", email_verified: false });
    assert.match(loc, /error=unverified/);
    const rows = await api.sql`select 1 from users where email = 'nope@example.com'`;
    assert.equal(rows.length, 0);
  });

  it("tài khoản bị khoá: không đăng nhập được", async () => {
    await api.sql`update users set status = 'disabled' where google_sub = 'g-1'`;
    const c = browser();
    const loc = await signIn(c, "code-locked", { sub: "g-1", email: "x@gmail.com" });
    assert.match(loc, /error=locked/);
    assert.equal((await c.get("/api/me")).body.user, null);
    await api.sql`update users set status = 'active' where google_sub = 'g-1'`;
  });

  it("state không khớp, thiếu cookie, người dùng huỷ, Google từ chối code", async () => {
    const c = browser();
    const start = await c.get("/api/auth/google/start");
    google.authorize(start.headers.get("location")!, "code-x", { sub: "g-5", email: "x@example.com" });
    assert.match((await c.get("/api/auth/google/callback?state=wrong&code=code-x")).headers.get("location")!, /error=state/);
    // cookie state đã bị xoá sau lần callback trên: dùng lại không được
    assert.match((await c.get("/api/auth/google/callback?state=any&code=code-x")).headers.get("location")!, /error=state/);
    assert.match((await browser().get("/api/auth/google/callback?error=access_denied")).headers.get("location")!, /error=denied/);
    const d = browser();
    const s2 = await d.get("/api/auth/google/start");
    const state = new URL(s2.headers.get("location")!).searchParams.get("state");
    assert.match((await d.get(`/api/auth/google/callback?state=${state}&code=unknown`)).headers.get("location")!, /error=failed/);
  });

  it("next chỉ nhận đường dẫn trong web", () => {
    assert.equal(safeNext("/runs/5"), "/runs/5");
    assert.equal(safeNext("//evil.com"), "/");
    assert.equal(safeNext("/\\evil.com"), "/");
    assert.equal(safeNext("https://evil.com"), "/");
    assert.equal(safeNext(undefined), "/");
  });

  it("id_token: sai aud hoặc hết hạn thì từ chối", () => {
    const cfg = { clientId: CLIENT_ID, clientSecret: "", redirectUri: "", authUrl: "", tokenUrl: "" };
    const token = (c: object) => `x.${Buffer.from(JSON.stringify(c)).toString("base64url")}.y`;
    const base = { iss: "https://accounts.google.com", aud: CLIENT_ID, sub: "s", email: "a@b.c", email_verified: true, exp: Date.now() / 1000 + 60 };
    assert.equal(readIdToken(cfg, token(base)).sub, "s");
    assert.throws(() => readIdToken(cfg, token({ ...base, aud: "other" })), /aud/);
    assert.throws(() => readIdToken(cfg, token({ ...base, exp: Date.now() / 1000 - 3600 })), /hết hạn/);
    assert.throws(() => readIdToken(cfg, token({ ...base, iss: "https://evil.com" })), /iss/);
  });
});

describe("đăng nhập Google chưa cấu hình", () => {
  let api: Api;
  before(async () => {
    api = await boot();
  });
  after(async () => {
    await api.close();
    await dropSchema(api.schema);
  });

  it("auth/config google=false, start về trang lỗi unavailable", async () => {
    assert.equal((await api.client().get("/api/auth/config")).body.google, false);
    const c = api.client();
    c.redirect = "manual";
    const r = await c.get("/api/auth/google/start");
    assert.equal(r.status, 302);
    assert.equal(r.headers.get("location"), "/signin/google?error=unavailable");
  });
});
