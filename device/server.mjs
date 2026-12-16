// Minimal local replacement for the Supabase auth endpoints the app actually calls.
// Implements: signup, password grant, refresh grant, getUser, updateUser (password),
// logout. Email-based flows (recover/verify/otp) answer 501: there is no email offline.
// The first account ever created becomes the store admin; later accounts stay sellers
// until the admin changes their role from the staff page.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import {
  DEVICE_SERVER_PORT, HOST, signJwt, verifyJwt, hashPassword, verifyPassword, newRefreshToken,
} from "./config.mjs";

import { verifyLicence, readEmbeddedPublicKey } from "./licence.mjs";

const ROOT_DIR = path.dirname(path.dirname(new URL(import.meta.url).pathname));
const ACCESS_TOKEN_SECONDS = 12 * 60 * 60; // a full workday; the app refreshes silently
const REFRESH_TOKEN_DAYS = 30;

function toUser(row) {
  return {
    id: row.id,
    aud: "authenticated",
    role: "authenticated",
    email: row.email || "",
    email_confirmed_at: row.created_at,
    phone: "",
    confirmed_at: row.created_at,
    last_sign_in_at: row.created_at,
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: row.raw_user_meta_data || {},
    identities: [],
    created_at: row.created_at,
    updated_at: row.created_at,
  };
}

function sessionFor(userRow) {
  const iat = Math.floor(Date.now() / 1000);
  const access_token = signJwt({
    sub: userRow.id,
    email: userRow.email,
    role: "authenticated",
    aud: "authenticated",
    iss: "shop-device",
    iat,
    exp: iat + ACCESS_TOKEN_SECONDS,
  });
  return {
    access_token,
    token_type: "bearer",
    expires_in: ACCESS_TOKEN_SECONDS,
    expires_at: iat + ACCESS_TOKEN_SECONDS,
    refresh_token: newRefreshToken(),
    user: toUser(userRow),
  };
}

const json = (res, status, body) => {
  const data = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(data) });
  res.end(data);
};
const authError = (res, status, code, msg) => json(res, status, { code: status, error_code: code, msg, message: msg });

const readBody = (req) => new Promise((resolve, reject) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    if (!chunks.length) return resolve({});
    try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))); }
    catch (e) { reject(e); }
  });
  req.on("error", reject);
});

export function startDeviceServer(db, dataDir, options = {}) {
  const cloudLogin = options.cloudLogin || null; // async (email, password) => true | false | null (unreachable)
  // PGlite is one session shared with PostgREST's socket. If PostgREST leaves a
  // transaction aborted or read-only (its startup probes can), the next auth write
  // would fail with a 500 and the login button would look dead. Clear it, retry once.
  async function write(fn) {
    try {
      return await fn();
    } catch (e) {
      if (e && (e.code === "25P02" || e.code === "25006")) {
        try { await db.exec("rollback"); } catch (_e) { /* nothing open */ }
        return await fn();
      }
      throw e;
    }
  }
  const assetsDir = dataDir ? path.join(dataDir, "assets") : null;
  if (assetsDir) fs.mkdirSync(assetsDir, { recursive: true });
  const LOGO_EXT = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
  const readRaw = (req, limit) => new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => { size += c.length; if (size > limit) { reject(new Error("too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
  const findUserByEmail = async (email) => {
    const { rows } = await db.query("select * from auth.users where lower(email)=lower($1) limit 1", [email]);
    return rows[0] || null;
  };
  const findUserById = async (id) => {
    const { rows } = await db.query("select * from auth.users where id=$1 limit 1", [id]);
    return rows[0] || null;
  };
  const bearerPayload = (req) => {
    const header = req.headers.authorization || "";
    if (!header.startsWith("Bearer ")) return null;
    return verifyJwt(header.slice(7));
  };
  const issueSession = async (userRow) => {
    const session = sessionFor(userRow);
    const expires = new Date(Date.now() + REFRESH_TOKEN_DAYS * 86400 * 1000).toISOString();
    await write(() => db.query("insert into auth.refresh_tokens(token, user_id, expires_at) values ($1,$2,$3)", [session.refresh_token, userRow.id, expires]));
    return session;
  };

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${HOST}`);
      const pathname = url.pathname;
      const method = req.method || "GET";

      if (pathname === "/health") return json(res, 200, { ok: true });

      // Sync status for the on-screen badge: pending count, connection, last result.
      if (pathname === "/device/status" && method === "GET") {
        const pending = await db.query("select count(*)::int as c from public.device_outbox where synced_at is null")
          .catch(() => ({ rows: [{ c: 0 }] }));
        const st = await db.query("select online, last_ok_at, last_attempt_at, last_error from public.device_sync_state where id = 1")
          .catch(() => ({ rows: [] }));
        const row = st.rows[0] || {};
        return json(res, 200, {
          pending: pending.rows[0] ? pending.rows[0].c : 0,
          online: Boolean(row.online),
          lastOkAt: row.last_ok_at || null,
          lastAttemptAt: row.last_attempt_at || null,
          lastError: row.last_error || null,
        });
      }

      // First-run setup state. Localhost-only by construction; reveals nothing but a boolean.
      if (pathname === "/setup-status" && method === "GET") {
        const { rows } = await db.query("select count(*)::int n from auth.users");
        return json(res, 200, { configured: rows[0].n > 0 });
      }

      // Buyer-supplied setup assets (the store logo). Written once through the wizard,
      // served to the app through the Next rewrite so everything stays same-origin.
      if (pathname === "/device-assets/logo" && method === "POST") {
        if (!assetsDir) return authError(res, 500, "internal_error", "assets unavailable");
        const ext = LOGO_EXT[req.headers["content-type"] || ""];
        if (!ext) return authError(res, 415, "unsupported_type", "الشعار يجب أن يكون PNG أو JPG أو WebP");
        let body;
        try { body = await readRaw(req, 5 * 1024 * 1024); }
        catch { return authError(res, 413, "too_large", "حجم الشعار أكبر من 5 ميجا"); }
        if (!body.length) return authError(res, 422, "empty_file", "ملف الشعار فارغ");
        for (const old of fs.readdirSync(assetsDir)) if (old.startsWith("logo.")) fs.unlinkSync(path.join(assetsDir, old));
        fs.writeFileSync(path.join(assetsDir, `logo.${ext}`), body);
        return json(res, 200, { path: `/device-assets/logo.${ext}` });
      }
      if (pathname.startsWith("/device-assets/") && method === "GET") {
        const name = pathname.slice("/device-assets/".length);
        if (!/^logo\.(png|jpg|webp)$/.test(name) || !assetsDir) return authError(res, 404, "not_found", "Not found");
        const file = path.join(assetsDir, name);
        if (!fs.existsSync(file)) return authError(res, 404, "not_found", "Not found");
        const types = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };
        res.writeHead(200, { "content-type": types[name.split(".")[1]], "cache-control": "no-cache" });
        return fs.createReadStream(file).pipe(res);
      }


      // Device licence: the app's /licence page and every gate read this.
      // GET reports the current seal; POST stores a key after checking its signature.
      if (pathname === "/auth/v1/device-licence") {
        const keyFile = path.join(
          dataDir || path.join(ROOT_DIR, ".device-data"),
          "licence-key.txt",
        );
        const readStored = () => {
          try { return fs.readFileSync(keyFile, "utf8").trim(); } catch { return ""; }
        };
        const statusFor = (key) => {
          const pub = readEmbeddedPublicKey();
          if (!key) return { licensed: false, reason: "missing", shop: null, publicKey: Boolean(pub) };
          const out = verifyLicence(key, pub);
          return {
            licensed: Boolean(out.valid),
            reason: out.reason,
            shop: (out.payload && out.payload.shop) || null,
            buyer: (out.payload && out.payload.buyer) || null,
            expires: (out.payload && out.payload.expires) || null,
            publicKey: Boolean(pub),
          };
        };
        if (method === "GET") return json(res, 200, statusFor(readStored()));
        if (method === "POST") {
          const body = await readBody(req);
          const key = String((body && body.key) || "").trim();
          const status = statusFor(key);
          if (!status.licensed) {
            const messages = {
              malformed: "صيغة المفتاح غير صحيحة. انسخ المفتاح كاملًا كما وصلك.",
              "bad-signature": "هذا المفتاح لا يخص هذا البرنامج أو تم تعديله.",
              expired: "انتهت صلاحية هذا الترخيص. تواصل مع البائع لتجديده.",
              "no-public-key": "هذه النسخة لم تُبنَ بمفتاح ترخيص، فلا يمكن تفعيلها.",
              "no-shop-name": "المفتاح لا يحتوي على اسم المحل. تواصل مع البائع.",
              "unsupported-version": "المفتاح من إصدار آخر. اطلب مفتاحًا جديدًا.",
              "bad-expiry": "تاريخ انتهاء الترخيص غير صالح.",
              missing: "أدخل مفتاح الترخيص.",
            };
            return json(res, 400, { ...status, message: messages[status.reason] || "تعذر التحقق من المفتاح." });
          }
          fs.mkdirSync(path.dirname(keyFile), { recursive: true });
          fs.writeFileSync(keyFile, key, { mode: 0o600 });
          return json(res, 200, { ...status, message: "الترخيص سليم." });
        }
      }

      if (pathname === "/device/v1/bootstrap" && method === "POST") {
        // This server only binds to 127.0.0.1. The local login screen calls this after
        // registering the device, so the shop snapshot is loaded before the first sign-in.
        const { bootstrapFromCloud } = await import("./bootstrap.mjs");
        const result = await bootstrapFromCloud({
          db,
          configPath: path.join(dataDir, "cloud-sync.json"),
          dataDir,
          log: (message) => console.log("[device-bootstrap]", message),
        });
        const status = result.loaded || result.accountsSynced > 0 || result.reason === "already has data" ? 200 : 503;
        return json(res, status, result);
      }

      if (pathname === "/auth/v1/signup" && method === "POST") {
        const body = await readBody(req);
        const email = String(body.email || "").trim();
        const password = String(body.password || "");
        if (!email || !password) return authError(res, 422, "validation_failed", "البريد وكلمة السر مطلوبان");
        if (password.length < 6) return authError(res, 422, "weak_password", "كلمة السر يجب ألا تقل عن 6 أحرف");
        if (await findUserByEmail(email)) return authError(res, 422, "user_already_exists", "هذا البريد مسجل بالفعل");
        const meta = body.data && typeof body.data === "object" ? body.data : {};
        const { rows } = await db.query(
          "insert into auth.users(email, encrypted_password, raw_user_meta_data) values ($1,$2,$3) returning *",
          [email, hashPassword(password), JSON.stringify(meta)],
        );
        const user = rows[0];
        // The handle_new_user trigger already made the profile. First account on the
        // device runs the shop: make it admin. Everyone after stays a seller.
        const count = await db.query("select count(*)::int n from auth.users");
        if (count.rows[0].n === 1) {
          // The owner who just ran setup is active from the first second. Migration 0097 makes
          // every new profile inert by default, which is right for staff and wrong for this one.
          await db.query("update public.profiles set role='admin', is_active=true where id=$1", [user.id]);
        }
        return json(res, 200, await issueSession(user));
      }

      if (pathname === "/auth/v1/token" && method === "POST") {
        const grant = url.searchParams.get("grant_type");
        const body = await readBody(req);
        if (grant === "password") {
          const user = await findUserByEmail(String(body.email || ""));
          const typed = String(body.password || "");
          let ok = !!user && verifyPassword(typed, user.encrypted_password);
          let cloudUnavailable = false;
          if (user && !ok && cloudLogin) {
            // First sign-in on this laptop, or the password was changed on the website:
            // ask the cloud once, then keep the new hash locally for offline use.
            const verdict = await cloudLogin(String(body.email || ""), typed).catch(() => null);
            if (verdict === true) {
              await db.query("update auth.users set encrypted_password=$1 where id=$2", [hashPassword(typed), user.id]);
              ok = true;
            } else if (verdict === null) {
              cloudUnavailable = true;
            }
          }
          if (!ok && cloudUnavailable) {
            return authError(res, 503, "cloud_unavailable", "تعذر الاتصال بخدمة التحقق السحابية. تأكد من اتصال الإنترنت وتسجيل الجهاز ثم حاول مرة أخرى.");
          }
          if (!ok) {
            return authError(res, 400, "invalid_credentials", "بيانات الدخول غير صحيحة");
          }
          return json(res, 200, await issueSession(user));
        }
        if (grant === "refresh_token") {
          const token = String(body.refresh_token || "");
          const { rows } = await db.query(
            "select * from auth.refresh_tokens where token=$1 and not revoked and expires_at > now() limit 1",
            [token],
          );
          if (!rows[0]) return authError(res, 400, "invalid_grant", "انتهت الجلسة، سجل الدخول من جديد");
          const user = await findUserById(rows[0].user_id);
          if (!user) return authError(res, 400, "invalid_grant", "انتهت الجلسة، سجل الدخول من جديد");
          return json(res, 200, await issueSession(user));
        }
        return authError(res, 400, "invalid_grant", "Unsupported grant type");
      }

      if (pathname === "/auth/v1/user" && method === "GET") {
        const payload = bearerPayload(req);
        if (!payload || !payload.sub) return authError(res, 403, "invalid_token", "الجلسة غير صالحة");
        const user = await findUserById(payload.sub);
        if (!user) return authError(res, 403, "invalid_token", "الجلسة غير صالحة");
        return json(res, 200, toUser(user));
      }

      if (pathname === "/auth/v1/user" && method === "PUT") {
        const payload = bearerPayload(req);
        if (!payload || !payload.sub) return authError(res, 403, "invalid_token", "الجلسة غير صالحة");
        const body = await readBody(req);
        const user = await findUserById(payload.sub);
        if (!user) return authError(res, 403, "invalid_token", "الجلسة غير صالحة");
        if (body.password) {
          if (String(body.password).length < 6) return authError(res, 422, "weak_password", "كلمة السر يجب ألا تقل عن 6 أحرف");
          await db.query("update auth.users set encrypted_password=$1 where id=$2", [hashPassword(String(body.password)), user.id]);
        }
        if (body.data && typeof body.data === "object") {
          await db.query("update auth.users set raw_user_meta_data = coalesce(raw_user_meta_data,'{}'::jsonb) || $2::jsonb where id=$1", [user.id, JSON.stringify(body.data)]);
        }
        return json(res, 200, toUser(await findUserById(user.id)));
      }

      if (pathname === "/auth/v1/logout" && method === "POST") {
        const payload = bearerPayload(req);
        if (payload && payload.sub) {
          await write(() => db.query("update auth.refresh_tokens set revoked=true where user_id=$1", [payload.sub]));
        }
        res.writeHead(204);
        return res.end();
      }

      if (["/auth/v1/recover", "/auth/v1/verify", "/auth/v1/otp"].includes(pathname)) {
        return authError(res, 501, "not_available_offline", "هذه الخاصية تحتاج إنترنت وهي غير متاحة على نسخة الجهاز");
      }

      return authError(res, 404, "not_found", "Not found");
    } catch (error) {
      console.error("[device-server]", error);
      return authError(res, 500, "internal_error", "خطأ داخلي");
    }
  });

  return new Promise((resolve) => {
    server.listen(DEVICE_SERVER_PORT, HOST, () => {
      console.log(`[device-server] auth on http://${HOST}:${DEVICE_SERVER_PORT}/auth/v1`);
      resolve(server);
    });
  });
}
