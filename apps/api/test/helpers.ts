/**
 * Dựng API thật (AppModule) trên Postgres test: mỗi lần boot dùng schema riêng (mặc định mới), migration chạy như
 * production. Cookie đăng nhập giữ trong Client. TEST_LOG=1 để xem log của Nest.
 */
import "reflect-metadata";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import type { INestApplication } from "@nestjs/common";
import postgres, { type Sql } from "postgres";

export const DB_URL = process.env.TEST_DATABASE_URL ?? "";
if (!DB_URL) throw new Error("Thiếu TEST_DATABASE_URL: chạy bằng `pnpm test` (tự dựng Postgres trong Docker)");
export const ADMIN_TOKEN = "test-admin-token";

const BASE_ENV: Record<string, string> = {
  DATABASE_URL: DB_URL,
  DB_SSL: "0",
  DB_POOL_SIZE: "4",
  STAGING_TOOLS: "1",
  ADMIN_TOKEN,
  APP_SECRET: "test-app-secret",
  PIPELINE_WORKER: "0",
  PIPELINE_CONCURRENCY: "1",
  RATE_LIMIT: "0",
  RETENTION_SWEEP: "0",
  COOKIE_SECURE: "0",
  TELEGRAM_BOT_TOKEN: "",
  TELEGRAM_CHAT_ID: "",
  ALERT_WEBHOOK_URL: "",
  MAX_ACTIVE_RUNS_PER_USER: "2",
  PIPELINE_MAX_AUTO_RESUME: "2",
};

export interface Api {
  app: INestApplication;
  url: string;
  schema: string;
  /** Kết nối thẳng vào schema của lần boot này (đặt dữ liệu / kiểm tra). */
  sql: Sql;
  client(): Client;
  admin(): Promise<Client>;
  close(): Promise<void>;
}

export async function boot(env: Record<string, string> = {}, schema = `t_${randomBytes(5).toString("hex")}`): Promise<Api> {
  Object.assign(process.env, BASE_ENV, { MEDIA_ROOT: mkdtempSync(path.join(tmpdir(), "acme-test-")) }, env, { DB_SCHEMA: schema });
  const { NestFactory } = await import("@nestjs/core");
  const { AppModule } = await import("../src/app.module.js");
  const app = await NestFactory.create(AppModule, { logger: process.env.TEST_LOG ? undefined : false });
  await app.listen(0, "127.0.0.1");
  const url = (await app.getUrl()).replace("[::1]", "127.0.0.1");
  const sql = postgres(DB_URL, { max: 2, onnotice: () => undefined, connection: { search_path: schema } });
  let closed = false;
  return {
    app,
    url,
    schema,
    sql,
    client: () => new Client(url),
    async admin() {
      const c = new Client(url);
      const r = await c.post("/api/acmeemca/kratos/login", { token: ADMIN_TOKEN });
      if (r.status !== 200) throw new Error(`Admin login: ${r.status}`);
      return c;
    },
    async close() {
      if (closed) return;
      closed = true;
      await app.close();
      await sql.end({ timeout: 5 });
    },
  };
}

/** Xoá schema test (gọi ở after() của file). */
export async function dropSchema(schema: string): Promise<void> {
  const sql = postgres(DB_URL, { max: 1, onnotice: () => undefined });
  await sql.unsafe(`drop schema if exists "${schema}" cascade`);
  await sql.end();
}

export interface Res<T = any> {
  status: number;
  body: T;
  headers: Headers;
}

/** fetch có giữ cookie (một trình duyệt). */
export class Client {
  private readonly cookies = new Map<string, string>();
  /** "manual": không tự đi theo chuyển hướng (đọc Location của 302). */
  redirect: "follow" | "manual" = "follow";
  constructor(
    readonly base: string,
    readonly headers: Record<string, string> = {},
  ) {}

  async req<T = any>(method: string, url: string, body?: unknown, headers: Record<string, string> = {}): Promise<Res<T>> {
    const res = await fetch(this.base + url, {
      method,
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(this.cookies.size ? { cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ") } : {}),
        ...this.headers,
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: this.redirect,
    });
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(";");
      const i = pair!.indexOf("=");
      const name = pair!.slice(0, i);
      const value = pair!.slice(i + 1);
      if (!value || /max-age=0/i.test(line)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      /* không phải JSON */
    }
    return { status: res.status, body: parsed as T, headers: res.headers };
  }

  get<T = any>(url: string, headers?: Record<string, string>) {
    return this.req<T>("GET", url, undefined, headers);
  }
  post<T = any>(url: string, body: unknown = {}, headers?: Record<string, string>) {
    return this.req<T>("POST", url, body, headers);
  }
  put<T = any>(url: string, body: unknown = {}) {
    return this.req<T>("PUT", url, body);
  }
  patch<T = any>(url: string, body: unknown = {}) {
    return this.req<T>("PATCH", url, body);
  }
  del<T = any>(url: string) {
    return this.req<T>("DELETE", url);
  }

  /** Đăng nhập dev (STAGING_TOOLS=1); trả về id tài khoản. */
  async login(email: string): Promise<number> {
    const r = await this.post("/api/auth/dev", { email });
    if (r.status !== 200) throw new Error(`Đăng nhập ${email}: ${r.status} ${JSON.stringify(r.body)}`);
    return Number(r.body.user.id);
  }
}

/** Thêm key Apify + Gemini giả vào kho key của Acme để tạo run bằng key của Acme. */
export async function seedAcmeKeys(admin: Client): Promise<void> {
  for (const [kind, value] of [["apifyToken", "apify_api_testtoken"], ["geminiApiKey", "AIzaTestKey123"]] as const) {
    const r = await admin.post("/api/acmeemca/kratos/acme-keys", { kind, value, label: "test" });
    if (r.status !== 201 && r.status !== 200) throw new Error(`Thêm key ${kind}: ${r.status} ${JSON.stringify(r.body)}`);
  }
}

export const DOUYIN = (n: number) => `https://www.douyin.com/video/74${String(n).padStart(17, "0")}`;

/** Đợi tới khi điều kiện đúng (tối đa `ms`). */
export async function until<T>(fn: () => Promise<T | null | undefined | false>, ms = 10_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error("Hết thời gian chờ");
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** Server HTTP giả nhận webhook cảnh báo. */
export async function webhookSink(): Promise<{ url: string; bodies: unknown[]; close(): Promise<void> }> {
  const bodies: unknown[] = [];
  const server: Server = createServer((req: IncomingMessage, res) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => {
      try {
        bodies.push(JSON.parse(data));
      } catch {
        bodies.push(data);
      }
      res.writeHead(200).end("ok");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as { port: number };
  return { url: `http://127.0.0.1:${port}/hook`, bodies, close: () => new Promise((r) => server.close(() => r())) };
}
