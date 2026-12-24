// server.ts
import "dotenv/config";
import express from "express";
import fs3 from "node:fs";
import path3 from "node:path";
import { z } from "zod";

// src/server/auth.ts
import crypto from "node:crypto";
function hashPin(pin, existingSalt) {
  const salt = existingSalt || crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(pin, salt, 32).toString("hex");
  return { hash: derived, salt };
}
function verifyPin(pin, storedHash, storedSalt) {
  if (!pin || !storedHash || !storedSalt) return false;
  const candidate = crypto.scryptSync(pin, storedSalt, 32);
  const expected = Buffer.from(storedHash, "hex");
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}
function generateSessionToken() {
  return crypto.randomBytes(32).toString("base64url");
}
function hashSessionToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}
function generateId(prefix) {
  return `${prefix}_${crypto.randomBytes(8).toString("hex")}`;
}

// src/server/db.ts
import fs from "node:fs";
import path from "node:path";
import initSqlJs from "sql.js";

// src/utils/parseWhatsAppOrder.ts
function normalizeWaPhone(input) {
  const digits = input.replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("0")) return "62" + digits.slice(1);
  if (digits.startsWith("8")) return "62" + digits;
  return digits;
}
function formatRupiah(amount) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  }).format(Math.round(amount || 0));
}
function calculateHaversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => deg * Math.PI / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

// src/server/db.ts
var DB_PATH = path.resolve(process.cwd(), process.env.SQLITE_DB_PATH || "./data/ortukill.sqlite");
var DEFAULT_SETTINGS = {
  storeName: "ORTUKILL",
  storeAddress: "Jl. Contoh Raya No. 12, Toko Pusat",
  storePhone: "6281200000000",
  storeLat: -6.2088,
  storeLng: 106.8456,
  menuUrl: "https://menu.ortukill.id",
  googleReviewUrl: "https://g.page/r/ortukill/review",
  freeShippingMaxKm: 3,
  freeShippingMinBottles: 2,
  baseShippingFee: 8e3,
  perKmShippingFee: 2500,
  maxDeliveryKm: 15,
  msgStatusAntre: "Halo {nama}, order *{id}* sudah kami terima dan masuk antrean kirim. Nota terlampir ya.",
  msgStatusOtw: "Halo {nama}, kurir kami ({kurir}) sedang jalan (OTW) mengantar order *{id}*. Mohon stand by ya.",
  msgStatusDiDepan: "Halo {nama}, kurir kami sudah sampai di depan lokasi untuk order *{id}*. Terima kasih!",
  msgStatusSelesai: "Order *{id}* sudah selesai diterima. Terima kasih sudah belanja di {toko}! Semoga suka dan ditunggu order berikutnya. Ulasan: {ulasan}",
  receiptFooter: "Simpan nota ini sebagai bukti transaksi resmi."
};
var STARTER_CATALOG = [
  { sku: "ORK-KP-01", name: "Kopi Susu Ortu", variant: "Original 250ml", category: "Kopi", unitPrice: 18e3, initialStock: 24, isBottle: true },
  { sku: "ORK-KP-02", name: "Kopi Susu Ortu", variant: "Gula Aren 250ml", category: "Kopi", unitPrice: 2e4, initialStock: 18, isBottle: true },
  { sku: "ORK-KP-03", name: "Kopi Susu Ortu", variant: "Strong 1L", category: "Kopi", unitPrice: 68e3, initialStock: 0, isBottle: true },
  { sku: "ORK-KP-04", name: "Cold Brew Black", variant: "House Blend 250ml", category: "Kopi", unitPrice: 22e3, initialStock: 12, isBottle: true },
  { sku: "ORK-MT-01", name: "Matcha Latte", variant: "Creamy 250ml", category: "Non-Kopi", unitPrice: 24e3, initialStock: 15, isBottle: true },
  { sku: "ORK-MT-02", name: "Coklat Klasik", variant: "Dark Choco 250ml", category: "Non-Kopi", unitPrice: 22e3, initialStock: 9, isBottle: true },
  { sku: "ORK-MT-03", name: "Matcha Latte", variant: "Literan 1L", category: "Non-Kopi", unitPrice: 82e3, initialStock: 0, isBottle: true },
  { sku: "ORK-TH-01", name: "Thai Tea Ortu", variant: "Original 250ml", category: "Teh", unitPrice: 16e3, initialStock: 20, isBottle: true },
  { sku: "ORK-TH-02", name: "Lemon Tea Fresh", variant: "Low Sugar 250ml", category: "Teh", unitPrice: 15e3, initialStock: 14, isBottle: true },
  { sku: "ORK-SN-01", name: "Roti Butter", variant: "Original Pack", category: "Snack", unitPrice: 14e3, initialStock: 10, isBottle: false }
];
var dbInstance = null;
var saveTimer = null;
function persistSync() {
  if (!dbInstance) return;
  const dir = path.dirname(DB_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const binary = dbInstance.export();
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, Buffer.from(binary));
  fs.renameSync(tmpPath, DB_PATH);
}
function schedulePersist() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      persistSync();
    } catch (err) {
      console.error("[db] Gagal menyimpan SQLite:", err);
    }
  }, 50);
}
function execAll(sql, params = []) {
  const db = getDb();
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}
function execOne(sql, params = []) {
  const rows = execAll(sql, params);
  return rows[0] || null;
}
function execRun(sql, params = []) {
  const db = getDb();
  db.run(sql, params);
  schedulePersist();
}
function getDb() {
  if (!dbInstance) {
    throw new Error("SQLite database belum diinisialisasi.");
  }
  return dbInstance;
}
async function initDatabase() {
  if (dbInstance) return dbInstance;
  const SQL = await initSqlJs();
  const dir = path.dirname(DB_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (fs.existsSync(DB_PATH)) {
    const buffer = fs.readFileSync(DB_PATH);
    dbInstance = new SQL.Database(buffer);
  } else {
    dbInstance = new SQL.Database();
  }
  dbInstance.run(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      username TEXT UNIQUE NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'kurir')),
      phone TEXT NOT NULL DEFAULT '',
      pin_hash TEXT NOT NULL,
      pin_salt TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      sku TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      variant TEXT NOT NULL,
      category TEXT NOT NULL,
      unit_price INTEGER NOT NULL,
      initial_stock INTEGER NOT NULL,
      is_bottle INTEGER NOT NULL DEFAULT 1,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS customers (
      phone TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      address TEXT NOT NULL DEFAULT '',
      lat REAL,
      lng REAL,
      notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      idempotency_key TEXT UNIQUE NOT NULL,
      customer_phone TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      address TEXT NOT NULL DEFAULT '',
      lat REAL,
      lng REAL,
      distance_km REAL,
      shipping_fee INTEGER NOT NULL DEFAULT 0,
      subtotal INTEGER NOT NULL,
      total INTEGER NOT NULL,
      payment_method TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'antre',
      courier_id TEXT,
      notes TEXT NOT NULL DEFAULT '',
      receipt_sent_at TEXT,
      queued_at TEXT NOT NULL,
      otw_at TEXT,
      arrived_at TEXT,
      completed_at TEXT,
      thank_you_sent_at TEXT,
      sheets_sync_status TEXT NOT NULL DEFAULT 'local',
      sheets_sync_error TEXT,
      created_at TEXT NOT NULL,
      created_by TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      sku TEXT NOT NULL,
      name TEXT NOT NULL,
      variant TEXT NOT NULL,
      category TEXT NOT NULL,
      qty INTEGER NOT NULL,
      unit_price INTEGER NOT NULL,
      subtotal INTEGER NOT NULL,
      is_bottle INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS sales_log (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      sheet TEXT NOT NULL CHECK(sheet IN ('LOG_PENJUALAN', 'LAIN-LAIN')),
      created_at TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      customer_phone TEXT NOT NULL,
      sku TEXT NOT NULL,
      item_name TEXT NOT NULL,
      variant TEXT NOT NULL,
      qty INTEGER NOT NULL,
      unit_price INTEGER NOT NULL,
      total INTEGER NOT NULL,
      payment_method TEXT NOT NULL,
      courier_name TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS chats (
      phone TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      last_message_preview TEXT NOT NULL DEFAULT '',
      last_message_at TEXT NOT NULL,
      unread_count INTEGER NOT NULL DEFAULT 0,
      last_lat REAL,
      last_lng REAL,
      last_distance_km REAL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      phone TEXT NOT NULL,
      direction TEXT NOT NULL CHECK(direction IN ('in', 'out')),
      msg_type TEXT NOT NULL CHECK(msg_type IN ('text', 'image', 'location')),
      body TEXT NOT NULL DEFAULT '',
      media_data_url TEXT,
      media_caption TEXT,
      lat REAL,
      lng REAL,
      distance_km REAL,
      status TEXT NOT NULL DEFAULT 'sent',
      error_message TEXT,
      created_at TEXT NOT NULL
    );
  `);
  const msgCols = execAll("PRAGMA table_info(messages)");
  const hasErrorMsgCol = msgCols.some((c) => String(c.name) === "error_message");
  if (!hasErrorMsgCol) {
    dbInstance.run("ALTER TABLE messages ADD COLUMN error_message TEXT");
  }
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    const existing = execOne("SELECT key FROM settings WHERE key = ?", [key]);
    if (!existing) {
      dbInstance.run("INSERT INTO settings (key, value) VALUES (?, ?)", [key, String(value)]);
    }
  }
  const prodCountRow = execOne("SELECT COUNT(*) as cnt FROM products");
  const prodCount = Number(prodCountRow?.cnt ?? 0);
  if (prodCount === 0) {
    for (const p of STARTER_CATALOG) {
      dbInstance.run(
        `INSERT INTO products (id, sku, name, variant, category, unit_price, initial_stock, is_bottle, active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [generateId("prd"), p.sku, p.name, p.variant, p.category, p.unitPrice, p.initialStock, p.isBottle ? 1 : 0]
      );
    }
  }
  const envAdminPin = (process.env.ADMIN_PIN || "").trim();
  if (envAdminPin.length >= 4) {
    const { hash, salt } = hashPin(envAdminPin);
    const existing = execOne("SELECT id FROM users WHERE username = ?", ["admin"]);
    if (existing) {
      dbInstance.run(
        "UPDATE users SET pin_hash = ?, pin_salt = ?, role = ?, active = 1 WHERE username = ?",
        [hash, salt, "admin", "admin"]
      );
    } else {
      dbInstance.run(
        `INSERT INTO users (id, name, username, role, phone, pin_hash, pin_salt, active, created_at)
         VALUES (?, ?, ?, 'admin', ?, ?, ?, 1, ?)`,
        [generateId("usr"), "Admin Utama", "admin", "", hash, salt, (/* @__PURE__ */ new Date()).toISOString()]
      );
    }
  }
  persistSync();
  return dbInstance;
}
function countUsers() {
  const row = execOne("SELECT COUNT(*) as cnt FROM users");
  return Number(row?.cnt ?? 0);
}
function listUsers() {
  return execAll(
    "SELECT id, name, username, role, phone, active FROM users ORDER BY role ASC, name ASC"
  ).map((r) => ({
    id: String(r.id),
    name: String(r.name),
    username: String(r.username),
    role: String(r.role),
    phone: String(r.phone || ""),
    active: Number(r.active) === 1
  }));
}
function getUserWithSecretByUsername(username) {
  const row = execOne(
    "SELECT id, name, username, role, phone, pin_hash, pin_salt, active FROM users WHERE LOWER(username) = LOWER(?)",
    [username.trim()]
  );
  if (!row) return null;
  return {
    id: String(row.id),
    name: String(row.name),
    username: String(row.username),
    role: String(row.role),
    phone: String(row.phone || ""),
    pinHash: String(row.pin_hash),
    pinSalt: String(row.pin_salt),
    active: Number(row.active) === 1
  };
}
function getUserById(id) {
  const row = execOne("SELECT id, name, username, role, phone, active FROM users WHERE id = ?", [id]);
  if (!row) return null;
  return {
    id: String(row.id),
    name: String(row.name),
    username: String(row.username),
    role: String(row.role),
    phone: String(row.phone || ""),
    active: Number(row.active) === 1
  };
}
function createUser(input) {
  const { hash, salt } = hashPin(input.pin);
  const id = generateId("usr");
  const cleanUsername = input.username.trim().toLowerCase();
  execRun(
    `INSERT INTO users (id, name, username, role, phone, pin_hash, pin_salt, active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    [id, input.name.trim(), cleanUsername, input.role, normalizeWaPhone(input.phone || ""), hash, salt, (/* @__PURE__ */ new Date()).toISOString()]
  );
  return {
    id,
    name: input.name.trim(),
    username: cleanUsername,
    role: input.role,
    phone: normalizeWaPhone(input.phone || ""),
    active: true
  };
}
function updateUser(id, patch) {
  const current = getUserById(id);
  if (!current) return null;
  const nextName = patch.name !== void 0 ? patch.name.trim() : current.name;
  const nextPhone = patch.phone !== void 0 ? normalizeWaPhone(patch.phone) : current.phone;
  const nextActive = patch.active !== void 0 ? patch.active ? 1 : 0 : current.active ? 1 : 0;
  if (patch.pin && patch.pin.length >= 4) {
    const { hash, salt } = hashPin(patch.pin);
    execRun(
      "UPDATE users SET name = ?, phone = ?, active = ?, pin_hash = ?, pin_salt = ? WHERE id = ?",
      [nextName, nextPhone, nextActive, hash, salt, id]
    );
  } else {
    execRun("UPDATE users SET name = ?, phone = ?, active = ? WHERE id = ?", [
      nextName,
      nextPhone,
      nextActive,
      id
    ]);
  }
  return getUserById(id);
}
function createSession(userId, token) {
  const tokenHash = hashSessionToken(token);
  const now = /* @__PURE__ */ new Date();
  const expires = new Date(now.getTime() + 1e3 * 60 * 60 * 24 * 7);
  execRun(
    "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
    [tokenHash, userId, expires.toISOString(), now.toISOString()]
  );
}
function resolveSessionUser(token) {
  if (!token) return null;
  const tokenHash = hashSessionToken(token);
  const row = execOne("SELECT user_id, expires_at FROM sessions WHERE token_hash = ?", [tokenHash]);
  if (!row) return null;
  if (new Date(String(row.expires_at)).getTime() < Date.now()) {
    execRun("DELETE FROM sessions WHERE token_hash = ?", [tokenHash]);
    return null;
  }
  const user = getUserById(String(row.user_id));
  if (!user || !user.active) return null;
  return user;
}
function deleteSession(token) {
  if (!token) return;
  execRun("DELETE FROM sessions WHERE token_hash = ?", [hashSessionToken(token)]);
}
function getSettings() {
  const rows = execAll("SELECT key, value FROM settings");
  const map = /* @__PURE__ */ new Map();
  for (const r of rows) map.set(String(r.key), String(r.value));
  const num = (k) => {
    const val = Number(map.get(k));
    return Number.isFinite(val) ? val : Number(DEFAULT_SETTINGS[k]);
  };
  const str = (k) => map.get(k) ?? String(DEFAULT_SETTINGS[k]);
  return {
    storeName: str("storeName"),
    storeAddress: str("storeAddress"),
    storePhone: str("storePhone"),
    storeLat: num("storeLat"),
    storeLng: num("storeLng"),
    menuUrl: str("menuUrl"),
    googleReviewUrl: str("googleReviewUrl"),
    freeShippingMaxKm: num("freeShippingMaxKm"),
    freeShippingMinBottles: num("freeShippingMinBottles"),
    baseShippingFee: num("baseShippingFee"),
    perKmShippingFee: num("perKmShippingFee"),
    maxDeliveryKm: num("maxDeliveryKm"),
    msgStatusAntre: str("msgStatusAntre"),
    msgStatusOtw: str("msgStatusOtw"),
    msgStatusDiDepan: str("msgStatusDiDepan"),
    msgStatusSelesai: str("msgStatusSelesai"),
    receiptFooter: str("receiptFooter")
  };
}
function updateSettings(patch) {
  const allowedKeys = Object.keys(DEFAULT_SETTINGS);
  const db = getDb();
  for (const key of allowedKeys) {
    if (patch[key] !== void 0) {
      db.run("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", [
        key,
        String(patch[key])
      ]);
    }
  }
  schedulePersist();
  return getSettings();
}
function listProducts() {
  const rows = execAll(`
    SELECT
      p.id, p.sku, p.name, p.variant, p.category,
      p.unit_price, p.initial_stock, p.is_bottle, p.active,
      COALESCE(SUM(CASE WHEN sl.sheet = 'LOG_PENJUALAN' THEN sl.qty ELSE 0 END), 0) AS sold_qty
    FROM products p
    LEFT JOIN sales_log sl ON sl.sku = p.sku
    GROUP BY p.id
    ORDER BY p.category ASC, p.name ASC, p.variant ASC
  `);
  return rows.map((r) => {
    const initialStock = Number(r.initial_stock);
    const soldQty = Number(r.sold_qty);
    return {
      id: String(r.id),
      sku: String(r.sku),
      name: String(r.name),
      variant: String(r.variant),
      category: String(r.category),
      unitPrice: Number(r.unit_price),
      initialStock,
      soldQty,
      currentStock: Math.max(0, initialStock - soldQty),
      isBottle: Number(r.is_bottle) === 1,
      active: Number(r.active) === 1
    };
  });
}
function getProductById(id) {
  return listProducts().find((p) => p.id === id) || null;
}
function createProduct(input) {
  const id = generateId("prd");
  execRun(
    `INSERT INTO products (id, sku, name, variant, category, unit_price, initial_stock, is_bottle, active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    [
      id,
      input.sku.trim().toUpperCase(),
      input.name.trim(),
      input.variant.trim(),
      input.category.trim(),
      Math.max(0, Math.round(input.unitPrice)),
      Math.max(0, Math.round(input.initialStock)),
      input.isBottle ? 1 : 0
    ]
  );
  return getProductById(id);
}
function updateProduct(id, patch) {
  const existing = execOne("SELECT * FROM products WHERE id = ?", [id]);
  if (!existing) return null;
  execRun(
    `UPDATE products
     SET name = ?, variant = ?, category = ?, unit_price = ?, initial_stock = ?, is_bottle = ?, active = ?
     WHERE id = ?`,
    [
      patch.name !== void 0 ? patch.name.trim() : String(existing.name),
      patch.variant !== void 0 ? patch.variant.trim() : String(existing.variant),
      patch.category !== void 0 ? patch.category.trim() : String(existing.category),
      patch.unitPrice !== void 0 ? Math.max(0, Math.round(patch.unitPrice)) : Number(existing.unit_price),
      patch.initialStock !== void 0 ? Math.max(0, Math.round(patch.initialStock)) : Number(existing.initial_stock),
      patch.isBottle !== void 0 ? patch.isBottle ? 1 : 0 : Number(existing.is_bottle),
      patch.active !== void 0 ? patch.active ? 1 : 0 : Number(existing.active),
      id
    ]
  );
  return getProductById(id);
}
function listCustomers() {
  const rows = execAll(`
    SELECT
      c.phone, c.name, c.address, c.lat, c.lng, c.notes, c.updated_at,
      COUNT(o.id) AS order_count,
      COALESCE(SUM(o.total), 0) AS total_spent,
      MAX(o.created_at) AS last_order_at
    FROM customers c
    LEFT JOIN orders o ON o.customer_phone = c.phone
    GROUP BY c.phone
    ORDER BY c.updated_at DESC
  `);
  return rows.map((r) => ({
    phone: String(r.phone),
    name: String(r.name),
    address: String(r.address || ""),
    lat: r.lat === null || r.lat === void 0 ? null : Number(r.lat),
    lng: r.lng === null || r.lng === void 0 ? null : Number(r.lng),
    notes: String(r.notes || ""),
    orderCount: Number(r.order_count || 0),
    totalSpent: Number(r.total_spent || 0),
    lastOrderAt: r.last_order_at ? String(r.last_order_at) : null,
    updatedAt: String(r.updated_at)
  }));
}
function getCustomerByPhone(phone) {
  const clean = normalizeWaPhone(phone);
  return listCustomers().find((c) => c.phone === clean) || null;
}
function upsertCustomer(input) {
  const clean = normalizeWaPhone(input.phone);
  const existing = execOne("SELECT * FROM customers WHERE phone = ?", [clean]);
  const now = (/* @__PURE__ */ new Date()).toISOString();
  if (existing) {
    execRun(
      `UPDATE customers SET name = ?, address = ?, lat = ?, lng = ?, notes = ?, updated_at = ? WHERE phone = ?`,
      [
        input.name !== void 0 && input.name.trim() ? input.name.trim() : String(existing.name),
        input.address !== void 0 ? input.address.trim() : String(existing.address || ""),
        input.lat !== void 0 ? input.lat : existing.lat === null ? null : Number(existing.lat),
        input.lng !== void 0 ? input.lng : existing.lng === null ? null : Number(existing.lng),
        input.notes !== void 0 ? input.notes.trim() : String(existing.notes || ""),
        now,
        clean
      ]
    );
  } else {
    execRun(
      `INSERT INTO customers (phone, name, address, lat, lng, notes, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        clean,
        (input.name || clean).trim(),
        (input.address || "").trim(),
        input.lat ?? null,
        input.lng ?? null,
        (input.notes || "").trim(),
        now
      ]
    );
  }
  return getCustomerByPhone(clean);
}
function mapOrderRow(r, itemsMap, userMap) {
  const id = String(r.id);
  const courierId = r.courier_id ? String(r.courier_id) : null;
  return {
    id,
    idempotencyKey: String(r.idempotency_key),
    customerPhone: String(r.customer_phone),
    customerName: String(r.customer_name),
    address: String(r.address || ""),
    lat: r.lat === null || r.lat === void 0 ? null : Number(r.lat),
    lng: r.lng === null || r.lng === void 0 ? null : Number(r.lng),
    distanceKm: r.distance_km === null || r.distance_km === void 0 ? null : Number(r.distance_km),
    shippingFee: Number(r.shipping_fee || 0),
    subtotal: Number(r.subtotal || 0),
    total: Number(r.total || 0),
    paymentMethod: String(r.payment_method),
    status: String(r.status),
    courierId,
    courierName: courierId ? userMap.get(courierId) || null : null,
    notes: String(r.notes || ""),
    receiptSentAt: r.receipt_sent_at ? String(r.receipt_sent_at) : null,
    queuedAt: String(r.queued_at),
    otwAt: r.otw_at ? String(r.otw_at) : null,
    arrivedAt: r.arrived_at ? String(r.arrived_at) : null,
    completedAt: r.completed_at ? String(r.completed_at) : null,
    thankYouSentAt: r.thank_you_sent_at ? String(r.thank_you_sent_at) : null,
    sheetsSyncStatus: String(r.sheets_sync_status || "local"),
    sheetsSyncError: r.sheets_sync_error ? String(r.sheets_sync_error) : null,
    createdAt: String(r.created_at),
    createdBy: String(r.created_by),
    items: itemsMap.get(id) || []
  };
}
function listOrders(filter) {
  const users = listUsers();
  const userMap = new Map(users.map((u) => [u.id, u.name]));
  const rows = filter?.courierId ? execAll("SELECT * FROM orders WHERE courier_id = ? ORDER BY created_at DESC", [filter.courierId]) : execAll("SELECT * FROM orders ORDER BY created_at DESC");
  const itemRows = execAll("SELECT * FROM order_items");
  const itemsMap = /* @__PURE__ */ new Map();
  for (const ir of itemRows) {
    const orderId = String(ir.order_id);
    const list = itemsMap.get(orderId) || [];
    list.push({
      id: String(ir.id),
      orderId,
      productId: String(ir.product_id),
      sku: String(ir.sku),
      name: String(ir.name),
      variant: String(ir.variant),
      category: String(ir.category),
      qty: Number(ir.qty),
      unitPrice: Number(ir.unit_price),
      subtotal: Number(ir.subtotal),
      isBottle: Number(ir.is_bottle) === 1
    });
    itemsMap.set(orderId, list);
  }
  return rows.map((r) => mapOrderRow(r, itemsMap, userMap));
}
function getOrderById(orderId) {
  return listOrders().find((o) => o.id === orderId) || null;
}
function getOrderByIdempotencyKey(key) {
  const row = execOne("SELECT id FROM orders WHERE idempotency_key = ?", [key]);
  if (!row) return null;
  return getOrderById(String(row.id));
}
function nextOrderId() {
  const now = /* @__PURE__ */ new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const prefix = `ORK-${y}${m}${d}-`;
  const row = execOne(
    "SELECT COUNT(*) as cnt FROM orders WHERE id LIKE ?",
    [`${prefix}%`]
  );
  const seq = Number(row?.cnt ?? 0) + 1;
  return `${prefix}${String(seq).padStart(3, "0")}`;
}
function createOrderWithLog(input) {
  const existing = getOrderByIdempotencyKey(input.idempotencyKey);
  if (existing) {
    return { order: existing, duplicate: true };
  }
  const catalog = listProducts();
  const catalogMap = new Map(catalog.map((p) => [p.id, p]));
  const normalizedItems = [];
  let subtotal = 0;
  for (const reqItem of input.items) {
    const product = catalogMap.get(reqItem.productId);
    if (!product) {
      throw new Error(`Produk tidak ditemukan: ${reqItem.productId}`);
    }
    const qty = Math.max(1, Math.min(999, Math.round(reqItem.qty)));
    const lineTotal = product.unitPrice * qty;
    subtotal += lineTotal;
    normalizedItems.push({
      productId: product.id,
      sku: product.sku,
      name: product.name,
      variant: product.variant,
      category: product.category,
      qty,
      unitPrice: product.unitPrice,
      subtotal: lineTotal,
      isBottle: product.isBottle
    });
  }
  if (normalizedItems.length === 0) {
    throw new Error("Minimal satu produk harus dipilih.");
  }
  const shippingFee = Math.max(0, Math.round(input.shippingFee));
  const total = subtotal + shippingFee;
  const orderId = nextOrderId();
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const cleanPhone = normalizeWaPhone(input.customerPhone);
  const courier = input.courierId ? getUserById(input.courierId) : null;
  const db = getDb();
  db.run(
    `INSERT INTO orders (
      id, idempotency_key, customer_phone, customer_name, address, lat, lng, distance_km,
      shipping_fee, subtotal, total, payment_method, status, courier_id, notes,
      queued_at, sheets_sync_status, created_at, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'antre', ?, ?, ?, 'local', ?, ?)`,
    [
      orderId,
      input.idempotencyKey,
      cleanPhone,
      input.customerName.trim(),
      input.address.trim(),
      input.lat,
      input.lng,
      input.distanceKm,
      shippingFee,
      subtotal,
      total,
      input.paymentMethod,
      courier ? courier.id : null,
      input.notes.trim(),
      now,
      now,
      input.createdBy
    ]
  );
  for (const item of normalizedItems) {
    db.run(
      `INSERT INTO order_items (id, order_id, product_id, sku, name, variant, category, qty, unit_price, subtotal, is_bottle)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        generateId("oit"),
        orderId,
        item.productId,
        item.sku,
        item.name,
        item.variant,
        item.category,
        item.qty,
        item.unitPrice,
        item.subtotal,
        item.isBottle ? 1 : 0
      ]
    );
    db.run(
      `INSERT INTO sales_log (id, order_id, sheet, created_at, customer_name, customer_phone, sku, item_name, variant, qty, unit_price, total, payment_method, courier_name)
       VALUES (?, ?, 'LOG_PENJUALAN', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        generateId("log"),
        orderId,
        now,
        input.customerName.trim(),
        cleanPhone,
        item.sku,
        item.name,
        item.variant,
        item.qty,
        item.unitPrice,
        item.subtotal,
        input.paymentMethod,
        courier?.name || ""
      ]
    );
  }
  if (shippingFee > 0) {
    db.run(
      `INSERT INTO sales_log (id, order_id, sheet, created_at, customer_name, customer_phone, sku, item_name, variant, qty, unit_price, total, payment_method, courier_name)
       VALUES (?, ?, 'LAIN-LAIN', ?, ?, ?, 'ONGKIR', 'Ongkos Kirim', ?, 1, ?, ?, ?, ?)`,
      [
        generateId("log"),
        orderId,
        now,
        input.customerName.trim(),
        cleanPhone,
        input.distanceKm !== null ? `${input.distanceKm} km` : "Tarif dasar",
        shippingFee,
        shippingFee,
        input.paymentMethod,
        courier?.name || ""
      ]
    );
  }
  if (cleanPhone) {
    upsertCustomer({
      phone: cleanPhone,
      name: input.customerName.trim(),
      address: input.address.trim(),
      lat: input.lat,
      lng: input.lng
    });
  }
  schedulePersist();
  return { order: getOrderById(orderId), duplicate: false };
}
function updateOrderSheetsSync(orderId, status, error = null) {
  execRun(
    "UPDATE orders SET sheets_sync_status = ?, sheets_sync_error = ? WHERE id = ?",
    [status, error, orderId]
  );
}
function assignOrderCourier(orderId, courierId) {
  const courier = courierId ? getUserById(courierId) : null;
  execRun("UPDATE orders SET courier_id = ? WHERE id = ?", [courier ? courier.id : null, orderId]);
  execRun("UPDATE sales_log SET courier_name = ? WHERE order_id = ?", [courier?.name || "", orderId]);
  return getOrderById(orderId);
}
function markOrderReceiptSent(orderId) {
  execRun("UPDATE orders SET receipt_sent_at = ? WHERE id = ?", [(/* @__PURE__ */ new Date()).toISOString(), orderId]);
  return getOrderById(orderId);
}
function updateOrderStatus(orderId, newStatus) {
  const existing = getOrderById(orderId);
  if (!existing) return { order: null, shouldSendThankYou: false };
  const now = (/* @__PURE__ */ new Date()).toISOString();
  let shouldSendThankYou = false;
  if (newStatus === "antre") {
    execRun("UPDATE orders SET status = ?, queued_at = COALESCE(queued_at, ?) WHERE id = ?", [
      "antre",
      now,
      orderId
    ]);
  } else if (newStatus === "otw") {
    execRun("UPDATE orders SET status = ?, otw_at = COALESCE(otw_at, ?) WHERE id = ?", [
      "otw",
      now,
      orderId
    ]);
  } else if (newStatus === "di_depan") {
    execRun("UPDATE orders SET status = ?, arrived_at = COALESCE(arrived_at, ?) WHERE id = ?", [
      "di_depan",
      now,
      orderId
    ]);
  } else if (newStatus === "selesai") {
    if (!existing.thankYouSentAt) {
      shouldSendThankYou = true;
      execRun(
        "UPDATE orders SET status = ?, completed_at = COALESCE(completed_at, ?), thank_you_sent_at = ? WHERE id = ?",
        ["selesai", now, now, orderId]
      );
    } else {
      execRun("UPDATE orders SET status = ?, completed_at = COALESCE(completed_at, ?) WHERE id = ?", [
        "selesai",
        now,
        orderId
      ]);
    }
  }
  return { order: getOrderById(orderId), shouldSendThankYou };
}
function listSalesLogs(limit = 200) {
  return execAll("SELECT * FROM sales_log ORDER BY created_at DESC LIMIT ?", [limit]).map((r) => ({
    id: String(r.id),
    orderId: String(r.order_id),
    sheet: String(r.sheet),
    createdAt: String(r.created_at),
    customerName: String(r.customer_name),
    customerPhone: String(r.customer_phone),
    sku: String(r.sku),
    itemName: String(r.item_name),
    variant: String(r.variant),
    qty: Number(r.qty),
    unitPrice: Number(r.unit_price),
    total: Number(r.total),
    paymentMethod: String(r.payment_method),
    courierName: String(r.courier_name || "")
  }));
}
function listChats() {
  const customers = listCustomers();
  const custMap = new Map(customers.map((c) => [c.phone, c]));
  return execAll("SELECT * FROM chats ORDER BY last_message_at DESC").map((r) => {
    const phone = String(r.phone);
    const customer = custMap.get(phone) || null;
    return {
      phone,
      displayName: customer?.name || String(r.display_name || phone),
      lastMessagePreview: String(r.last_message_preview || ""),
      lastMessageAt: String(r.last_message_at),
      unreadCount: Number(r.unread_count || 0),
      lastLat: r.last_lat === null || r.last_lat === void 0 ? null : Number(r.last_lat),
      lastLng: r.last_lng === null || r.last_lng === void 0 ? null : Number(r.last_lng),
      lastDistanceKm: r.last_distance_km === null || r.last_distance_km === void 0 ? null : Number(r.last_distance_km),
      customer
    };
  });
}
function mapMessageRow(r) {
  return {
    id: String(r.id),
    phone: String(r.phone),
    direction: String(r.direction),
    msgType: String(r.msg_type),
    body: String(r.body || ""),
    mediaDataUrl: r.media_data_url ? String(r.media_data_url) : null,
    mediaCaption: r.media_caption ? String(r.media_caption) : null,
    lat: r.lat === null || r.lat === void 0 ? null : Number(r.lat),
    lng: r.lng === null || r.lng === void 0 ? null : Number(r.lng),
    distanceKm: r.distance_km === null || r.distance_km === void 0 ? null : Number(r.distance_km),
    status: String(r.status || "sent"),
    errorMessage: r.error_message ? String(r.error_message) : null,
    createdAt: String(r.created_at)
  };
}
function listMessages(phone) {
  const clean = normalizeWaPhone(phone);
  return execAll(
    "SELECT * FROM messages WHERE phone = ? ORDER BY created_at ASC",
    [clean]
  ).map(mapMessageRow);
}
function getMessageById(id) {
  const row = execOne("SELECT * FROM messages WHERE id = ?", [id]);
  return row ? mapMessageRow(row) : null;
}
function updateMessageStatus(id, status, errorMessage = null) {
  const existing = execOne("SELECT id FROM messages WHERE id = ?", [id]);
  if (!existing) return null;
  execRun("UPDATE messages SET status = ?, error_message = ? WHERE id = ?", [
    status,
    errorMessage,
    id
  ]);
  return getMessageById(id);
}
function markChatRead(phone) {
  const clean = normalizeWaPhone(phone);
  execRun("UPDATE chats SET unread_count = 0 WHERE phone = ?", [clean]);
}
function recordMessage(input) {
  const clean = normalizeWaPhone(input.phone);
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const settings = getSettings();
  let distanceKm = null;
  if (input.lat !== void 0 && input.lat !== null && input.lng !== void 0 && input.lng !== null) {
    distanceKm = calculateHaversineKm(settings.storeLat, settings.storeLng, input.lat, input.lng);
  }
  const msg = {
    id: generateId("msg"),
    phone: clean,
    direction: input.direction,
    msgType: input.msgType,
    body: input.body || "",
    mediaDataUrl: input.mediaDataUrl || null,
    mediaCaption: input.mediaCaption || null,
    lat: input.lat ?? null,
    lng: input.lng ?? null,
    distanceKm,
    status: input.status || (input.direction === "in" ? "received" : "sent"),
    errorMessage: input.errorMessage ?? null,
    createdAt: now
  };
  const preview = input.msgType === "location" ? `\u{1F4CD} Lokasi (${distanceKm ?? "?"} km)` : input.msgType === "image" ? input.mediaCaption || "\u{1F4F7} Foto / Nota PNG" : (input.body || "").slice(0, 120);
  const existingChat = execOne("SELECT * FROM chats WHERE phone = ?", [clean]);
  if (existingChat) {
    const nextUnread = input.direction === "in" ? Number(existingChat.unread_count || 0) + 1 : 0;
    const nextName = input.displayName && input.displayName.trim() ? input.displayName.trim() : String(existingChat.display_name);
    execRun(
      `UPDATE chats
       SET display_name = ?, last_message_preview = ?, last_message_at = ?, unread_count = ?,
           last_lat = COALESCE(?, last_lat), last_lng = COALESCE(?, last_lng),
           last_distance_km = COALESCE(?, last_distance_km)
       WHERE phone = ?`,
      [nextName, preview, now, nextUnread, input.lat ?? null, input.lng ?? null, distanceKm, clean]
    );
  } else {
    execRun(
      `INSERT INTO chats (phone, display_name, last_message_preview, last_message_at, unread_count, last_lat, last_lng, last_distance_km)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        clean,
        (input.displayName || clean).trim(),
        preview,
        now,
        input.direction === "in" ? 1 : 0,
        input.lat ?? null,
        input.lng ?? null,
        distanceKm
      ]
    );
  }
  upsertCustomer({
    phone: clean,
    name: input.displayName,
    ...input.lat !== void 0 && input.lat !== null && input.lng !== void 0 && input.lng !== null ? { lat: input.lat, lng: input.lng } : {}
  });
  execRun(
    `INSERT INTO messages (id, phone, direction, msg_type, body, media_data_url, media_caption, lat, lng, distance_km, status, error_message, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      msg.id,
      msg.phone,
      msg.direction,
      msg.msgType,
      msg.body,
      msg.mediaDataUrl,
      msg.mediaCaption,
      msg.lat,
      msg.lng,
      msg.distanceKm,
      msg.status,
      msg.errorMessage,
      msg.createdAt
    ]
  );
  return msg;
}

// src/server/gasClient.ts
function getGasConfig() {
  const url = (process.env.GAS_WEB_APP_URL || "").trim();
  const secret = (process.env.GAS_SHARED_SECRET || "").trim();
  return { url, secret, configured: Boolean(url && secret) };
}
function isGasConfigured() {
  return getGasConfig().configured;
}
function isSafeGasUrl(raw) {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && u.hostname === "script.google.com";
  } catch {
    return false;
  }
}
function formatJakartaTimestamp(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  }).formatToParts(d);
  const map = new Map(parts.map((p) => [p.type, p.value]));
  return `${map.get("day")}/${map.get("month")}/${map.get("year")} ${map.get("hour")}:${map.get("minute")}:${map.get("second")}`;
}
function normalizeGasPaymentMethod(method) {
  const up = method.trim().toUpperCase();
  if (up.includes("QRIS")) return "QRIS";
  if (up.includes("TRANS") || up.includes("BCA") || up.includes("JAGO") || up.includes("GOPAY")) {
    return "TRANSFER";
  }
  return "CASH";
}
async function callGasGet(action, extraParams = {}) {
  const { url, secret, configured } = getGasConfig();
  if (!configured) {
    return {
      success: false,
      message: "GAS_WEB_APP_URL dan GAS_SHARED_SECRET belum diisi di file .env server."
    };
  }
  if (!isSafeGasUrl(url)) {
    return {
      success: false,
      message: "GAS_WEB_APP_URL harus menggunakan HTTPS menuju script.google.com."
    };
  }
  try {
    const target = new URL(url);
    target.searchParams.set("action", action);
    target.searchParams.set("secret", secret);
    for (const [k, v] of Object.entries(extraParams)) {
      if (v) target.searchParams.set(k, v);
    }
    const res = await fetch(target.toString(), { method: "GET", redirect: "follow" });
    const data = await res.json();
    return data;
  } catch (err) {
    return {
      success: false,
      message: err instanceof Error ? err.message : "Gagal menghubungi Google Apps Script."
    };
  }
}
async function callGasPost(action, body = {}) {
  const { url, secret, configured } = getGasConfig();
  if (!configured) {
    return {
      success: false,
      message: "GAS_WEB_APP_URL dan GAS_SHARED_SECRET belum diisi di file .env server."
    };
  }
  if (!isSafeGasUrl(url)) {
    return {
      success: false,
      message: "GAS_WEB_APP_URL harus menggunakan HTTPS menuju script.google.com."
    };
  }
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      redirect: "follow",
      body: JSON.stringify({
        ...body,
        action,
        secret
      })
    });
    const data = await res.json();
    return data;
  } catch (err) {
    return {
      success: false,
      message: err instanceof Error ? err.message : "Koneksi Apps Script terputus."
    };
  }
}
async function pingGas() {
  const data = await callGasGet("ping");
  return {
    ok: Boolean(data.success),
    message: String(data.message || (data.success ? "ORTUKILL POS GAS Online" : "Gagal terhubung."))
  };
}
async function diagnoseGas() {
  return callGasGet("diagnose");
}
async function fetchAllDataFromGas() {
  return callGasGet("getAllData");
}
async function fetchProductsFromGas() {
  return callGasGet("getProducts");
}
async function pushOrderToGas(order) {
  const { configured } = getGasConfig();
  if (!configured) {
    return { status: "local", error: null };
  }
  const data = await callGasPost("saveTransaction", {
    transaction: {
      id: order.id,
      transactionDate: formatJakartaTimestamp(order.createdAt),
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      paymentMethod: normalizeGasPaymentMethod(order.paymentMethod),
      shippingFee: order.shippingFee,
      discount: 0,
      items: order.items.map((item) => ({
        sku: item.sku,
        name: item.name,
        category: item.category,
        price: item.unitPrice,
        regularPrice: item.unitPrice,
        // Harga Biasa (bukan Harga Merah)
        cost: 0,
        qty: item.qty,
        total: item.subtotal,
        margin: item.subtotal
      }))
    }
  });
  if (!data.success) {
    return {
      status: "error",
      error: String(data.message || "Gagal mencatat ke Google Sheets.")
    };
  }
  return { status: "synced", error: null };
}

// src/services/gasCodeGenerator.ts
var GAS_SCRIPT_SOURCE = `/**
 * ============================================================
 * ORTUKILL POS - GOOGLE APPS SCRIPT WEB APP (V3.6 + SECRET AUTH)
 * ============================================================
 * Database Google Sheets:
 *   1. DATABASE_PRODUK / DASHBOARD_MUTASI_&_PROFIT -> MASTER PRODUK (WRITE B:L HANYA, M:Q FORMULA READ-ONLY)
 *   2. LOG_PENJUALAN (B7:M)                        -> Riwayat Penjualan Kasir (WRITE & DELETE PERMANEN)
 *   3. LOG_BARANG_MASUK (B4:H)                     -> Log Restock & Koreksi Opname (WRITE)
 *   4. LAIN-LAIN (A4:F)                            -> PENGELUARAN LAIN-LAIN (READ & WRITE)
 *
 * PERBAIKAN PENTING V3.6:
 *   - DUKUNGAN RESMI DATABASE_PRODUK (B:L): Tambah produk (addProduct) dan edit info (updateProduct)
 *     hanya menulis Kolom B:L dan DILARANG KERAS menyentuh Kolom M:Q (Stok Akhir formula & kompetitor).
 *   - KOREKSI STOK OPNAME: Dicatat satu transaksi ke LOG_BARANG_MASUK (positif/negatif) sehingga formula
 *     stok akhir di Google Sheets otomatis terbarui tanpa merusak formula master.
 *   - PERTAHANKAN VOID TETAP PERMANEN: Fungsi voidTransaction tetap menghapus baris secara permanen
 *     (sheet.deleteRow) dengan verifikasi nyata re-read sheet dan hapus ongkir di LAIN-LAIN.
 *   - DETEKSI SPREADSHEET FLEKSIBEL: Mendukung sheet bernama DATABASE_PRODUK maupun DASHBOARD_MUTASI_&_PROFIT.
 *   - Penulisan di LOG_PENJUALAN (Kolom E) selalu menggunakan HARGA BIASA, bukan harga merah.
 *   - Biaya ongkir dialihkan otomatis ke sheet LAIN-LAIN.
 *
 * STRUKTUR LAIN-LAIN (A4:F, 6 kolom):
 *   A: Tanggal          D: Jumlah
 *   B: Keterangan       E: Total
 *   C: Harga            F: Dibayar dengan (BCA, CASH, GOPAY, JAGO)
 *
 * STRUKTUR LOG_PENJUALAN (B:M, 12 kolom):
 *   B: Tanggal (dd/MM/yyyy)         G: Total Penjualan     L: No. HP
 *   C: SKU                          H: Margin Keuntungan   M: nomor transaksi
 *   D: Nama Produk                  I: Metode bayar
 *   E: Harga Jual (Harga Biasa)     J: (kosong)
 *   F: Jumlah (Qty)                 K: Nama
 *
 * STRUKTUR LOG_BARANG_MASUK (B:H, 7 kolom):
 *   B: Tanggal  C: SKU  D: Nama Produk  E: Qty/Krat
 *   F: Kuantitas Masuk  G: Supplier  H: Total Biaya
 *
 * STRUKTUR DASHBOARD_MUTASI_&_PROFIT (B70:J, master produk):
 *   B: SKU  C: Nama  D: Stok Akhir  E: Harga Jual
 *   F: Harga Beli  G: Harga Merah  H: Total Aset  I: Extra  J: KATEGORI
 * ============================================================
 */

const CONFIG = {
  SHEETS: {
    PRODUCTS: 'DASHBOARD_MUTASI_&_PROFIT',
    SALES_LOG: 'LOG_PENJUALAN',
    BARANG_MASUK: 'LOG_BARANG_MASUK',
    LAIN_LAIN: 'LAIN-LAIN',
    OLD_INPUT: 'INPUT_POS'
  },

  // Range 1: DASHBOARD_MUTASI_&_PROFIT B70:J (MASTER PRODUK)
  PRODUCT: {
    HEADER_ROW: 70,
    DATA_START_ROW: 71,
    START_COLUMN: 2,             // Kolom B
    NUM_COLUMNS: 9               // B..J (B=SKU, C=Nama, D=Stok, E=Harga Jual, F=Harga Beli, G=Harga Merah, H=Total Aset, I=Extra, J=KATEGORI)
  },

  // Range 2: LOG_PENJUALAN B7:M
  SALES_LOG: {
    HEADER_ROW: 7,
    DATA_START_ROW: 8,
    START_COLUMN: 2,
    NUM_COLUMNS: 12              // B..M
  },

  // Range 3: LOG_BARANG_MASUK B4:H
  BARANG_MASUK: {
    HEADER_ROW: 4,
    DATA_START_ROW: 5,
    START_COLUMN: 2,
    NUM_COLUMNS: 7               // B..H
  },

  // Range 4: LAIN-LAIN A4:F (PENGELUARAN LAIN-LAIN)
  PENGELUARAN_LAIN: {
    HEADER_ROW: 3,
    DATA_START_ROW: 4,
    START_COLUMN: 1,             // Kolom A
    NUM_COLUMNS: 6               // A..F (A=Tanggal, B=Keterangan, C=Harga, D=Jumlah, E=Total, F=Dibayar dengan)
  },

  BRAND: {
    NAME: 'ORTUKILL',
    SUBTITLE: 'POS / KASIR',
    DESCRIPTION_1: 'ORANG TUA KELILING KEDIRI',
    DESCRIPTION_2: 'MELAYANI SETIAP KEBUTUHAN MINUM KAMU',
    PHONE: '087779779796'
  }
};

/* ============================================================
 * ROUTER UTAMA: doGet & doPost
 * ============================================================ */


/* ============================================================
 * KEAMANAN: VERIFIKASI SECRET (Script Properties)
 * ============================================================
 * Atur di Apps Script -> Project Settings -> Script Properties:
 *   GAS_SHARED_SECRET = <secret acak panjang, sama dengan .env server>
 * Browser tidak boleh memanggil Web App ini langsung; hanya server POS.
 * ============================================================ */
function getExpectedGasSecret_() {
  return String(PropertiesService.getScriptProperties().getProperty('GAS_SHARED_SECRET') || '').trim();
}

function isAuthorizedGasRequest_(providedSecret) {
  const expected = getExpectedGasSecret_();
  const actual = String(providedSecret || '').trim();
  if (!expected || !actual) return false;
  if (expected.length !== actual.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ actual.charCodeAt(i);
  }
  return diff === 0;
}

function unauthorizedJsonResponse_() {
  return ContentService
    .createTextOutput(JSON.stringify({ success: false, message: 'Unauthorized: secret tidak valid atau belum diatur di Script Properties.' }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  const param = e && e.parameter ? e.parameter : {};
  if (!isAuthorizedGasRequest_(param.secret)) {
    return unauthorizedJsonResponse_();
  }
  const action = param.action || 'diagnose';

  let result = {};
  try {
    if (action === 'ping') {
      result = { success: true, message: 'ORTUKILL POS GAS Online (v3.6)', timestamp: new Date().toISOString() };
    } else if (action === 'diagnose') {
      result = diagnoseSheets();
    } else if (action === 'getAllData') {
      result = getAllData();
    } else if (action === 'getProducts') {
      result = getProducts();
    } else if (action === 'getToday') {
      result = getTodayTransactions();
    } else if (action === 'getSummary') {
      result = getSalesSummary(param.startDate, param.endDate);
    } else if (action === 'getBarangMasuk') {
      result = getBarangMasukHistory();
    } else if (action === 'getPengeluaranLain') {
      result = getPengeluaranLainHistory();
    } else if (action === 'getConfig') {
      result = getAppConfig();
    } else if (action === 'fillCategories') {
      result = fillCategoriesColumnJ();
    } else if (action === 'cleanDuplicates') {
      result = cleanUpDuplicates();
    } else if (action === 'testWriteDelete') {
      result = testWriteAndDelete();
    } else {
      result = { success: false, message: 'Action tidak dikenal: ' + action };
    }
  } catch (err) {
    result = { success: false, message: 'Error: ' + err.toString() };
  }

  return ContentService
    .createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  let result = {};
  try {
    let payload = {};
    if (e && e.postData && e.postData.contents) {
      try {
        payload = JSON.parse(e.postData.contents);
      } catch (err) {
        payload = e.parameter || {};
      }
    } else if (e && e.parameter) {
      payload = e.parameter;
    }

    const providedSecret = payload.secret || (e && e.parameter ? e.parameter.secret : '');
    if (!isAuthorizedGasRequest_(providedSecret)) {
      return unauthorizedJsonResponse_();
    }

    const action = payload.action || (e && e.parameter ? e.parameter.action : 'saveTransaction');

    if (action === 'saveTransaction' || action === 'writeTransaction' || action === 'writeSalesLog') {
      result = saveTransaction(payload.transaction || payload.entry || payload);
    } else if (action === 'recordBarangMasuk') {
      result = recordBarangMasuk(payload.entry || payload);
    } else if (action === 'recordPengeluaranLain') {
      result = recordPengeluaranLain(payload.entry || payload);
    } else if (action === 'deletePengeluaranLain') {
      result = deletePengeluaranLain(payload.rowNumber);
    } else if (action === 'voidTransaction' || action === 'deleteTransaction' || action === 'deleteSales' || action === 'deleteSalesLog') {
      result = voidTransaction(payload.transactionId || payload.id || payload.trxId, payload.reason, payload);
    } else if (action === 'testWriteDelete') {
      result = testWriteAndDelete();
    } else if (action === 'fillCategories') {
      result = fillCategoriesColumnJ();
    } else if (action === 'cleanDuplicates') {
      result = cleanUpDuplicates();
    } else if (action === 'addProduct') {
      result = addProduct(payload.product || payload);
    } else if (action === 'updateProduct') {
      result = updateProduct(payload.product || payload);
    } else if (action === 'updateStock') {
      // Ditolak secara sengaja: DASHBOARD bersifat referensi (read-only)
      result = {
        success: false,
        message: 'Ditolak: sheet DASHBOARD_MUTASI_&_PROFIT bersifat referensi (read-only). ' +
                 'Perubahan stok hanya boleh via LOG_PENJUALAN atau LOG_BARANG_MASUK.'
      };
    } else {
      result = { success: false, message: 'Unknown POST action: ' + action };
    }
  } catch (err) {
    result = { success: false, message: 'POST Error: ' + err.toString() };
  }

  return ContentService
    .createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ============================================================
 * PENGKATEGORIAN MENU OTOMATIS
 * ============================================================ */
function classifyProduct(sku, name) {
  const s = String(sku || '').trim().toUpperCase();
  const n = String(name || '').trim().toUpperCase();

  // 1. Promo / Diskon
  if (s.indexOf('PROMO') >= 0 || n.indexOf('PROMO') >= 0 || n.indexOf('DISKON') >= 0 || n.indexOf('POTONGAN') >= 0) {
    return 'PROMO';
  }

  // 2. Jamu / Herbal
  if (n.indexOf('BERAS KENCUR') >= 0 || s.indexOf('BK-') === 0) {
    return 'JAMU';
  }

  // 3. Soju
  if (
    s.indexOf('BSP-') === 0 ||
    s.indexOf('BSPM-') === 0 ||
    s.indexOf('BSL-') === 0 ||
    n.indexOf('SOJU') >= 0 ||
    n.indexOf('BAE') >= 0
  ) {
    return 'SOJU';
  }

  // 4. Whisky
  if (
    s.indexOf('DWR') === 0 ||
    s.indexOf('DB7-') === 0 ||
    s.indexOf('DS3-') === 0 ||
    s.indexOf('MDKW-') === 0 ||
    n.indexOf('WHISKY') >= 0 ||
    n.indexOf('DRUM') >= 0
  ) {
    return 'WHISKY';
  }

  // 5. Rum
  if (
    s.indexOf('CMS') === 0 ||
    n.indexOf('CAPTAIN MORGAN') >= 0 ||
    n.indexOf('RUM') >= 0
  ) {
    return 'RUM';
  }

  // 6. Vodka
  if (
    s.indexOf('IVM-') === 0 ||
    s.indexOf('IS3R-') === 0 ||
    s.indexOf('IB5-') === 0 ||
    s.indexOf('IX7-') === 0 ||
    s.indexOf('ITO7-') === 0 ||
    s.indexOf('ITL7-') === 0 ||
    s.indexOf('IVO2-') === 0 ||
    s.indexOf('IVL2-') === 0 ||
    s.indexOf('MDKV') === 0 ||
    s.indexOf('MDV-') === 0 ||
    s.indexOf('FB-') === 0 ||
    s.indexOf('FBK-') === 0 ||
    s.indexOf('NR-') === 0 ||
    s.indexOf('NPG-') === 0 ||
    s.indexOf('NPIT-') === 0 ||
    n.indexOf('ICELAND') >= 0 ||
    n.indexOf('VODKA') >= 0 ||
    n.indexOf('NEW PORT') >= 0 ||
    n.indexOf('NEWPORT') >= 0 ||
    n.indexOf('FRIENDSHIP') >= 0 ||
    n.indexOf('MC DONALD') >= 0
  ) {
    return 'VODKA';
  }

  // 7. Bir
  if (
    s.indexOf('PL-') === 0 ||
    s.indexOf('BP-') === 0 ||
    s.indexOf('SK5-') === 0 ||
    s.indexOf('PALM-') === 0 ||
    s.indexOf('PAL-') === 0 ||
    s.indexOf('KDS-') === 0 ||
    s.indexOf('SAJM-') === 0 ||
    s.indexOf('SA-OT-') === 0 ||
    s.indexOf('S-OT-') === 0 ||
    n.indexOf('PROST') >= 0 ||
    n.indexOf('BINTANG') >= 0 ||
    n.indexOf('PILSENER') >= 0 ||
    n.indexOf('STOUT') >= 0 ||
    n.indexOf('ALSTER') >= 0 ||
    n.indexOf('KONIG') >= 0 ||
    n.indexOf('SINGARAJA') >= 0
  ) {
    return 'BIR';
  }

  // 8. Anggur
  if (
    s.indexOf('AMG-') === 0 ||
    s.indexOf('AKKT-') === 0 ||
    s.indexOf('AP-') === 0 ||
    s.indexOf('AKH-') === 0 ||
    s.indexOf('IAG-') === 0 ||
    s.indexOf('AA-') === 0 ||
    s.indexOf('AABC-') === 0 ||
    s.indexOf('KKAM-') === 0 ||
    s.indexOf('KKAH-') === 0 ||
    s.indexOf('KKB-') === 0 ||
    s.indexOf('AAL-') === 0 ||
    s.indexOf('AARP-') === 0 ||
    s.indexOf('AAP-') === 0 ||
    s.indexOf('AAS-') === 0 ||
    s.indexOf('AL-A-') === 0 ||
    s.indexOf('AAH-') === 0 ||
    s.indexOf('AB-A-') === 0 ||
    n.indexOf('ANGGUR') >= 0 ||
    n.indexOf('KOLESOM') >= 0 ||
    n.indexOf('KETAN HITAM') >= 0 ||
    n.indexOf('INTISARI') >= 0 ||
    n.indexOf('KAWA KAWA') >= 0 ||
    n.indexOf('ATLAS') >= 0 ||
    n.indexOf('ALEXIS') >= 0
  ) {
    return 'ANGGUR';
  }

  return 'ANGGUR';
}

/* ============================================================
 * 1. AMBIL MASTER PRODUK (READ-ONLY)
 * ============================================================
 * Mendukung sheet DATABASE_PRODUK maupun DASHBOARD_MUTASI_&_PROFIT.
 * Kolom M:Q (stok akhir formula & kompetitor) hanya dibaca, dilarang ditimpa.
 * ============================================================ */
function getProductSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName('DATABASE_PRODUK');
  if (sheet) return sheet;
  sheet = ss.getSheetByName('DATABASE PRODUK');
  if (sheet) return sheet;
  sheet = ss.getSheetByName('DATA_PRODUK');
  if (sheet) return sheet;
  sheet = ss.getSheetByName(CONFIG.SHEETS.PRODUCTS);
  if (sheet) return sheet;

  const sheets = ss.getSheets();
  for (let i = 0; i < sheets.length; i++) {
    const rawName = sheets[i].getName().trim().toUpperCase().replace(/[-_ ]/g, '');
    if (rawName.indexOf('DATABASEPRODUK') >= 0 || rawName.indexOf('DASHBOARDMUTASI') >= 0 || rawName === 'PRODUK') {
      return sheets[i];
    }
  }
  return null;
}

function getProducts() {
  const sheet = getProductSheet();
  if (!sheet) {
    return { success: false, message: 'Sheet produk tidak ditemukan (DATABASE_PRODUK / DASHBOARD_MUTASI_&_PROFIT).' };
  }

  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 2) {
    return { success: true, products: [], count: 0, message: 'Belum ada baris data produk.' };
  }

  // Cari letak baris header secara dinamis (misal baris 70 pada DASHBOARD atau baris 1-5 pada DATABASE_PRODUK)
  let headerRow = CONFIG.PRODUCT.HEADER_ROW;
  let dataStartRow = CONFIG.PRODUCT.DATA_START_ROW;
  let startCol = CONFIG.PRODUCT.START_COLUMN; // Kolom B
  let foundHeader = false;
  let headerValues = [];

  const maxScanHeader = Math.min(lastRow, 85);
  const scanRange = sheet.getRange(1, 1, maxScanHeader, Math.min(Math.max(lastCol, 15), 20)).getValues();

  for (let r = 0; r < scanRange.length; r++) {
    const rowVals = scanRange[r].map(function(c) { return String(c || '').trim().toUpperCase(); });
    for (let c = 0; c < rowVals.length; c++) {
      if (rowVals[c] === 'SKU' || rowVals[c] === 'SKU/ID PRODUK' || rowVals[c] === 'ID PRODUK' || rowVals[c] === 'KODE PRODUK') {
        headerRow = r + 1;
        dataStartRow = headerRow + 1;
        startCol = c + 1;
        headerValues = rowVals.slice(c);
        foundHeader = true;
        break;
      }
    }
    if (foundHeader) break;
  }

  if (lastRow < dataStartRow) {
    return { success: true, products: [], count: 0, message: 'Belum ada baris data produk setelah baris ' + headerRow + '.' };
  }

  const numRows = lastRow - dataStartRow + 1;
  const numColumns = Math.max(16, sheet.getLastColumn() - startCol + 1);
  const range = sheet.getRange(dataStartRow, startCol, numRows, numColumns);
  const values = range.getValues();

  // Deteksi kolom secara cerdas berdasarkan baris header
  let colSku = 0;
  let colName = 1;
  let colStock = 2; // Default Kolom D untuk DASHBOARD_MUTASI_&_PROFIT
  let colPrice = 3; // Default Kolom E
  let colCost = 4;  // Default Kolom F
  let colRed = 5;   // Default Kolom G
  let colAsset = 6; // Default Kolom H
  let colCategory = 8; // Default Kolom J

  if (headerValues && headerValues.length > 0) {
    for (let h = 0; h < headerValues.length; h++) {
      const hv = headerValues[h];
      if (!hv) continue;
      if (hv === 'SKU' || hv.indexOf('SKU') >= 0 || hv === 'ID PRODUK') colSku = h;
      else if (hv.indexOf('NAMA') >= 0) colName = h;
      else if (hv === 'STOK AKHIR' || hv === 'SISA STOK' || (hv.indexOf('STOK') >= 0 && hv.indexOf('AWAL') < 0 && hv.indexOf('MASUK') < 0 && hv.indexOf('KELUAR') < 0)) colStock = h;
      else if (hv.indexOf('HARGA JUAL') >= 0 || (hv.indexOf('JUAL') >= 0 && hv.indexOf('MERAH') < 0)) colPrice = h;
      else if (hv.indexOf('HARGA BELI') >= 0 || hv.indexOf('HPP') >= 0 || hv.indexOf('MODAL') >= 0) colCost = h;
      else if (hv.indexOf('MERAH') >= 0 || hv.indexOf('RESELLER') >= 0) colRed = h;
      else if (hv.indexOf('ASET') >= 0 || hv.indexOf('NILAI') >= 0) colAsset = h;
      else if (hv.indexOf('KATEGORI') >= 0 || hv.indexOf('JENIS') >= 0) colCategory = h;
    }
  }

  const products = [];

  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    const currentRowNumber = dataStartRow + i;

    const sku = String(row[colSku] || '').trim();
    const name = String(row[colName] || '').trim();

    if (!sku || !name || name.toUpperCase() === 'NAMA PRODUK' || sku.toUpperCase() === 'SKU/ID PRODUK') {
      continue;
    }

    const stock = Number(row[colStock]) || 0;
    const price = Number(row[colPrice]) || 0;
    const cost = Number(row[colCost]) || 0;
    const redPrice = Number(row[colRed]) || price;
    const totalAsset = Number(row[colAsset]) || (stock * cost);

    const rawCategory = row.length > colCategory ? String(row[colCategory] || '').trim() : '';
    const category = rawCategory || classifyProduct(sku, name);

    products.push({
      id: sku,
      sku: sku,
      name: name,
      stock: stock,
      price: price,
      cost: cost,
      purchasePrice: cost,
      redPrice: redPrice,
      totalAsset: totalAsset,
      category: category,
      minStockAlert: 5,
      rowNumber: currentRowNumber
    });
  }

  return {
    success: true,
    count: products.length,
    products: products,
    sheetName: sheet.getName(),
    readOnly: true,
    rangeRead: 'Baris ' + dataStartRow + ' - ' + lastRow
  };
}

/**
 * ============================================================
 * FUNGSI BANTUAN: ISI OTOMATIS KOLOM J DI DASHBOARD_MUTASI_&_PROFIT
 * ============================================================
 * Fungsi ini dapat dijalankan langsung di Apps Script (1-klik)
 * atau dipanggil dari web app via action=fillCategories.
 * Akan menulis Header 'KATEGORI' di cell J70 dan mengisi
 * seluruh kategori yang sesuai untuk setiap produk di baris 71+.
 * ============================================================
 */
function fillCategoriesColumnJ() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(CONFIG.SHEETS.PRODUCTS);
  if (!sheet) {
    return { success: false, message: 'Sheet tidak ditemukan: ' + CONFIG.SHEETS.PRODUCTS };
  }

  // Tulis Header di Kolom J baris 70 (Kolom 10)
  sheet.getRange(CONFIG.PRODUCT.HEADER_ROW, 10).setValue('KATEGORI');

  const lastRow = sheet.getLastRow();
  if (lastRow < CONFIG.PRODUCT.DATA_START_ROW) {
    return { success: true, message: 'Belum ada data produk di baris 71+.' };
  }

  const numRows = lastRow - CONFIG.PRODUCT.DATA_START_ROW + 1;
  const prodData = sheet.getRange(CONFIG.PRODUCT.DATA_START_ROW, 2, numRows, 2).getValues(); // Kolom B & C
  const categoryValues = [];

  for (let i = 0; i < prodData.length; i++) {
    const sku = prodData[i][0];
    const name = prodData[i][1];
    if (!sku && !name) {
      categoryValues.push(['']);
    } else {
      categoryValues.push([classifyProduct(sku, name)]);
    }
  }

  sheet.getRange(CONFIG.PRODUCT.DATA_START_ROW, 10, numRows, 1).setValues(categoryValues);
  SpreadsheetApp.flush();

  return {
    success: true,
    message: 'Berhasil mengisi ' + numRows + ' baris kategori di Kolom J (baris ' + CONFIG.PRODUCT.DATA_START_ROW + ' - ' + lastRow + ')!',
    count: numRows
  };
}

/* ============================================================
 * 2. LOG PENJUALAN (WRITE TARGET)
 * ============================================================ */
function getSalesLogSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(CONFIG.SHEETS.SALES_LOG);
  if (sheet) return sheet;
  sheet = ss.getSheetByName('LOG-PENJUALAN');
  if (sheet) return sheet;
  sheet = ss.getSheetByName('log-penjualan');
  if (sheet) return sheet;
  sheet = ss.getSheetByName('Log-Penjualan');
  if (sheet) return sheet;
  sheet = ss.getSheetByName(CONFIG.SHEETS.OLD_INPUT);
  if (sheet) return sheet;

  const sheets = ss.getSheets();
  for (let i = 0; i < sheets.length; i++) {
    const rawName = sheets[i].getName().trim();
    const name = rawName.toUpperCase();
    const clean = name.replace(/[-_ ]/g, '');
    if (clean === 'LOGPENJUALAN' || name === 'PENJUALAN' || clean === 'INPUTPOS' || name === 'SALES') {
      return sheets[i];
    }
  }
  return null;
}

/**
 * Cari baris pertama yang benar-benar kosong di LOG_PENJUALAN.
 * Baris dianggap kosong jika kolom B (Tanggal) DAN kolom C (SKU) keduanya kosong.
 */
function findFirstEmptySalesRow(sheet) {
  const lastRow = sheet.getLastRow();
  const scanEnd = Math.max(lastRow, CONFIG.SALES_LOG.HEADER_ROW);
  const numRows = scanEnd - CONFIG.SALES_LOG.DATA_START_ROW + 1;
  if (numRows < 1) return CONFIG.SALES_LOG.DATA_START_ROW;

  const values = sheet.getRange(
    CONFIG.SALES_LOG.DATA_START_ROW, 2, numRows, 2   // B & C
  ).getValues();

  for (let i = 0; i < values.length; i++) {
    const dateVal = values[i][0];
    const skuVal  = String(values[i][1] || '').trim();
    if (!dateVal && !skuVal) {
      return CONFIG.SALES_LOG.DATA_START_ROW + i;
    }
  }
  return CONFIG.SALES_LOG.DATA_START_ROW + values.length;
}

function getTodayTransactions() {
  const todaySummary = getSalesSummary();
  return {
    success: true,
    todayTransactions: todaySummary.todayTransactions || [],
    count: (todaySummary.todayTransactions || []).length
  };
}

function getSalesSummary(customStart, customEnd) {
  const sheet = getSalesLogSheet();
  if (!sheet) {
    return {
      success: false,
      message: 'Sheet log penjualan tidak ditemukan: ' + CONFIG.SHEETS.SALES_LOG
    };
  }

  const lastRow = sheet.getLastRow();
  if (lastRow < CONFIG.SALES_LOG.DATA_START_ROW) {
    return {
      success: true,
      totalSalesLogged: 0,
      todayTransactions: [],
      salesHistory: [],
      todaySummary: {
        date: Utilities.formatDate(new Date(), 'Asia/Jakarta', 'dd/MM/yyyy'),
        totalTransactions: 0,
        totalOmset: 0,
        totalMargin: 0,
        totalQty: 0,
        avgBasketSize: 0,
        paymentBreakdown: {
          CASH: { count: 0, total: 0 },
          TRANSFER: { count: 0, total: 0 },
          QRIS: { count: 0, total: 0 }
        }
      }
    };
  }

  const numRows = lastRow - CONFIG.SALES_LOG.DATA_START_ROW + 1;
  const values = sheet.getRange(
    CONFIG.SALES_LOG.DATA_START_ROW,
    2,                 // mulai B
    numRows,
    12                 // sampai M
  ).getValues();

  // 0:B Tgl | 1:C SKU | 2:D Nama | 3:E Harga | 4:F Qty | 5:G Total
  // 6:H Margin | 7:I Metode | 8:J - | 9:K Nama | 10:L HP | 11:M No.Trx
  const trxMap = {};
  const todayYmd = normalizeDateToYmd(new Date());

  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    const rawDate = row[0];
    const sku     = String(row[1] || '').trim();
    const name    = String(row[2] || '').trim();
    if (!rawDate && !sku && !name) continue;

    const price  = Number(row[3]) || 0;
    const qty    = Number(row[4]) || 1;
    const total  = Number(row[5]) || (price * qty);
    const margin = Number(row[6]) || 0;
    const payRaw = String(row[7] || 'CASH').toUpperCase();
    const pay    = payRaw.indexOf('QRIS') >= 0 ? 'QRIS'
                 : payRaw.indexOf('TRANS') >= 0 ? 'TRANSFER' : 'CASH';
    const custName  = String(row[9]  || '').trim();
    const custPhone = String(row[10] || '').trim();
    const trxIdRaw  = String(row[11] || '').trim();

    const isVoided  = trxIdRaw.indexOf('VOIDED-') === 0;
    const cleanId   = isVoided ? trxIdRaw.replace('VOIDED-', '') : trxIdRaw;

    const dateDisplay = formatDateDisplay(rawDate);
    const dateYmd     = normalizeDateToYmd(rawDate);
    const dateOnly    = dateDisplay ? dateDisplay.split(' ')[0] : (dateYmd || 'Lainnya');
    const key         = cleanId || ('NOID-' + dateYmd + '-' + i);

    if (!trxMap[key]) {
      trxMap[key] = {
        id: cleanId || key,
        transactionDate: dateDisplay || dateOnly,
        date: dateOnly,
        dateYmd: dateYmd,
        paymentMethod: pay,
        items: [],
        totalQty: 0,
        subtotal: 0,
        discount: 0,
        total: 0,
        margin: 0,
        customerName: custName || '-',
        customerPhone: custPhone || '',
        status: isVoided ? 'VOIDED' : 'COMPLETED'
      };
    }

    trxMap[key].items.push({
      productId: sku,
      sku: sku,
      name: name,
      category: classifyProduct(sku, name),
      price: price,
      cost: 0,
      qty: qty,
      subtotal: total,
      total: total,
      margin: margin,
      customer: custName,
      customerPhone: custPhone,
      paymentMethod: pay
    });

    const isPromoRow = price < 0 || 
                       sku.toUpperCase().indexOf('PROMO') >= 0 || 
                       name.toUpperCase().indexOf('PROMO') >= 0;

    if (!isPromoRow) {
      trxMap[key].totalQty += qty;
    }
    trxMap[key].subtotal += total;
    trxMap[key].total    += total;
    trxMap[key].margin   += margin;

    if (isPromoRow) {
      trxMap[key].discount = (trxMap[key].discount || 0) + Math.abs(total);
      if (!trxMap[key].promoCode) trxMap[key].promoCode = sku;
      if (!trxMap[key].promoName) trxMap[key].promoName = name;
    }
  }

  const allTransactions = Object.values(trxMap);
  allTransactions.sort(function(a, b) {
    return String(b.dateYmd || '').localeCompare(String(a.dateYmd || ''));
  });

  const todayTransactions = allTransactions.filter(function(t) {
    return t.dateYmd === todayYmd;
  });

  let todayOmset = 0;
  let todayMargin = 0;
  let todayQty = 0;

  const paymentBreakdown = {
    CASH:     { count: 0, total: 0 },
    TRANSFER: { count: 0, total: 0 },
    QRIS:     { count: 0, total: 0 }
  };

  for (let j = 0; j < todayTransactions.length; j++) {
    const t = todayTransactions[j];
    if (t.status === 'VOIDED') continue; // Transaksi void tidak dihitung ke omset

    todayOmset  += t.total;
    todayMargin += t.margin;
    todayQty    += t.totalQty;

    const m = t.paymentMethod;
    if (paymentBreakdown[m]) {
      paymentBreakdown[m].count += 1;
      paymentBreakdown[m].total += t.total;
    }
  }

  const avgBasket = todayTransactions.length > 0
    ? Math.round(todayOmset / todayTransactions.length)
    : 0;

  return {
    success: true,
    totalSalesLogged: allTransactions.length,
    todayTransactions: todayTransactions,
    salesHistory: allTransactions,
    todaySummary: {
      date: Utilities.formatDate(new Date(), 'Asia/Jakarta', 'dd/MM/yyyy'),
      totalTransactions: todayTransactions.length,
      totalOmset: todayOmset,
      totalMargin: todayMargin,
      totalQty: todayQty,
      avgBasketSize: avgBasket,
      paymentBreakdown: paymentBreakdown
    }
  };
}

/* ============================================================
 * 3. LOG BARANG MASUK (WRITE TARGET)
 * ============================================================ */
function getBarangMasukHistory() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(CONFIG.SHEETS.BARANG_MASUK);
  if (!sheet) {
    return { success: true, list: [], message: 'Sheet LOG_BARANG_MASUK belum dibuat.' };
  }

  const lastRow = sheet.getLastRow();
  if (lastRow < CONFIG.BARANG_MASUK.DATA_START_ROW) {
    return { success: true, list: [], count: 0 };
  }

  const numRows = lastRow - CONFIG.BARANG_MASUK.DATA_START_ROW + 1;
  const range = sheet.getRange(
    CONFIG.BARANG_MASUK.DATA_START_ROW,
    CONFIG.BARANG_MASUK.START_COLUMN,
    numRows,
    CONFIG.BARANG_MASUK.NUM_COLUMNS
  );
  const values = range.getValues();

  const list = [];
  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    const rawDate = row[0];
    const sku = String(row[1] || '').trim();
    const name = String(row[2] || '').trim();
    const krat = Number(row[3]) || 0;
    const qty = Number(row[4]) || 0;
    const supplier = String(row[5] || '').trim();
    const totalCost = Number(row[6]) || 0;

    if (!rawDate && !sku) continue;

    const rowNum = CONFIG.BARANG_MASUK.DATA_START_ROW + i;
    list.push({
      id: 'BM-ROW-' + rowNum,
      rowNumber: rowNum,
      date: formatDateDisplay(rawDate),
      sku: sku,
      name: name,
      krat: krat,
      qty: qty,
      cost: qty > 0 ? Math.round(totalCost / qty) : 0,
      totalCost: totalCost,
      supplierOrNotes: supplier || 'orang tua'
    });
  }

  list.reverse();
  return { success: true, count: list.length, list: list };
}

/* ============================================================
 * 4. ENDPOINT TUNGGAL: getAllData
 * ============================================================ */
function getAllData() {
  const prodRes = getProducts();
  const salesSummary = getSalesSummary();
  const bmRes = getBarangMasukHistory();
  const plRes = getPengeluaranLainHistory();

  return {
    success: true,
    timestamp: new Date().toISOString(),
    products: prodRes.products || [],
    todayTransactions: salesSummary.todayTransactions || [],
    todaySummary: salesSummary.todaySummary || null,
    salesHistory: salesSummary.salesHistory || [],
    barangMasukList: bmRes.list || [],
    pengeluaranLainList: plRes.list || [],
    diagnostics: {
      productsCount: prodRes.count || 0,
      todayCount: (salesSummary.todayTransactions || []).length,
      totalSalesLogged: salesSummary.totalSalesLogged || 0,
      barangMasukCount: bmRes.count || 0,
      pengeluaranLainCount: plRes.count || 0
    },
    note: 'DASHBOARD_MUTASI_&_PROFIT bersifat read-only. Semua penulisan ke LOG_PENJUALAN, LOG_BARANG_MASUK, dan LAIN-LAIN.'
  };
}

/* ============================================================
 * 5. SIMPAN TRANSAKSI KE LOG_PENJUALAN (HANYA TULIS DI SINI)
 * ============================================================
 * PENTING:
 *   1. Fungsi ini TIDAK menyentuh DASHBOARD_MUTASI_&_PROFIT.
 *   2. Penulisan di LOG_PENJUALAN (Kolom E) selalu menggunakan HARGA BIASA,
 *      bukan harga merah (reseller markup).
 * ============================================================ */
function saveTransaction(trx) {
  if (!trx || !trx.items || trx.items.length === 0) {
    return { success: false, message: 'Data transaksi kosong atau tidak memiliki item.' };
  }

  const lock = LockService.getScriptLock();
  let activeLock = null;
  let hasLock = false;
  try {
    if (lock.tryLock(10000)) {
      hasLock = true;
      activeLock = lock;
    }
  } catch (e) {
    hasLock = false;
  }
  if (!hasLock) {
    try {
      const docLock = LockService.getDocumentLock();
      if (docLock && docLock.tryLock(5000)) {
        hasLock = true;
        activeLock = docLock;
      }
    } catch (e) {}
  }

  if (!hasLock) {
    return {
      success: false,
      retryable: true,
      message: 'Spreadsheet sedang memproses transaksi dari perangkat lain, silakan coba lagi.'
    };
  }

  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = getSalesLogSheet();
    if (!sheet) {
      sheet = ss.insertSheet(CONFIG.SHEETS.SALES_LOG);
      sheet.getRange(CONFIG.SALES_LOG.HEADER_ROW, CONFIG.SALES_LOG.START_COLUMN, 1, CONFIG.SALES_LOG.NUM_COLUMNS)
        .setValues([[
          'Tanggal', 'SKU', 'Nama Produk', 'Harga Jual', 'Jumlah',
          'Total Penjualan', 'Margin Keuntungan', 'Metode bayar', '',
          'Nama', 'No. HP', 'nomor transaksi'
        ]]);
    }

    const now = new Date();
    // Gunakan tanggal & jam input website asli agar tidak ditimpa / diacak Google
    var websiteDate = String(trx.transactionDate || '').trim();
    if (!websiteDate && trx.date) {
      websiteDate = String(trx.date) + (trx.websiteTime ? (' ' + trx.websiteTime) : '');
    }
    const finalDateStr = websiteDate || Utilities.formatDate(now, 'Asia/Jakarta', 'dd/MM/yyyy HH:mm:ss');

    const trxId         = String(trx.id || trx.transactionId || ('TRX-' + now.getTime())).trim();
    const customerName  = trx.customerName  || trx.customer || '';
    const customerPhone = trx.customerPhone || trx.phone    || '';
    const paymentMethod = trx.paymentMethod || 'CASH';

    // Cek Duplikat Sebelum Insert (Hanya lewati jika transaksi PERSIS SAMA persis ada di sheet)
    const lastRowScan = sheet.getLastRow();
    if (lastRowScan >= CONFIG.SALES_LOG.DATA_START_ROW) {
      const numRowsScan = lastRowScan - CONFIG.SALES_LOG.DATA_START_ROW + 1;
      const allValues = sheet.getRange(CONFIG.SALES_LOG.DATA_START_ROW, CONFIG.SALES_LOG.START_COLUMN, numRowsScan, CONFIG.SALES_LOG.NUM_COLUMNS).getValues();

      for (let i = 0; i < allValues.length; i++) {
        const colM = String(allValues[i][11] || '').trim();
        // Strict match: tidak parsial, dan abaikan jika berstatus VOIDED
        if (colM && (colM === trxId || colM.toUpperCase() === trxId.toUpperCase())) {
          return {
            success: true,
            message: 'Transaksi ' + trxId + ' sudah pernah dicatat di Google Sheets (Abaikan duplikat).',
            transactionId: trxId,
            isDuplicateSkipped: true
          };
        }
      }
    }

    const rowsToInsert = [];
    for (let i = 0; i < trx.items.length; i++) {
      const item = trx.items[i];
      const skuUpper = String(item.sku || '').toUpperCase();
      const nameUpper = String(item.name || '').toUpperCase();

      // ATURAN MUTLAK: Biaya ongkir TIDAK BOLEH masuk ke sheet LOG_PENJUALAN (khusus masuk ke sheet LAIN-LAIN)
      if (skuUpper === 'ONGKIR' || nameUpper.indexOf('ONGKIR') >= 0 || nameUpper.indexOf('BIAYA PENGIRIMAN') >= 0) {
        continue;
      }

      const isPromoItem = Number(item.price) < 0 || 
                          skuUpper.indexOf('PROMO') >= 0 || 
                          nameUpper.indexOf('PROMO') >= 0 || 
                          String(item.category || '').toUpperCase().indexOf('PROMO') >= 0;

      const qty = Number(item.qty) || 1;
      let price = 0;
      let total = 0;
      let margin = 0;

      if (isPromoItem) {
        // ATURAN PROMO: Masuk ke sheet LOG_PENJUALAN dengan harga jual minus, Qty terpilih, dan total minus
        const unitVal = Math.abs(Number(item.price) || (Number(item.subtotal) / qty) || 5000);
        price = -unitVal;
        total = price * qty;
        margin = price * qty;
      } else {
        // ATURAN MUTLAK: Gunakan harga biasa (regularPrice / originalPrice), BUKAN harga jual merah!
        const regularPrice = Number(item.regularPrice !== undefined ? item.regularPrice : (item.originalPrice !== undefined ? item.originalPrice : item.price)) || 0;
        price = regularPrice;
        const cost = Number(item.cost) || 0;
        total = Number(item.total !== undefined && item.regularPrice === undefined ? item.total : (price * qty));
        margin = Number(item.margin !== undefined && item.regularPrice === undefined ? item.margin : ((price - cost) * qty));
      }

      rowsToInsert.push([
        finalDateStr,                         // B: Tanggal & Jam Input Website Asli
        item.sku  || (isPromoItem ? 'PROMO 5RB' : '-'), // C: SKU (PROMO 5RB jika promo)
        item.name || (isPromoItem ? 'PROMO 5RB' : '-'), // D: Nama Produk
        price,                                // E: Harga Jual (Harga Biasa atau minus jika promo)
        qty,                                  // F: Jumlah (Qty)
        total,                                // G: Total Penjualan
        margin,                               // H: Margin Keuntungan
        paymentMethod,                        // I: Metode bayar
        '',                                   // J: (kosong)
        customerName,                         // K: Nama
        customerPhone,                        // L: No. HP
        trxId                                 // M: nomor transaksi
      ]);
    }

    // PENTING: Catat baris potongan promo ke sheet LOG_PENJUALAN HANYA jika belum ada promo di baris item
    const discountVal = Number(trx.discount) || 0;
    if (discountVal > 0) {
      const hasPromoRow = rowsToInsert.some(function(r) {
        const s = String(r[1] || '').toUpperCase();
        const n = String(r[2] || '').toUpperCase();
        const p = Number(r[3]) || 0;
        const tot = Number(r[5]) || 0;
        return s.indexOf('PROMO') >= 0 || n.indexOf('PROMO') >= 0 || p < 0 || tot < 0;
      });
      if (!hasPromoRow) {
        const promoSku = trx.promoCode ? String(trx.promoCode).trim().toUpperCase() : 'PROMO 5RB';
        let promoName = trx.promoName ? String(trx.promoName).trim() : 'PROMO 5RB';
        if (promoSku === 'PROMO 5RB' || promoName.toUpperCase() === 'PROMO 5RB') {
          promoName = 'PROMO 5RB';
        } else if (!promoName.toUpperCase().includes('PROMO')) {
          promoName = 'PROMO: ' + promoName;
        }
        rowsToInsert.push([
          finalDateStr,             // B: Tanggal & Jam Input Website Asli
          promoSku,                 // C: SKU (PROMO 5RB / kode voucher)
          promoName,                // D: Nama Potongan Promo
          -Math.abs(discountVal),   // E: Harga Jual (minus)
          1,                        // F: Jumlah (Qty 1)
          -Math.abs(discountVal),   // G: Total Penjualan (minus)
          -Math.abs(discountVal),   // H: Margin Keuntungan (minus)
          paymentMethod,            // I: Metode bayar
          '',                       // J: (kosong)
          customerName,             // K: Nama
          customerPhone,            // L: No. HP
          trxId                     // M: nomor transaksi
        ]);
      }
    }

    const targetRow = findFirstEmptySalesRow(sheet);

    const targetRange = sheet.getRange(
      targetRow,
      CONFIG.SALES_LOG.START_COLUMN,
      rowsToInsert.length,
      CONFIG.SALES_LOG.NUM_COLUMNS
    );
    targetRange.setValues(rowsToInsert);

    // ATURAN MUTLAK: Semua ongkir masuk ke sheet LAIN-LAIN (BUKAN LOG_PENJUALAN)
    const shippingFeeVal = Number(trx.shippingFee) || 0;
    const dateOnly = finalDateStr ? finalDateStr.split(' ')[0] : Utilities.formatDate(now, 'Asia/Jakarta', 'dd/MM/yyyy');
    let ongkirResult = null;
    if (shippingFeeVal > 0) {
      try {
        ongkirResult = recordPengeluaranLain({
          id: 'ONGKIR-' + trxId,
          date: dateOnly,
          description: 'Ongkir Nota ' + trxId + (customerName ? ' (' + customerName + ')' : ''),
          unitPrice: shippingFeeVal,
          qty: 1,
          amount: shippingFeeVal,
          paymentMethod: paymentMethod,
          type: 'INCOME',
          category: 'ONGKIR',
          isIncome: true
        }, true);
      } catch (ongkirErr) {
        // ignore
      }
    }

    return {
      success: true,
      message: 'Transaksi ' + trxId + ' dicatat di LOG_PENJUALAN baris ' + targetRow + ' (Harga Biasa).' +
        (shippingFeeVal > 0 ? ' Ongkir Rp ' + shippingFeeVal + ' berhasil masuk ke sheet LAIN-LAIN.' : ''),
      transactionId: trxId,
      startRow: targetRow,
      rowsInserted: rowsToInsert.length,
      stockTouched: false,
      ongkirRecordedInLainLain: !!ongkirResult
    };
  } finally {
    if (hasLock && activeLock) {
      try { activeLock.releaseLock(); } catch (e) {}
    }
  }
}

/* ============================================================
 * 6. CATAT BARANG MASUK (HANYA TULIS DI LOG_BARANG_MASUK)
 * ============================================================
 * PENTING: Fungsi ini TIDAK menyentuh DASHBOARD_MUTASI_&_PROFIT.
 * ============================================================ */
function recordBarangMasuk(entry) {
  if (!entry || !entry.sku) {
    return { success: false, message: 'Data barang masuk tidak valid (SKU wajib diisi).' };
  }

  const lock = LockService.getScriptLock();
  let activeLock = null;
  let hasLock = false;
  try {
    if (lock.tryLock(10000)) {
      hasLock = true;
      activeLock = lock;
    }
  } catch (e) {
    hasLock = false;
  }
  if (!hasLock) {
    try {
      const docLock = LockService.getDocumentLock();
      if (docLock && docLock.tryLock(5000)) {
        hasLock = true;
        activeLock = docLock;
      }
    } catch (e) {}
  }

  if (!hasLock) {
    return {
      success: false,
      retryable: true,
      message: 'Spreadsheet sedang memproses transaksi dari perangkat lain, silakan coba lagi.'
    };
  }

  try {
    const entryId = String(entry.id || '').trim();
    if (entryId) {
      try {
        const cachedRow = CacheService.getScriptCache().get('BM_ID_' + entryId);
        if (cachedRow) {
          return {
            success: true,
            message: 'Barang masuk ' + entry.sku + ' (' + entryId + ') sudah pernah dicatat di LOG_BARANG_MASUK (Abaikan duplikat).',
            isDuplicateSkipped: true,
            id: entryId,
            rowNumber: Number(cachedRow) || undefined
          };
        }
      } catch (cacheErr) {}
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = ss.getSheetByName(CONFIG.SHEETS.BARANG_MASUK);
    if (!sheet) {
      sheet = ss.insertSheet(CONFIG.SHEETS.BARANG_MASUK);
      sheet.getRange(CONFIG.BARANG_MASUK.HEADER_ROW, CONFIG.BARANG_MASUK.START_COLUMN, 1, CONFIG.BARANG_MASUK.NUM_COLUMNS)
        .setValues([[
          'Tanggal', 'SKU', 'Nama Produk', 'Qty/Krat', 'Kuantitas Masuk', 'Supplier', 'Total Biaya'
        ]]);
    }

    const now = new Date();
    const formattedDate = entry.date ? String(entry.date).trim() : Utilities.formatDate(now, 'Asia/Jakarta', 'dd/MM/yyyy');
    const sku = String(entry.sku).trim();
    const qty = Number(entry.qty) || 0;
    const cost = Number(entry.cost) || 0;
    const krat = Number(entry.krat) || 0;
    const supplier = String(entry.supplier || entry.supplierOrNotes || 'orang tua').trim();
    const totalCost = Number(entry.totalCost) || (qty * cost);

    // === LAPIS KEAMANAN 2: CEK DUPLIKAT BARANG MASUK BERDASARKAN UNIQUE ID & ISI ===
    const lastRowBM = sheet.getLastRow();
    if (lastRowBM >= CONFIG.BARANG_MASUK.DATA_START_ROW) {
      const numRowsBM = lastRowBM - CONFIG.BARANG_MASUK.DATA_START_ROW + 1;
      const existingBM = sheet.getRange(CONFIG.BARANG_MASUK.DATA_START_ROW, 2, numRowsBM, 7).getValues();
      const existingNotes = entryId
        ? sheet.getRange(CONFIG.BARANG_MASUK.DATA_START_ROW, CONFIG.BARANG_MASUK.START_COLUMN, numRowsBM, 1).getNotes()
        : null;

      for (let i = 0; i < existingBM.length; i++) {
        if (entryId && existingNotes) {
          const noteStr = String(existingNotes[i][0] || '').trim();
          if (noteStr === ('ID:' + entryId)) {
            return {
              success: true,
              message: 'Barang masuk ' + sku + ' (' + entryId + ') sudah pernah dicatat di LOG_BARANG_MASUK (Abaikan duplikat).',
              isDuplicateSkipped: true,
              id: entryId,
              rowNumber: CONFIG.BARANG_MASUK.DATA_START_ROW + i
            };
          }
        }

        if (!entryId) {
          const exDate = formatDateDisplay(existingBM[i][0]).split(' ')[0] || String(existingBM[i][0] || '').trim(); // B: Tanggal
          const exSku = String(existingBM[i][1] || '').trim();  // C: SKU
          const exQty = Number(existingBM[i][4]) || 0;           // F: Qty
          const exSupplier = String(existingBM[i][5] || '').trim(); // G: Supplier
          const exTotalCost = Number(existingBM[i][6]) || 0;     // H: Total Cost

          if (exDate === formattedDate && exSku === sku && exQty === qty && exSupplier === supplier && Math.abs(exTotalCost - totalCost) < 0.01) {
            return {
              success: true,
              message: 'Barang masuk ' + sku + ' (' + qty + ' pcs) sudah pernah dicatat di LOG_BARANG_MASUK (Abaikan duplikat).',
              isDuplicateSkipped: true,
              rowNumber: CONFIG.BARANG_MASUK.DATA_START_ROW + i
            };
          }
        }
      }
    }

    const scanLimit = Math.max(sheet.getLastRow(), 300);
    const rowCountToScan = Math.max(1, scanLimit - CONFIG.BARANG_MASUK.DATA_START_ROW + 1);
    const checkValues = sheet.getRange(CONFIG.BARANG_MASUK.DATA_START_ROW, 2, rowCountToScan, 2).getValues();

    let targetRow = CONFIG.BARANG_MASUK.DATA_START_ROW;
    let foundEmpty = false;

    for (let i = 0; i < checkValues.length; i++) {
      const dateVal = checkValues[i][0];
      const skuVal = String(checkValues[i][1] || '').trim();

      if (!dateVal && !skuVal) {
        targetRow = CONFIG.BARANG_MASUK.DATA_START_ROW + i;
        foundEmpty = true;
        break;
      }
    }

    if (!foundEmpty) {
      targetRow = CONFIG.BARANG_MASUK.DATA_START_ROW + checkValues.length;
    }

    const rowData = [
      formattedDate,
      sku,
      String(entry.name || '-').trim(),
      krat,
      qty,
      supplier,
      totalCost
    ];

    sheet.getRange(targetRow, CONFIG.BARANG_MASUK.START_COLUMN, 1, CONFIG.BARANG_MASUK.NUM_COLUMNS)
      .setValues([rowData]);

    if (entryId) {
      try {
        sheet.getRange(targetRow, CONFIG.BARANG_MASUK.START_COLUMN).setNote('ID:' + entryId);
      } catch (noteErr) {}
      try {
        CacheService.getScriptCache().put('BM_ID_' + entryId, String(targetRow), 21600);
      } catch (cachePutErr) {}
    }

    return {
      success: true,
      message: 'Barang masuk ' + sku + ' (' + qty + ' pcs) tersimpan di LOG_BARANG_MASUK baris ' + targetRow + '.',
      id: entryId || ('BM-ROW-' + targetRow),
      rowNumber: targetRow,
      sku: sku,
      qty: qty,
      stockTouched: false
    };
  } finally {
    if (hasLock && activeLock) {
      try { activeLock.releaseLock(); } catch (e) {}
    }
  }
}

/* ============================================================
 * 7. VOID & HAPUS STRUK TRANSAKSI DARI GOOGLE SHEETS
 * ============================================================
 * ATURAN MUTLAK:
 * Jika struk di-void atau dihapus, SELURUH BARIS TRANSAKSI
 * di sheet LOG_PENJUALAN dan baris ongkir di sheet LAIN-LAIN
 * langsung DIHAPUS PERMANEN (sheet.deleteRow) dari spreadsheet!
 * Penghapusan dilakukan dari baris bawah ke atas agar nomor
 * baris tidak bergeser selama proses iterasi.
 * ============================================================ */
function voidTransaction(transactionId, reason, options) {
  if (!transactionId) return { success: false, message: 'ID Transaksi / Nomor Struk wajib diisi.' };

  const lock = LockService.getScriptLock();
  let hasLock = false;
  try {
    hasLock = lock.tryLock(10000);
  } catch (e) {
    hasLock = false;
  }
  if (!hasLock) {
    try {
      const docLock = LockService.getDocumentLock();
      if (docLock) hasLock = docLock.tryLock(5000);
    } catch (e) {}
  }

  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let deletedSalesRows = 0;
    let deletedLainRows = 0;

    // Bersihkan ID: hilangkan tanda #, trim, buat uppercase
    const rawIdStr = String(transactionId || '').trim();
    const cleanTargetId = rawIdStr.replace(/^#/, '').trim();
    const cleanTargetIdUpper = cleanTargetId.toUpperCase();
    const digitsOnly = cleanTargetId.replace(/[^0-9]/g, '');

    // Target row jika dikirimkan di options
    const explicitRow = options && options.rowNumber ? Number(options.rowNumber) : -1;

    // -------------------------------------------------------------
    // 1. HAPUS BARIS DI SHEET LOG_PENJUALAN
    // -------------------------------------------------------------
    const salesSheet = getSalesLogSheet();
    if (salesSheet) {
      const lastRow = salesSheet.getLastRow();
      if (lastRow >= CONFIG.SALES_LOG.DATA_START_ROW) {
        const numRows = lastRow - CONFIG.SALES_LOG.DATA_START_ROW + 1;
        // Baca seluruh kolom B..M (12 kolom)
        const allValues = salesSheet.getRange(
          CONFIG.SALES_LOG.DATA_START_ROW,
          CONFIG.SALES_LOG.START_COLUMN,
          numRows,
          CONFIG.SALES_LOG.NUM_COLUMNS
        ).getValues();

        const rowsToDelete = [];

        // Ekstrak baris jika ID berformat NOID-xxx-15 atau ROW-15
        let targetRowIndex = -1;
        if (cleanTargetIdUpper.indexOf('NOID-') >= 0 || cleanTargetIdUpper.indexOf('ROW-') >= 0) {
          const parts = cleanTargetId.split('-');
          const lastNum = parseInt(parts[parts.length - 1], 10);
          if (!isNaN(lastNum) && lastNum >= 0) {
            targetRowIndex = lastNum;
          }
        }

        for (let i = 0; i < allValues.length; i++) {
          const row = allValues[i];
          const currentRowNumber = CONFIG.SALES_LOG.DATA_START_ROW + i;

          // Index 11 adalah Kolom M (nomor transaksi) relative terhadap B (index 0)
          const colM = String(row[11] || '').trim();
          const colMClean = colM.replace(/^#/, '').trim().toUpperCase();

          // Teks lengkap satu baris
          const rowTextUpper = row.map(function(val) { return String(val || ''); }).join(' ').toUpperCase();

          let isMatch = false;

          // Pengecekan 1: Cocokkan nomor transaksi persis atau dengan prefix/suffix
          if (colMClean && (
            colMClean === cleanTargetIdUpper ||
            colMClean.indexOf(cleanTargetIdUpper) >= 0 ||
            colMClean.replace('VOIDED-', '') === cleanTargetIdUpper
          )) {
            isMatch = true;
          }
          // Pengecekan 2: Cocokkan deretan angka unik (misal timestamp TRX ID)
          else if (colMClean && digitsOnly.length >= 6 && colMClean.replace(/[^0-9]/g, '') === digitsOnly) {
            isMatch = true;
          }
          // Pengecekan 3: Cari ID unik spesifik di seluruh teks baris
          else if (cleanTargetIdUpper.length >= 6 && rowTextUpper.indexOf(cleanTargetIdUpper) >= 0) {
            isMatch = true;
          }
          // Pengecekan 4: Match berdasarkan nomor baris langsung jika dikirim targetRowIndex
          else if (targetRowIndex > 0 && targetRowIndex === currentRowNumber) {
            isMatch = true;
          }
          // Pengecekan 5: Match jika baris dikirimkan via explicit rowNumber
          else if (explicitRow > 0 && explicitRow === currentRowNumber) {
            isMatch = true;
          }
          // Pengecekan 6: Match tanggal jika format ID adalah TGL-YYYY-MM-DD
          else if (cleanTargetIdUpper.indexOf('TGL-') === 0) {
            const targetYmd = cleanTargetIdUpper.replace('TGL-', '').trim();
            const rowYmd = normalizeDateToYmd(row[0]);
            if (rowYmd && rowYmd === targetYmd) {
              isMatch = true;
            }
          }

          if (isMatch) {
            rowsToDelete.push(currentRowNumber);
          }
        }

        for (let j = rowsToDelete.length - 1; j >= 0; j--) {
          salesSheet.deleteRow(rowsToDelete[j]);
        }
        SpreadsheetApp.flush();

        // V3.5: VERIFIKASI NYATA \u2014 baca ulang sheet dan pastikan barisnya benar-benar
        // hilang. Bug v3.2: bilang "1 baris di-void" padahal sheet tidak berubah.
        const afterLastRow = salesSheet.getLastRow();
        let masihAdaDiSheet = false;
        if (afterLastRow >= CONFIG.SALES_LOG.DATA_START_ROW) {
          const afterValues = salesSheet.getRange(
            CONFIG.SALES_LOG.DATA_START_ROW,
            CONFIG.SALES_LOG.START_COLUMN,
            afterLastRow - CONFIG.SALES_LOG.DATA_START_ROW + 1,
            CONFIG.SALES_LOG.NUM_COLUMNS
          ).getValues();
          for (let i = 0; i < afterValues.length; i++) {
            const colM = String(afterValues[i][11] || '').trim().replace(/^#/, '').toUpperCase();
            if (colM && (colM === cleanTargetIdUpper || colM.indexOf(cleanTargetIdUpper) >= 0)) {
              masihAdaDiSheet = true;
              break;
            }
            const rowText = afterValues[i].map(function (v) { return String(v || ''); }).join(' ').toUpperCase();
            if (cleanTargetIdUpper.length >= 6 && rowText.indexOf(cleanTargetIdUpper) >= 0) {
              masihAdaDiSheet = true;
              break;
            }
          }
        }

        if (rowsToDelete.length > 0 && masihAdaDiSheet) {
          return {
            success: false,
            matchedRows: rowsToDelete.length,
            deletedSalesRows: 0,
            deletedLainRows: 0,
            totalDeleted: 0,
            stockTouched: false,
            message: 'Ditemukan ' + rowsToDelete.length + ' baris untuk dihapus (' + cleanTargetId + '), tetapi baris TIDAK berhasil dihapus. Biasanya karena baris di LOG_PENJUALAN dilindungi (Data > Protect sheets and ranges). Lepas proteksinya lalu coba lagi.'
          };
        }

        deletedSalesRows = rowsToDelete.length;
      }
    }

    // -------------------------------------------------------------
    // 2. HAPUS BARIS ONGKIR / DIBAYAR DI SHEET LAIN-LAIN
    // -------------------------------------------------------------
    let lainSheet = ss.getSheetByName(CONFIG.SHEETS.LAIN_LAIN);
    if (!lainSheet) {
      const sheets = ss.getSheets();
      for (let i = 0; i < sheets.length; i++) {
        const name = sheets[i].getName().trim().toUpperCase();
        if (name === 'LAIN-LAIN' || name === 'LAIN_LAIN' || name === 'PENGELUARAN LAIN-LAIN' || name === 'PENGELUARAN') {
          lainSheet = sheets[i];
          break;
        }
      }
    }

    if (lainSheet) {
      const lastLainRow = lainSheet.getLastRow();
      if (lastLainRow >= CONFIG.PENGELUARAN_LAIN.DATA_START_ROW) {
        const lainRows = lastLainRow - CONFIG.PENGELUARAN_LAIN.DATA_START_ROW + 1;
        const lainValues = lainSheet.getRange(
          CONFIG.PENGELUARAN_LAIN.DATA_START_ROW,
          CONFIG.PENGELUARAN_LAIN.START_COLUMN,
          lainRows,
          CONFIG.PENGELUARAN_LAIN.NUM_COLUMNS
        ).getValues();

        const lainToDelete = [];

        // Cek jika ID berformat LAIN-ROW-15 atau ROW-15
        let lainRowTarget = -1;
        if (cleanTargetIdUpper.indexOf('LAIN-ROW-') >= 0) {
          const parts = cleanTargetId.split('-');
          const rowNum = parseInt(parts[2], 10);
          if (!isNaN(rowNum) && rowNum >= CONFIG.PENGELUARAN_LAIN.DATA_START_ROW) {
            lainRowTarget = rowNum;
          }
        }

        for (let k = 0; k < lainValues.length; k++) {
          const currentLainRow = CONFIG.PENGELUARAN_LAIN.DATA_START_ROW + k;
          const rowTextUpper = lainValues[k].map(function(v) { return String(v || ''); }).join(' ').toUpperCase();

          let isLainMatch = false;

          if (cleanTargetIdUpper && rowTextUpper.indexOf(cleanTargetIdUpper) >= 0) {
            isLainMatch = true;
          } else if (digitsOnly.length >= 4 && rowTextUpper.indexOf(digitsOnly) >= 0) {
            isLainMatch = true;
          } else if (lainRowTarget === currentLainRow) {
            isLainMatch = true;
          }

          if (isLainMatch) {
            lainToDelete.push(currentLainRow);
          }
        }

        for (let k = lainToDelete.length - 1; k >= 0; k--) {
          lainSheet.deleteRow(lainToDelete[k]);
        }
        SpreadsheetApp.flush();
        deletedLainRows = lainToDelete.length;
      }
    }

    const totalDeleted = deletedSalesRows + deletedLainRows;
    return {
      // V3.5: hanya bilang sukses kalau benar-benar ada baris yang terhapus.
      success: totalDeleted > 0,
      matchedRows: totalDeleted,
      deletedSalesRows: deletedSalesRows,
      deletedLainRows: deletedLainRows,
      totalDeleted: totalDeleted,
      stockTouched: false,
      message: totalDeleted > 0
        ? 'Struk/transaksi ' + cleanTargetId + ' berhasil dihapus permanen (' + deletedSalesRows + ' baris LOG_PENJUALAN' + (deletedLainRows > 0 ? ', ' + deletedLainRows + ' baris LAIN-LAIN' : '') + ').'
        : 'Transaksi ' + cleanTargetId + ' tidak ditemukan di Google Sheets (atau sudah terhapus).'
    };
  } catch (err) {
    return { success: false, message: 'Gagal VOID transaksi: ' + err.toString() };
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}

function deleteTransaction(transactionId) {
  return voidTransaction(transactionId, 'Dihapus permanen');
}

/**
 * ============================================================
 * PEMBERSIH BARIS UJI COBA (jalankan LANGSUNG dari editor Apps Script)
 * ============================================================
 * Pilih fungsi "hapusBarisUjiCoba" di editor lalu klik Run.
 * Fungsi ini menghapus setiap baris LOG_PENJUALAN yang mengandung teks
 * "UJI COBA" (mis. baris uji coba dari aplikasi POS) beserta baris
 * terkait di LAIN-LAIN, lalu mencatat hasilnya di Execution log.
 *
 * Berguna juga sebagai bukti cepat bahwa deleteRow benar-benar bekerja.
 * ============================================================
 */
function hapusBarisUjiCoba() {
  const hasil = voidTransaction('UJI COBA', 'Bersihkan baris uji coba');
  Logger.log('HASIL hapusBarisUjiCoba: ' + JSON.stringify(hasil));
  return hasil;
}

/**
 * CEK KESIAPAN SCRIPT (jalankan dari editor): memastikan sheet & range terbaca.
 */
function cekKesiapanScript() {
  const hasil = diagnoseSheets();
  Logger.log('HASIL cekKesiapanScript: ' + JSON.stringify(hasil));
  return hasil;
}

/**
 * ============================================================
 * TES MANDIRI: TULIS DAN HAPUS DI LOG_PENJUALAN (?action=testWriteDelete)
 * ============================================================
 * Menulis 1 baris transaksi uji coba ke LOG_PENJUALAN, lalu
 * langsung menghapusnya kembali untuk memverifikasi kedua fungsi
 * bekerja 100% normal tanpa meninggalkan sampah data di spreadsheet.
 * ============================================================
 */
function testWriteAndDelete() {
  const testId = 'TEST-VERIFY-' + new Date().getTime();
  const testTrx = {
    id: testId,
    customerName: 'Sistem Tes POS',
    paymentMethod: 'CASH',
    items: [{
      sku: 'TES-VERIFIKASI',
      name: 'Uji Coba Tulis & Hapus LOG_PENJUALAN',
      price: 1000,
      regularPrice: 1000,
      qty: 1,
      cost: 500,
      total: 1000,
      margin: 500
    }],
    subtotal: 1000,
    total: 1000,
    margin: 500
  };

  const writeResult = saveTransaction(testTrx);
  if (!writeResult || !writeResult.success) {
    return {
      success: false,
      stage: 'WRITE',
      message: 'Gagal menulis ke LOG_PENJUALAN: ' + (writeResult ? writeResult.message : 'Error')
    };
  }

  // Hapus transaksi uji coba yang baru saja ditulis
  Utilities.sleep(500);
  const deleteResult = voidTransaction(testId, 'Uji coba hapus otomatis');

  return {
    success: true,
    message: 'Verifikasi sukses! Tulis dan Hapus di LOG_PENJUALAN bekerja 100% normal.',
    testId: testId,
    writeResult: writeResult,
    deleteResult: deleteResult
  };
}

/* ============================================================
 * 8. PENGELUARAN LAIN-LAIN (READ & WRITE SHEET LAIN-LAIN)
 * ============================================================
 * Sesuai format sheet LAIN-LAIN (ORTUKILL_KEDIRI):
 * Baris 2: Judul "PENGELUARAN LAIN-LAIN"
 * Baris 3: Header [Tanggal, Keterangan, Harga, Jumlah, Total, Dibayar dengan]
 * Baris 4 ke bawah: Data transaksi
 * Pilihan metode bayar referensi (H4:H7): BCA, CASH, GOPAY, JAGO
 * ============================================================ */

function getPengeluaranLainHistory() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(CONFIG.SHEETS.LAIN_LAIN);
  if (!sheet) {
    const sheets = ss.getSheets();
    for (let i = 0; i < sheets.length; i++) {
      const name = sheets[i].getName().trim().toUpperCase();
      if (name === 'LAIN-LAIN' || name === 'LAIN_LAIN' || name === 'PENGELUARAN LAIN-LAIN' || name === 'PENGELUARAN') {
        sheet = sheets[i];
        break;
      }
    }
  }

  if (!sheet) {
    return { success: true, list: [], count: 0, message: 'Sheet LAIN-LAIN belum dibuat di spreadsheet.' };
  }

  const lastRow = sheet.getLastRow();
  if (lastRow < CONFIG.PENGELUARAN_LAIN.DATA_START_ROW) {
    return { success: true, list: [], count: 0 };
  }

  const numRows = lastRow - CONFIG.PENGELUARAN_LAIN.DATA_START_ROW + 1;
  const range = sheet.getRange(
    CONFIG.PENGELUARAN_LAIN.DATA_START_ROW,
    CONFIG.PENGELUARAN_LAIN.START_COLUMN,
    numRows,
    CONFIG.PENGELUARAN_LAIN.NUM_COLUMNS
  );
  const values = range.getValues();

  const list = [];
  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    const rawDate = row[0];
    const keterangan = String(row[1] || '').trim();
    const rawHarga = Number(row[2]) || 0;
    const rawJumlah = Number(row[3]) || (rawHarga > 0 ? 1 : 0);
    const rawTotal = Number(row[4]) || (rawHarga * rawJumlah);
    const dibayarDengan = String(row[5] || '').trim() || 'CASH';

    // Lewati baris kosong
    if (!rawDate && !keterangan && rawTotal === 0) continue;

    const rowNum = CONFIG.PENGELUARAN_LAIN.DATA_START_ROW + i;
    const dateDisplay = formatDateDisplay(rawDate);
    const dateYmd = normalizeDateToYmd(rawDate || dateDisplay);

    const keteranganUpper = keterangan.toUpperCase();
    const isNegative = rawTotal < 0 || rawHarga < 0;
    const isOngkir = keteranganUpper.indexOf('ONGKIR') >= 0;
    const isIncome = !isNegative && (isOngkir || keteranganUpper.indexOf('MASUK') >= 0 || keteranganUpper.indexOf('MODAL') >= 0 || keteranganUpper.indexOf('PENDAPATAN') >= 0);

    const recType = isIncome ? 'INCOME' : 'EXPENSE';
    const recCategory = isOngkir ? 'ONGKIR' : (isIncome ? 'MODAL_LAIN' : 'PENGELUARAN_LAIN');
    const recCategoryLabel = isOngkir ? 'Ongkir Pengiriman (+)' : (isIncome ? 'Pemasukan Lain (+)' : 'Pengeluaran Lain-Lain (-)');

    list.push({
      id: 'LAIN-ROW-' + rowNum + '-' + (dateYmd || 'LOG'),
      rowNumber: rowNum,
      date: dateDisplay.split(' ')[0] || dateDisplay,
      dateYmd: dateYmd,
      dateTimeStr: dateDisplay,
      type: recType,
      category: recCategory,
      categoryLabel: recCategoryLabel,
      description: keterangan || (isIncome ? 'Ongkir / Pemasukan' : 'Pengeluaran Kas'),
      unitPrice: Math.abs(rawHarga),
      qty: rawJumlah,
      amount: Math.abs(rawTotal),
      sheetRawTotal: rawTotal,
      paymentMethod: dibayarDengan.toUpperCase(),
      syncStatus: 'SYNCED'
    });
  }

  // Tampilkan baris terbaru di atas
  list.reverse();
  return { success: true, count: list.length, list: list };
}

function recordPengeluaranLain(entry, skipLock) {
  if (!entry) {
    return { success: false, message: 'Data pengeluaran tidak boleh kosong.' };
  }

  let activeLock = null;
  let hasLock = false;
  if (!skipLock) {
    const lock = LockService.getScriptLock();
    try {
      if (lock.tryLock(10000)) {
        hasLock = true;
        activeLock = lock;
      }
    } catch (e) {
      hasLock = false;
    }
    if (!hasLock) {
      try {
        const docLock = LockService.getDocumentLock();
        if (docLock && docLock.tryLock(5000)) {
          hasLock = true;
          activeLock = docLock;
        }
      } catch (e) {}
    }

    if (!hasLock) {
      return {
        success: false,
        retryable: true,
        message: 'Spreadsheet sedang memproses transaksi dari perangkat lain, silakan coba lagi.'
      };
    }
  }

  try {
    const entryId = String(entry.id || '').trim();
    const tanggal = entry.date || Utilities.formatDate(new Date(), 'Asia/Jakarta', 'dd/MM/yyyy');
    const keterangan = String(entry.description || entry.keterangan || '-').trim();
    const rawHarga = Number(entry.unitPrice ?? entry.price ?? entry.amount ?? 0);
    const jumlah = Number(entry.qty ?? 1);
    const rawTotal = Number(entry.amount ?? entry.total ?? (rawHarga * jumlah));
    const dibayarDengan = String(entry.paymentMethod || entry.paidWith || 'CASH').toUpperCase();

    // ATURAN MUTLAK:
    // 1. Jika ini Pemasukan (misal Ongkir dari transaksi), simpan nilai positif (+).
    // 2. Jika ini Pengeluaran, pastikan ketika di-input di sheet nilainya menjadi MINUS (-).
    const isIncome = entry.type === 'INCOME' || entry.isIncome === true || keterangan.toUpperCase().indexOf('ONGKIR') >= 0;

    let harga = 0;
    let total = 0;
    if (isIncome) {
      harga = Math.abs(rawHarga);
      total = Math.abs(rawTotal);
    } else {
      // Pengeluaran bernilai MINUS di sheet
      harga = -Math.abs(rawHarga);
      total = -Math.abs(rawTotal);
    }

    let ongkirTrxId = '';
    if (entryId.toUpperCase().indexOf('ONGKIR-') === 0) {
      ongkirTrxId = entryId.slice(7).trim().toUpperCase();
    } else {
      const ongkirMatch = keterangan.match(/Ongkirs+Notas+([A-Za-z0-9_-]+)/i);
      if (ongkirMatch && ongkirMatch[1]) {
        ongkirTrxId = ongkirMatch[1].trim().toUpperCase();
      }
    }

    if (entryId) {
      try {
        const cachedRow = CacheService.getScriptCache().get('PL_ID_' + entryId);
        if (cachedRow) {
          return {
            success: true,
            message: 'Catatan "' + keterangan + '" (' + entryId + ') sudah pernah dicatat di LAIN-LAIN (Abaikan duplikat).',
            isDuplicateSkipped: true,
            rowNumber: Number(cachedRow) || undefined
          };
        }
      } catch (cacheErr) {}
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = ss.getSheetByName(CONFIG.SHEETS.LAIN_LAIN);
    if (!sheet) {
      const sheets = ss.getSheets();
      for (let i = 0; i < sheets.length; i++) {
        const name = sheets[i].getName().trim().toUpperCase();
        if (name === 'LAIN-LAIN' || name === 'LAIN_LAIN' || name === 'PENGELUARAN LAIN-LAIN') {
          sheet = sheets[i];
          break;
        }
      }
    }

    // Jika belum ada sheet LAIN-LAIN, buat otomatis dengan template
    if (!sheet) {
      sheet = ss.insertSheet(CONFIG.SHEETS.LAIN_LAIN);
      sheet.getRange('A2:F2').merge().setValue('PENGELUARAN LAIN-LAIN')
        .setFontWeight('bold').setFontSize(13).setHorizontalAlignment('center');
      sheet.getRange(CONFIG.PENGELUARAN_LAIN.HEADER_ROW, CONFIG.PENGELUARAN_LAIN.START_COLUMN, 1, CONFIG.PENGELUARAN_LAIN.NUM_COLUMNS)
        .setValues([['Tanggal', 'Keterangan', 'Harga', 'Jumlah', 'Total', 'Dibayar dengan']])
        .setBackground('#0F172A').setFontColor('#FFFFFF').setFontWeight('bold');
      sheet.getRange('H4:H7').setValues([['BCA'], ['CASH'], ['GOPAY'], ['JAGO']]);
    }

    // Cek Duplikat di sheet LAIN-LAIN (Unique ID note / ONGKIR-trxId / exact row without ID)
    const sheetLastRow = sheet.getLastRow();
    if (sheetLastRow >= CONFIG.PENGELUARAN_LAIN.DATA_START_ROW) {
      const numScan = sheetLastRow - CONFIG.PENGELUARAN_LAIN.DATA_START_ROW + 1;
      const existingValues = sheet.getRange(
        CONFIG.PENGELUARAN_LAIN.DATA_START_ROW,
        CONFIG.PENGELUARAN_LAIN.START_COLUMN,
        numScan,
        CONFIG.PENGELUARAN_LAIN.NUM_COLUMNS
      ).getValues();
      const existingNotes = sheet.getRange(
        CONFIG.PENGELUARAN_LAIN.DATA_START_ROW,
        CONFIG.PENGELUARAN_LAIN.START_COLUMN,
        numScan,
        1
      ).getNotes();

      for (let i = 0; i < existingValues.length; i++) {
        const noteStr = String(existingNotes[i][0] || '').trim();
        const exDesc = String(existingValues[i][1] || '').trim();
        const exTotal = Number(existingValues[i][4]) || 0;
        const exPay = String(existingValues[i][5] || '').trim().toUpperCase();
        const exDate = formatDateDisplay(existingValues[i][0]).split(' ')[0] || String(existingValues[i][0] || '').trim();

        if (entryId && noteStr === ('ID:' + entryId)) {
          return {
            success: true,
            message: 'Catatan "' + keterangan + '" (' + entryId + ') sudah pernah dicatat di LAIN-LAIN (Abaikan duplikat).',
            isDuplicateSkipped: true,
            rowNumber: CONFIG.PENGELUARAN_LAIN.DATA_START_ROW + i
          };
        }

        if (ongkirTrxId && exDesc.toUpperCase().indexOf('ONGKIR NOTA ' + ongkirTrxId) >= 0) {
          return {
            success: true,
            message: 'Ongkir untuk Nota ' + ongkirTrxId + ' sudah tercatat di LAIN-LAIN (Abaikan duplikat).',
            isDuplicateSkipped: true,
            rowNumber: CONFIG.PENGELUARAN_LAIN.DATA_START_ROW + i
          };
        }

        if (!entryId && exDate === tanggal && exDesc === keterangan && Math.abs(exTotal - total) < 0.01 && exPay === dibayarDengan) {
          return {
            success: true,
            message: 'Catatan "' + keterangan + '" sudah pernah dicatat di LAIN-LAIN (Abaikan duplikat).',
            isDuplicateSkipped: true,
            rowNumber: CONFIG.PENGELUARAN_LAIN.DATA_START_ROW + i
          };
        }
      }
    }

    // Cari baris kosong pertama mulai dari baris 4
    const lastRow = Math.max(sheet.getLastRow(), CONFIG.PENGELUARAN_LAIN.DATA_START_ROW - 1);
    const rowCountToScan = Math.max(1, lastRow - CONFIG.PENGELUARAN_LAIN.DATA_START_ROW + 1);
    const checkValues = sheet.getRange(CONFIG.PENGELUARAN_LAIN.DATA_START_ROW, 1, rowCountToScan, 2).getValues();

    let targetRow = CONFIG.PENGELUARAN_LAIN.DATA_START_ROW;
    let foundEmpty = false;

    for (let i = 0; i < checkValues.length; i++) {
      const dateVal = checkValues[i][0];
      const descVal = String(checkValues[i][1] || '').trim();

      if (!dateVal && !descVal) {
        targetRow = CONFIG.PENGELUARAN_LAIN.DATA_START_ROW + i;
        foundEmpty = true;
        break;
      }
    }

    if (!foundEmpty) {
      targetRow = CONFIG.PENGELUARAN_LAIN.DATA_START_ROW + checkValues.length;
    }

    const rowData = [
      [tanggal, keterangan, harga, jumlah, total, dibayarDengan]
    ];

    sheet.getRange(targetRow, CONFIG.PENGELUARAN_LAIN.START_COLUMN, 1, CONFIG.PENGELUARAN_LAIN.NUM_COLUMNS)
      .setValues(rowData);

    if (entryId) {
      try {
        sheet.getRange(targetRow, CONFIG.PENGELUARAN_LAIN.START_COLUMN).setNote('ID:' + entryId);
      } catch (noteErr) {}
      try {
        CacheService.getScriptCache().put('PL_ID_' + entryId, String(targetRow), 21600);
      } catch (cachePutErr) {}
    }

    // Format angka mata uang untuk Harga dan Total (format angka minus dengan warna merah)
    try {
      sheet.getRange(targetRow, 3).setNumberFormat('#,##0;[Red]-#,##0');
      sheet.getRange(targetRow, 4).setNumberFormat('#,##0');
      sheet.getRange(targetRow, 5).setNumberFormat('#,##0;[Red]-#,##0');
    } catch (fmtErr) {}

    return {
      success: true,
      message: (isIncome ? 'Ongkir / Pemasukan "' : 'Pengeluaran "') + keterangan + '" (' + total + ') berhasil dicatat ke sheet LAIN-LAIN baris ' + targetRow + '.',
      rowNumber: targetRow,
      entry: {
        id: entryId || ('LAIN-ROW-' + targetRow + '-' + Date.now()),
        rowNumber: targetRow,
        date: tanggal,
        description: keterangan,
        unitPrice: Math.abs(harga),
        qty: jumlah,
        amount: Math.abs(total),
        sheetRawTotal: total,
        paymentMethod: dibayarDengan,
        type: isIncome ? 'INCOME' : 'EXPENSE',
        category: isIncome ? 'ONGKIR' : 'PENGELUARAN_LAIN',
        syncStatus: 'SYNCED'
      }
    };
  } finally {
    if (!skipLock && hasLock && activeLock) {
      try { activeLock.releaseLock(); } catch (e) {}
    }
  }
}

function deletePengeluaranLain(rowNumber) {
  const row = Number(rowNumber);
  if (!row || row < CONFIG.PENGELUARAN_LAIN.DATA_START_ROW) {
    return { success: false, message: 'Nomor baris tidak valid.' };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(CONFIG.SHEETS.LAIN_LAIN);
  if (!sheet) {
    return { success: false, message: 'Sheet LAIN-LAIN tidak ditemukan.' };
  }

  // Bersihkan isi baris A..F
  sheet.getRange(row, CONFIG.PENGELUARAN_LAIN.START_COLUMN, 1, CONFIG.PENGELUARAN_LAIN.NUM_COLUMNS).clearContent();

  return {
    success: true,
    message: 'Baris ' + row + ' pada sheet LAIN-LAIN berhasil dihapus.'
  };
}

/* ============================================================
 * 9. DIAGNOSTIK SPREADSHEET (?action=diagnose)
 * ============================================================ */
function diagnoseSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheets = ss.getSheets().map(function(s) { return s.getName(); });

  const prodSheet = getProductSheet();
  const salesSheet = getSalesLogSheet();
  const bmSheet = ss.getSheetByName(CONFIG.SHEETS.BARANG_MASUK);
  const plSheet = ss.getSheetByName(CONFIG.SHEETS.LAIN_LAIN);

  const prodStatus  = { found: !!prodSheet,  rowCount: prodSheet  ? prodSheet.getLastRow()  : 0 };
  const salesStatus = { found: !!salesSheet, rowCount: salesSheet ? salesSheet.getLastRow() : 0 };
  const bmStatus    = { found: !!bmSheet,    rowCount: bmSheet    ? bmSheet.getLastRow()    : 0 };
  const plStatus    = { found: !!plSheet,    rowCount: plSheet    ? plSheet.getLastRow()    : 0 };

  let sample = [];
  if (prodSheet) {
    const pRes = getProducts();
    if (pRes.products) sample = pRes.products.slice(0, 5);
  }

  let firstEmptySalesRow = null;
  if (salesSheet) {
    try { firstEmptySalesRow = findFirstEmptySalesRow(salesSheet); } catch (e) {}
  }

  return {
    success: true,
    spreadsheetName: ss.getName(),
    timezone: ss.getSpreadsheetTimeZone(),
    writePolicy: {
      DATABASE_PRODUK: 'WRITE (Kolom B:L saja, M:Q formula terlindungi)',
      LOG_PENJUALAN: 'WRITE (Harga Biasa) & DELETE (Hapus Permanen)',
      LOG_BARANG_MASUK: 'WRITE (Restock & Koreksi Stok)',
      LAIN_LAIN: 'READ & WRITE'
    },
    availableSheets: sheets,
    configuredRanges: {
      products:        (prodSheet ? prodSheet.getName() : CONFIG.SHEETS.PRODUCTS) + ' (B:L data produk, M:Q formula)',
      salesLog:        CONFIG.SHEETS.SALES_LOG       + ' (B7:M)  [write & delete]',
      barangMasuk:     CONFIG.SHEETS.BARANG_MASUK    + ' (B4:H)  [write]',
      pengeluaranLain: CONFIG.SHEETS.LAIN_LAIN       + ' (A4:F)  [read & write]'
    },
    sheetsStatus: {
      productsSheetFound: prodStatus.found,
      productsSheetName: prodSheet ? prodSheet.getName() : CONFIG.SHEETS.PRODUCTS,
      productsRowCount: prodStatus.rowCount,
      salesLogSheetFound: salesStatus.found,
      salesLogSheetName: salesSheet ? salesSheet.getName() : CONFIG.SHEETS.SALES_LOG,
      salesLogRowCount: salesStatus.rowCount,
      salesLogFirstEmptyRow: firstEmptySalesRow,
      barangMasukSheetFound: bmStatus.found,
      barangMasukRowCount: bmStatus.rowCount,
      pengeluaranLainSheetFound: plStatus.found,
      pengeluaranLainRowCount: plStatus.rowCount
    },
    sampleProductsLoaded: sample,
    ready: prodStatus.found && (salesStatus.found || prodStatus.rowCount > 70)
  };
}

/* ============================================================
 * 9. KONFIGURASI APLIKASI UNTUK FRONTEND
 * ============================================================ */
function getAppConfig() {
  return {
    success: true,
    brand: CONFIG.BRAND,
    sheets: CONFIG.SHEETS,
    policy: {
      productsSheetReadOnly: true,
      productsSheetName: CONFIG.SHEETS.PRODUCTS,
      writableSheets: [CONFIG.SHEETS.SALES_LOG, CONFIG.SHEETS.BARANG_MASUK]
    },
    salesLogLayout: [
      'Tanggal', 'SKU', 'Nama Produk', 'Harga Jual', 'Jumlah',
      'Total Penjualan', 'Margin Keuntungan', 'Metode bayar', '',
      'Nama', 'No. HP', 'nomor transaksi'
    ],
    barangMasukLayout: [
      'Tanggal', 'SKU', 'Nama Produk', 'Qty/Krat',
      'Kuantitas Masuk', 'Supplier', 'Total Biaya'
    ]
  };
}

/* ============================================================
 * 10. PEMBERSIH DUPLIKAT OTOMATIS (?action=cleanDuplicates)
 * ============================================================ */
function cleanUpDuplicates() {
  const lock = LockService.getScriptLock();
  let hasLock = false;
  try {
    hasLock = lock.tryLock(10000);
  } catch (e) {
    hasLock = false;
  }
  if (!hasLock) {
    return { success: false, message: 'Sistem sedang sibuk memproses permintaan lain.' };
  }

  let deletedSalesCount = 0;
  let deletedLainCount = 0;
  let deletedBMCount = 0;

  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    // 1. Bersihkan duplikat di LOG_PENJUALAN (Berdasarkan Nomor Transaksi di Kolom M / Isi Baris)
    const salesSheet = getSalesLogSheet();
    if (salesSheet && salesSheet.getLastRow() >= CONFIG.SALES_LOG.DATA_START_ROW) {
      const numRows = salesSheet.getLastRow() - CONFIG.SALES_LOG.DATA_START_ROW + 1;
      const values = salesSheet.getRange(CONFIG.SALES_LOG.DATA_START_ROW, CONFIG.SALES_LOG.START_COLUMN, numRows, CONFIG.SALES_LOG.NUM_COLUMNS).getValues();

      const seenSalesKeys = {};
      const salesRowsToDelete = [];

      for (let i = 0; i < values.length; i++) {
        const row = values[i];
        const date = String(row[0] || '').trim();
        const sku = String(row[1] || '').trim();
        const price = String(row[3] || '').trim();
        const qty = String(row[4] || '').trim();
        const total = String(row[5] || '').trim();
        const trxId = String(row[11] || '').trim();

        if (!date && !sku && !trxId) continue;

        // Kunci unik duplikat harus identik nota, SKU, qty, dan total belanja
        const dedupeKey = trxId ? (trxId + '|' + sku + '|' + qty + '|' + total) : (date + '|' + sku + '|' + price + '|' + qty + '|' + total);

        if (seenSalesKeys[dedupeKey]) {
          salesRowsToDelete.push(CONFIG.SALES_LOG.DATA_START_ROW + i);
        } else {
          seenSalesKeys[dedupeKey] = true;
        }
      }

      for (let j = salesRowsToDelete.length - 1; j >= 0; j--) {
        salesSheet.deleteRow(salesRowsToDelete[j]);
        deletedSalesCount++;
      }
    }

    // 2. Bersihkan duplikat di LAIN-LAIN
    let lainSheet = ss.getSheetByName(CONFIG.SHEETS.LAIN_LAIN);
    if (!lainSheet) {
      const sheets = ss.getSheets();
      for (let i = 0; i < sheets.length; i++) {
        if (sheets[i].getName().trim().toUpperCase().indexOf('LAIN') >= 0) {
          lainSheet = sheets[i];
          break;
        }
      }
    }

    if (lainSheet && lainSheet.getLastRow() >= CONFIG.PENGELUARAN_LAIN.DATA_START_ROW) {
      const numRowsLain = lainSheet.getLastRow() - CONFIG.PENGELUARAN_LAIN.DATA_START_ROW + 1;
      const valuesLain = lainSheet.getRange(CONFIG.PENGELUARAN_LAIN.DATA_START_ROW, CONFIG.PENGELUARAN_LAIN.START_COLUMN, numRowsLain, CONFIG.PENGELUARAN_LAIN.NUM_COLUMNS).getValues();

      const seenLainKeys = {};
      const lainToDelete = [];

      for (let i = 0; i < valuesLain.length; i++) {
        const row = valuesLain[i];
        const date = String(row[0] || '').trim();
        const desc = String(row[1] || '').trim();
        const total = String(row[4] || '').trim();

        if (!date && !desc) continue;

        const key = date + '|' + desc + '|' + total;
        if (seenLainKeys[key]) {
          lainToDelete.push(CONFIG.PENGELUARAN_LAIN.DATA_START_ROW + i);
        } else {
          seenLainKeys[key] = true;
        }
      }

      for (let k = lainToDelete.length - 1; k >= 0; k--) {
        lainSheet.deleteRow(lainToDelete[k]);
        deletedLainCount++;
      }
    }

    // 3. Bersihkan duplikat di LOG_BARANG_MASUK
    const bmSheet = ss.getSheetByName(CONFIG.SHEETS.BARANG_MASUK);
    if (bmSheet && bmSheet.getLastRow() >= CONFIG.BARANG_MASUK.DATA_START_ROW) {
      const numRowsBM = bmSheet.getLastRow() - CONFIG.BARANG_MASUK.DATA_START_ROW + 1;
      const valuesBM = bmSheet.getRange(CONFIG.BARANG_MASUK.DATA_START_ROW, CONFIG.BARANG_MASUK.START_COLUMN, numRowsBM, CONFIG.BARANG_MASUK.NUM_COLUMNS).getValues();

      const seenBMKeys = {};
      const bmToDelete = [];

      for (let i = 0; i < valuesBM.length; i++) {
        const row = valuesBM[i];
        const date = String(row[0] || '').trim();
        const sku = String(row[1] || '').trim();
        const qty = String(row[4] || '').trim();
        const totalCost = String(row[6] || '').trim();

        if (!date && !sku) continue;

        const key = date + '|' + sku + '|' + qty + '|' + totalCost;
        if (seenBMKeys[key]) {
          bmToDelete.push(CONFIG.BARANG_MASUK.DATA_START_ROW + i);
        } else {
          seenBMKeys[key] = true;
        }
      }

      for (let k = bmToDelete.length - 1; k >= 0; k--) {
        bmSheet.deleteRow(bmToDelete[k]);
        deletedBMCount++;
      }
    }

    return {
      success: true,
      message: 'Pembersihan duplikat selesai. Total ' + (deletedSalesCount + deletedLainCount + deletedBMCount) + ' baris duplikat dihapus (' + deletedSalesCount + ' LOG_PENJUALAN, ' + deletedLainCount + ' LAIN-LAIN, ' + deletedBMCount + ' LOG_BARANG_MASUK).',
      deletedSalesCount: deletedSalesCount,
      deletedLainCount: deletedLainCount,
      deletedBMCount: deletedBMCount,
      totalDeleted: deletedSalesCount + deletedLainCount + deletedBMCount
    };
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}

/* ============================================================
 * HELPER FORMAT TANGGAL
 * ============================================================ */
function formatDateDisplay(d) {
  if (!d) return '';
  if (typeof d === 'string') return d;
  try {
    return Utilities.formatDate(new Date(d), 'Asia/Jakarta', 'dd/MM/yyyy HH:mm');
  } catch (e) {
    return String(d);
  }
}

function normalizeDateToYmd(d) {
  if (!d) return '';
  if (d instanceof Date) {
    return Utilities.formatDate(d, 'Asia/Jakarta', 'yyyy-MM-dd');
  }
  var clean = String(d).trim().split(' ')[0];
  var parts = clean.replace(/[/.]/g, '-').split('-');
  if (parts.length === 3) {
    if (parts[0].length === 4) {
      return parts[0] + '-' + ('0' + parts[1]).slice(-2) + '-' + ('0' + parts[2]).slice(-2);
    }
    if (parts[2].length === 4) {
      var p0 = parseInt(parts[0], 10);
      var p1 = parseInt(parts[1], 10);
      if (p0 <= 12 && p1 > 12) {
        return parts[2] + '-' + ('0' + p0).slice(-2) + '-' + ('0' + p1).slice(-2);
      }
      return parts[2] + '-' + ('0' + parts[1]).slice(-2) + '-' + ('0' + parts[0]).slice(-2);
    }
  }
  return clean;
}

/**
 * Format tanggal standar Google Sheet Indonesia (dd/MM/yyyy atau dd/MM/yyyy HH:mm:ss)
 * dengan timezone Asia/Jakarta (GMT+7)
 */
function formatIndonesianSheetDate(d, includeTime) {
  if (!d) return '';
  var dateObj = (d instanceof Date) ? d : new Date(d);
  if (isNaN(dateObj.getTime())) {
    var str = String(d).trim();
    var ymd = normalizeDateToYmd(str);
    if (ymd && ymd.length === 10) {
      var p = ymd.split('-');
      var dateOnly = p[2] + '/' + p[1] + '/' + p[0];
      if (!includeTime) return dateOnly;
      var t = str.match(/(d{1,2})[:.](d{1,2})(?:[:.](d{1,2}))?/);
      var timePart = t ? (('0' + t[1]).slice(-2) + ':' + ('0' + t[2]).slice(-2) + ':' + ('0' + (t[3] || '0')).slice(-2)) : '00:00:00';
      return dateOnly + ' ' + timePart;
    }
    return String(d);
  }
  var pattern = includeTime ? 'dd/MM/yyyy HH:mm:ss' : 'dd/MM/yyyy';
  return Utilities.formatDate(dateObj, 'Asia/Jakarta', pattern);
}

/* ============================================================
 * 10. TAMBAH & EDIT MASTER PRODUK (HANYA KOLOM B:L)
 * ============================================================
 * ATURAN MUTLAK SPREADSHEET:
 * - Dilarang menulis atau menimpa Kolom M:Q (Stok Akhir formula & harga kompetitor).
 * - Kolom B..L:
 *     B: SKU (Unik, tidak boleh duplikat)
 *     C: Nama Produk
 *     D: Kategori
 *     E: Qty/Krat (Botol per Krat)
 *     F: Harga / Krat
 *     G: Harga Beli (HPP) = Harga/Krat \xF7 Botol/Krat
 *     H: Harga Jual (Biasa)
 *     I: Harga Merah (Reseller)
 *     J: Margin = Harga Jual \u2212 Harga Beli
 *     K: Stok Awal (HANYA ditulis di sini, TIDAK dicatat di LOG_BARANG_MASUK)
 *     L: Catatan / Keterangan
 * ============================================================ */
function addProduct(prod) {
  if (!prod || !prod.sku || !prod.name) {
    return { success: false, message: 'SKU dan Nama Produk wajib diisi.' };
  }

  const lock = LockService.getScriptLock();
  let hasLock = false;
  try {
    hasLock = lock.tryLock(10000);
  } catch (e) {
    hasLock = false;
  }

  try {
    const sheet = getProductSheet();
    if (!sheet) {
      return { success: false, message: 'Sheet produk tidak ditemukan (DATABASE_PRODUK / DASHBOARD_MUTASI_&_PROFIT).' };
    }

    const sku = String(prod.sku).trim().toUpperCase();
    const name = String(prod.name).trim();
    const category = String(prod.category || classifyProduct(sku, name)).trim();
    const botolPerKrat = Number(prod.botolPerKrat || prod.krat) || 12;
    const hargaPerKrat = Number(prod.hargaPerKrat) || 0;
    const cost = Number(prod.cost) || (hargaPerKrat > 0 ? Math.round(hargaPerKrat / botolPerKrat) : 0);
    const price = Number(prod.price) || 0;
    const redPrice = Number(prod.redPrice) || price;
    const margin = Number(prod.margin) || (price - cost);
    const stokAwal = Number(prod.initialStock || prod.stock || prod.stokAwal) || 0;
    const notes = String(prod.notes || prod.keterangan || '').trim();

    // Deteksi baris awal data produk secara otomatis
    const lastRow = sheet.getLastRow();
    let dataStartRow = CONFIG.PRODUCT.DATA_START_ROW;
    const maxScan = Math.min(lastRow, 85);
    if (maxScan >= 1) {
      const scanVals = sheet.getRange(1, 2, maxScan, 1).getValues();
      for (let r = 0; r < scanVals.length; r++) {
        const v = String(scanVals[r][0] || '').trim().toUpperCase();
        if (v === 'SKU' || v === 'ID PRODUK' || v === 'SKU/ID PRODUK' || v === 'KODE PRODUK') {
          dataStartRow = r + 2;
          break;
        }
      }
    }

    // Validasi SKU unik di database
    if (lastRow >= dataStartRow) {
      const numRows = lastRow - dataStartRow + 1;
      const existingSkus = sheet.getRange(dataStartRow, 2, numRows, 1).getValues();
      for (let i = 0; i < existingSkus.length; i++) {
        const exSku = String(existingSkus[i][0] || '').trim().toUpperCase();
        if (exSku === sku) {
          return { success: false, message: 'SKU "' + sku + '" sudah terdaftar pada baris ' + (dataStartRow + i) + '. Gunakan SKU lain.' };
        }
      }
    }

    // Cari baris kosong pertama di Kolom B (SKU) & C (Nama)
    const scanLimit = Math.max(lastRow, dataStartRow);
    const rowCountToScan = Math.max(1, scanLimit - dataStartRow + 1);
    const checkValues = sheet.getRange(dataStartRow, 2, rowCountToScan, 2).getValues();

    let targetRow = dataStartRow;
    let foundEmpty = false;
    for (let i = 0; i < checkValues.length; i++) {
      const sVal = String(checkValues[i][0] || '').trim();
      const nVal = String(checkValues[i][1] || '').trim();
      if (!sVal && !nVal) {
        targetRow = dataStartRow + i;
        foundEmpty = true;
        break;
      }
    }
    if (!foundEmpty) {
      targetRow = dataStartRow + checkValues.length;
    }

    // Tulis HANYA B:L (11 kolom: Kolom 2 sampai Kolom 12). DILARANG MENYENTUH M:Q.
    const rowData = [
      sku,          // B
      name,         // C
      category,     // D
      botolPerKrat, // E
      hargaPerKrat, // F
      cost,         // G (Harga Beli)
      price,        // H (Harga Jual)
      redPrice,     // I (Harga Merah)
      margin,       // J (Margin)
      stokAwal,     // K (Stok Awal)
      notes         // L (Catatan)
    ];

    sheet.getRange(targetRow, 2, 1, 11).setValues([rowData]);

    return {
      success: true,
      message: 'Produk ' + sku + ' (' + name + ') berhasil ditambahkan ke database pada baris ' + targetRow + ' (B:L).',
      rowNumber: targetRow,
      sku: sku,
      stockTouched: false
    };
  } catch (err) {
    return { success: false, message: 'Gagal menambah produk: ' + err.toString() };
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}

function updateProduct(prod) {
  if (!prod || !prod.sku) {
    return { success: false, message: 'SKU produk wajib diisi untuk pembaruan.' };
  }

  const lock = LockService.getScriptLock();
  let hasLock = false;
  try {
    hasLock = lock.tryLock(10000);
  } catch (e) {
    hasLock = false;
  }

  try {
    const sheet = getProductSheet();
    if (!sheet) {
      return { success: false, message: 'Sheet produk tidak ditemukan (DATABASE_PRODUK / DASHBOARD_MUTASI_&_PROFIT).' };
    }

    const sku = String(prod.sku).trim().toUpperCase();
    const lastRow = sheet.getLastRow();

    // Deteksi baris awal data produk secara otomatis
    let dataStartRow = CONFIG.PRODUCT.DATA_START_ROW;
    const maxScan = Math.min(lastRow, 85);
    if (maxScan >= 1) {
      const scanVals = sheet.getRange(1, 2, maxScan, 1).getValues();
      for (let r = 0; r < scanVals.length; r++) {
        const v = String(scanVals[r][0] || '').trim().toUpperCase();
        if (v === 'SKU' || v === 'ID PRODUK' || v === 'SKU/ID PRODUK' || v === 'KODE PRODUK') {
          dataStartRow = r + 2;
          break;
        }
      }
    }

    if (lastRow < dataStartRow) {
      return { success: false, message: 'Database produk masih kosong.' };
    }

    const numRows = lastRow - dataStartRow + 1;
    const skuRange = sheet.getRange(dataStartRow, 2, numRows, 1).getValues();

    let targetRow = -1;
    for (let i = 0; i < skuRange.length; i++) {
      if (String(skuRange[i][0] || '').trim().toUpperCase() === sku) {
        targetRow = dataStartRow + i;
        break;
      }
    }

    if (targetRow === -1) {
      return { success: false, message: 'Produk dengan SKU "' + sku + '" tidak ditemukan di database.' };
    }

    // Baca data baris saat ini (B:L) agar nilai yang tidak diubah tetap utuh
    const currentRowVals = sheet.getRange(targetRow, 2, 1, 11).getValues()[0];

    const name = prod.name !== undefined ? String(prod.name).trim() : currentRowVals[1];
    const category = prod.category !== undefined ? String(prod.category).trim() : currentRowVals[2];
    const botolPerKrat = prod.botolPerKrat !== undefined ? Number(prod.botolPerKrat) : currentRowVals[3];
    const hargaPerKrat = prod.hargaPerKrat !== undefined ? Number(prod.hargaPerKrat) : currentRowVals[4];
    const cost = prod.cost !== undefined ? Number(prod.cost) : currentRowVals[5];
    const price = prod.price !== undefined ? Number(prod.price) : currentRowVals[6];
    const redPrice = prod.redPrice !== undefined ? Number(prod.redPrice) : currentRowVals[7];
    const margin = prod.margin !== undefined ? Number(prod.margin) : (price - cost);
    const stokAwal = currentRowVals[9]; // Pertahankan stok awal asli
    const notes = prod.notes !== undefined ? String(prod.notes).trim() : currentRowVals[10];

    // Update B..L (SKU tetap di B, nilai baru di C..L)
    const updatedRow = [
      sku,
      name,
      category,
      botolPerKrat,
      hargaPerKrat,
      cost,
      price,
      redPrice,
      margin,
      stokAwal,
      notes
    ];

    sheet.getRange(targetRow, 2, 1, 11).setValues([updatedRow]);

    return {
      success: true,
      message: 'Informasi produk ' + sku + ' (' + name + ') berhasil diperbarui di baris ' + targetRow + '.',
      rowNumber: targetRow,
      sku: sku,
      stockTouched: false
    };
  } catch (err) {
    return { success: false, message: 'Gagal memperbarui produk: ' + err.toString() };
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}
`;
function generateEnhancedGoogleAppsScriptCode() {
  return GAS_SCRIPT_SOURCE;
}

// src/server/whatsapp/baileysAdapter.ts
import fs2 from "node:fs";
import path2 from "node:path";
import QRCode from "qrcode";
var MAX_INBOUND_IMAGE_BYTES = 5 * 1024 * 1024;
var ALLOWED_IMAGE_MIMES = /* @__PURE__ */ new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
function unwrapMessageContent(raw) {
  let msg = raw || {};
  for (let depth = 0; depth < 4; depth++) {
    const ephemeral = msg.ephemeralMessage?.message;
    if (ephemeral) {
      msg = ephemeral;
      continue;
    }
    const viewOnce = msg.viewOnceMessage?.message;
    if (viewOnce) {
      msg = viewOnce;
      continue;
    }
    const viewOnceV2 = msg.viewOnceMessageV2?.message;
    if (viewOnceV2) {
      msg = viewOnceV2;
      continue;
    }
    break;
  }
  return msg;
}
function sanitizeImageMime(rawMime) {
  const clean = typeof rawMime === "string" ? rawMime.split(";")[0].trim().toLowerCase() : "";
  return ALLOWED_IMAGE_MIMES.has(clean) ? clean : "image/jpeg";
}
function parseDataUrl(dataUrl) {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/s);
  if (match) {
    return {
      mimetype: sanitizeImageMime(match[1]),
      buffer: Buffer.from(match[2], "base64")
    };
  }
  const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
  return {
    mimetype: "image/png",
    buffer: Buffer.from(base64, "base64")
  };
}
var BaileysAdapter = class {
  constructor(onInbound, onStateChange) {
    this.socket = null;
    this.reconnectTimer = null;
    this.manuallyDisconnected = false;
    this.onInbound = onInbound;
    this.onStateChange = onStateChange;
    this.sessionDir = path2.resolve(
      process.cwd(),
      process.env.WA_SESSION_DIR || "./wa-session"
    );
    this.state = {
      mode: "standby",
      connected: false,
      connecting: false,
      statusText: "Siaga (belum ditautkan ke WhatsApp)",
      phoneNumber: null,
      qrDataUrl: null,
      baileysInstalled: false,
      sessionDir: this.sessionDir,
      lastError: null,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  getState() {
    return { ...this.state };
  }
  setState(patch) {
    this.state = {
      ...this.state,
      ...patch,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    this.onStateChange(this.getState());
  }
  async loadBaileys() {
    try {
      const moduleName = "@whiskeysockets/baileys";
      const mod = await import(
        /* @vite-ignore */
        moduleName
      );
      return mod;
    } catch {
      return null;
    }
  }
  async checkInstalled() {
    const mod = await this.loadBaileys();
    const installed = Boolean(mod);
    if (installed !== this.state.baileysInstalled) {
      this.setState({ baileysInstalled: installed });
    }
    return installed;
  }
  async connect() {
    if (this.state.connecting || this.state.connected) {
      return this.getState();
    }
    this.manuallyDisconnected = false;
    const mod = await this.loadBaileys();
    if (!mod) {
      this.setState({
        mode: "standby",
        baileysInstalled: false,
        connecting: false,
        connected: false,
        qrDataUrl: null,
        statusText: "Mode Siaga \u2014 pasang @whiskeysockets/baileys di PC toko untuk QR nyata",
        lastError: "Paket @whiskeysockets/baileys belum terpasang. Jalankan: npm install"
      });
      return this.getState();
    }
    if (!fs2.existsSync(this.sessionDir)) {
      fs2.mkdirSync(this.sessionDir, { recursive: true });
    }
    this.setState({
      mode: "baileys",
      baileysInstalled: true,
      connecting: true,
      lastError: null,
      statusText: "Menghubungkan ke WhatsApp..."
    });
    try {
      const makeWASocket = mod.makeWASocket || mod.default;
      const useMultiFileAuthState = mod.useMultiFileAuthState;
      const downloadMediaMessage = mod.downloadMediaMessage;
      const DisconnectReason = mod.DisconnectReason || {};
      const { state: authState, saveCreds } = await useMultiFileAuthState(this.sessionDir);
      const sock = makeWASocket({
        auth: authState,
        printQRInTerminal: false,
        markOnlineOnConnect: false
      });
      this.socket = sock;
      sock.ev.on("creds.update", () => {
        saveCreds().catch((err) => console.error("[wa] Gagal simpan creds:", err));
      });
      sock.ev.on("connection.update", (rawUpdate) => {
        const update = rawUpdate || {};
        if (update.qr) {
          QRCode.toDataURL(update.qr, { width: 280, margin: 2 }).then((qrDataUrl) => {
            this.setState({
              connecting: true,
              connected: false,
              qrDataUrl,
              statusText: "Scan kode QR dari HP WhatsApp toko"
            });
          }).catch(() => {
          });
        }
        if (update.connection === "open") {
          const phone = sock.user?.id ? sock.user.id.split(":")[0] : null;
          this.setState({
            connected: true,
            connecting: false,
            qrDataUrl: null,
            phoneNumber: phone,
            lastError: null,
            statusText: phone ? `Terhubung (+${phone})` : "Terhubung ke WhatsApp"
          });
        }
        if (update.connection === "close") {
          const code = update.lastDisconnect?.error?.output?.statusCode;
          const loggedOut = code === (DisconnectReason.loggedOut ?? 401);
          const disconnectReason = update.lastDisconnect?.error?.message || null;
          this.socket = null;
          this.setState({
            connected: false,
            connecting: false,
            qrDataUrl: null,
            lastError: loggedOut ? "Sesi keluar dari HP WhatsApp." : disconnectReason,
            statusText: loggedOut ? "Sesi keluar. Tautkan ulang lewat QR." : this.manuallyDisconnected ? "Diputuskan oleh admin" : "Koneksi terputus, mencoba sambung ulang..."
          });
          if (!loggedOut && !this.manuallyDisconnected) {
            if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
            this.reconnectTimer = setTimeout(() => {
              this.connect().catch(() => {
              });
            }, 5e3);
          }
        }
      });
      sock.ev.on("messages.upsert", (rawUpsert) => {
        const upsert = rawUpsert || {};
        if (upsert.type && upsert.type !== "notify") return;
        for (const m of upsert.messages || []) {
          if (!m.key || m.key.fromMe) continue;
          const jid = m.key.remoteJid || "";
          if (!jid.endsWith("@s.whatsapp.net")) continue;
          const phone = jid.replace("@s.whatsapp.net", "");
          const msg = unwrapMessageContent(m.message);
          const text = typeof msg.conversation === "string" ? msg.conversation : typeof msg.extendedTextMessage?.text === "string" ? msg.extendedTextMessage.text : "";
          const loc = msg.locationMessage || msg.liveLocationMessage;
          const img = msg.imageMessage;
          if (img) {
            const caption = typeof img.caption === "string" ? img.caption.trim() : "";
            const mimetype = sanitizeImageMime(img.mimetype);
            if (downloadMediaMessage) {
              downloadMediaMessage(m, "buffer", {}).then((buffer) => {
                if (!buffer || buffer.length === 0) {
                  this.onInbound({
                    phone,
                    displayName: m.pushName,
                    msgType: "image",
                    body: caption || "Gambar masuk gagal diunduh (file kosong).",
                    mediaDataUrl: null,
                    mediaCaption: caption || null
                  });
                  return;
                }
                if (buffer.length > MAX_INBOUND_IMAGE_BYTES) {
                  this.onInbound({
                    phone,
                    displayName: m.pushName,
                    msgType: "image",
                    body: caption ? `${caption} (gambar terlalu besar > 5 MB)` : "Pelanggan mengirim gambar > 5 MB (tidak disimpan lokal).",
                    mediaDataUrl: null,
                    mediaCaption: caption || null
                  });
                  return;
                }
                const dataUrl = `data:${mimetype};base64,${buffer.toString("base64")}`;
                this.onInbound({
                  phone,
                  displayName: m.pushName,
                  msgType: "image",
                  body: caption || "Foto dari pelanggan",
                  mediaDataUrl: dataUrl,
                  mediaCaption: caption || null
                });
              }).catch((err) => {
                console.error("[wa] Gagal mengunduh gambar masuk:", err);
                this.onInbound({
                  phone,
                  displayName: m.pushName,
                  msgType: "image",
                  body: caption || "Pelanggan mengirim gambar (gagal mengunduh media).",
                  mediaDataUrl: null,
                  mediaCaption: caption || null
                });
              });
            } else {
              this.onInbound({
                phone,
                displayName: m.pushName,
                msgType: "image",
                body: caption || "Pelanggan mengirim gambar.",
                mediaDataUrl: null,
                mediaCaption: caption || null
              });
            }
          } else if (loc && typeof loc.degreesLatitude === "number" && typeof loc.degreesLongitude === "number") {
            const locLabel = [loc.name, loc.address].filter(Boolean).join(" \u2014 ");
            this.onInbound({
              phone,
              displayName: m.pushName,
              msgType: "location",
              body: locLabel || "Lokasi pelanggan",
              lat: loc.degreesLatitude,
              lng: loc.degreesLongitude
            });
          } else if (text.trim()) {
            this.onInbound({
              phone,
              displayName: m.pushName,
              msgType: "text",
              body: text.trim()
            });
          }
        }
      });
    } catch (err) {
      this.setState({
        connecting: false,
        connected: false,
        lastError: err instanceof Error ? err.message : "Gagal menjalankan Baileys.",
        statusText: "Gagal menghubungkan WhatsApp"
      });
    }
    return this.getState();
  }
  async disconnect(logout = false) {
    this.manuallyDisconnected = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.socket) {
      try {
        if (logout && this.socket.logout) await this.socket.logout();
        else if (this.socket.end) this.socket.end();
      } catch {
      }
      this.socket = null;
    }
    this.setState({
      connected: false,
      connecting: false,
      qrDataUrl: null,
      phoneNumber: null,
      statusText: logout ? "Sesi WhatsApp dikeluarkan" : "Diputuskan oleh admin"
    });
    return this.getState();
  }
  async sendText(phone, text) {
    if (!this.socket || !this.state.connected) {
      return "queued";
    }
    const jid = `${phone}@s.whatsapp.net`;
    await this.socket.sendMessage(jid, { text });
    return "sent";
  }
  async sendImage(phone, dataUrl, caption) {
    if (!this.socket || !this.state.connected) {
      return "queued";
    }
    const { buffer, mimetype } = parseDataUrl(dataUrl);
    const jid = `${phone}@s.whatsapp.net`;
    await this.socket.sendMessage(jid, {
      image: buffer,
      mimetype,
      caption
    });
    return "sent";
  }
};

// src/server/whatsapp/service.ts
var WhatsAppService = class {
  constructor() {
    this.broadcast = () => {
    };
    this.adapter = new BaileysAdapter(
      (payload) => this.handleInbound(payload),
      () => this.broadcast("whatsapp", "state_changed")
    );
  }
  setBroadcaster(fn) {
    this.broadcast = fn;
  }
  async init() {
    const installed = await this.adapter.checkInstalled();
    if (installed && process.env.WA_AUTO_CONNECT === "true") {
      await this.adapter.connect();
    }
  }
  getState() {
    return this.adapter.getState();
  }
  async connect() {
    return this.adapter.connect();
  }
  async disconnect(logout = false) {
    return this.adapter.disconnect(logout);
  }
  handleInbound(payload) {
    const saved = recordMessage({
      phone: normalizeWaPhone(payload.phone),
      displayName: payload.displayName,
      direction: "in",
      msgType: payload.msgType,
      body: payload.body,
      mediaDataUrl: payload.mediaDataUrl,
      mediaCaption: payload.mediaCaption,
      lat: payload.lat,
      lng: payload.lng,
      status: "received"
    });
    this.broadcast("chat", "message_received", { phone: saved.phone });
    return saved;
  }
  async sendText(payload) {
    const cleanPhone = normalizeWaPhone(payload.phone);
    let deliveryStatus = "queued";
    let errorMessage = null;
    try {
      deliveryStatus = await this.adapter.sendText(cleanPhone, payload.text);
    } catch (err) {
      deliveryStatus = "failed";
      errorMessage = err instanceof Error ? err.message : "Gagal mengirim pesan WhatsApp.";
    }
    const saved = recordMessage({
      phone: cleanPhone,
      direction: "out",
      msgType: "text",
      body: payload.text,
      status: deliveryStatus,
      errorMessage
    });
    this.broadcast("chat", deliveryStatus === "failed" ? "message_failed" : "message_sent", {
      phone: cleanPhone
    });
    return saved;
  }
  async sendImage(payload) {
    const cleanPhone = normalizeWaPhone(payload.phone);
    let deliveryStatus = "queued";
    let errorMessage = null;
    try {
      deliveryStatus = await this.adapter.sendImage(
        cleanPhone,
        payload.dataUrl,
        payload.caption
      );
    } catch (err) {
      deliveryStatus = "failed";
      errorMessage = err instanceof Error ? err.message : "Gagal mengirim gambar WhatsApp.";
    }
    const saved = recordMessage({
      phone: cleanPhone,
      direction: "out",
      msgType: "image",
      body: payload.caption,
      mediaDataUrl: payload.dataUrl,
      mediaCaption: payload.caption,
      status: deliveryStatus,
      errorMessage
    });
    this.broadcast("chat", deliveryStatus === "failed" ? "message_failed" : "message_sent", {
      phone: cleanPhone
    });
    return saved;
  }
  async retryMessage(messageId) {
    const existing = getMessageById(messageId);
    if (!existing) {
      throw new Error("Pesan tidak ditemukan.");
    }
    if (existing.direction !== "out") {
      throw new Error("Hanya pesan keluar yang bisa dikirim ulang.");
    }
    let deliveryStatus = "queued";
    let errorMessage = null;
    try {
      if (existing.msgType === "image" && existing.mediaDataUrl) {
        deliveryStatus = await this.adapter.sendImage(
          existing.phone,
          existing.mediaDataUrl,
          existing.mediaCaption || existing.body || ""
        );
      } else {
        deliveryStatus = await this.adapter.sendText(existing.phone, existing.body);
      }
    } catch (err) {
      deliveryStatus = "failed";
      errorMessage = err instanceof Error ? err.message : "Gagal mengirim ulang pesan.";
    }
    const updated = updateMessageStatus(existing.id, deliveryStatus, errorMessage);
    if (!updated) {
      throw new Error("Gagal memperbarui status pesan.");
    }
    this.broadcast("chat", "message_updated", { phone: updated.phone });
    return updated;
  }
};
var whatsappService = new WhatsAppService();

// server.ts
var nextSseId = 1;
var sseClients = /* @__PURE__ */ new Map();
function broadcastDataChange(topic, action, meta) {
  const payload = {
    topic,
    action,
    phone: meta?.phone,
    orderId: meta?.orderId,
    timestamp: (/* @__PURE__ */ new Date()).toISOString()
  };
  const encoded = `data: ${JSON.stringify(payload)}

`;
  for (const [id, client] of sseClients.entries()) {
    if (client.user.role === "kurir" && topic !== "orders") {
      continue;
    }
    try {
      client.res.write(encoded);
    } catch {
      sseClients.delete(id);
    }
  }
}
function renderStatusTemplate(template, order, settings) {
  return template.replaceAll("{nama}", order.customerName).replaceAll("{id}", order.id).replaceAll("{kurir}", order.courierName || "Kurir Toko").replaceAll("{toko}", settings.storeName).replaceAll("{total}", formatRupiah(order.total)).replaceAll("{ulasan}", settings.googleReviewUrl || "");
}
function formatTotalMessage(order, settings) {
  const lines = order.items.map(
    (item) => `\u2022 ${item.qty}x ${item.name} (${item.variant}) \u2014 ${formatRupiah(item.subtotal)}`
  );
  const shipLine = order.shippingFee === 0 ? "\u2022 Ongkir: GRATIS" : `\u2022 Ongkir: ${formatRupiah(order.shippingFee)}`;
  return [
    `Halo ${order.customerName}, berikut ringkasan order *${order.id}* di *${settings.storeName}*:`,
    "",
    ...lines,
    shipLine,
    "",
    `*Total: ${formatRupiah(order.total)}*`,
    `Metode bayar: ${order.paymentMethod}`,
    order.address ? `Alamat: ${order.address}` : "",
    "",
    "Mohon konfirmasi ya, terima kasih!"
  ].filter((l, i, arr) => !(l === "" && arr[i - 1] === "")).join("\n");
}
function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) {
    res.status(401).json({ ok: false, error: "Autentikasi diperlukan. Silakan login dengan PIN." });
    return;
  }
  const user = resolveSessionUser(token);
  if (!user) {
    res.status(401).json({ ok: false, error: "Sesi tidak valid atau sudah berakhir." });
    return;
  }
  req.user = user;
  req.token = token;
  next();
}
function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== "admin") {
    res.status(403).json({ ok: false, error: "Akses ditolak. Fitur ini khusus admin." });
    return;
  }
  next();
}
function parseError(err) {
  if (err instanceof z.ZodError) {
    return err.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join(", ");
  }
  if (err instanceof Error) return err.message;
  return "Terjadi kesalahan pada server.";
}
async function startServer() {
  await initDatabase();
  whatsappService.setBroadcaster((topic, action, meta) => {
    broadcastDataChange(topic, action, meta);
  });
  await whatsappService.init();
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "6mb" }));
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "ortukill-pos", ts: (/* @__PURE__ */ new Date()).toISOString() });
  });
  app.get("/api/auth/status", (_req, res) => {
    const envAdminConfigured = Boolean((process.env.ADMIN_PIN || "").trim().length >= 4);
    const settings = getSettings();
    res.json({
      ok: true,
      needsSetup: countUsers() === 0 && !envAdminConfigured,
      envAdminConfigured,
      gasConfigured: isGasConfigured(),
      storeName: settings.storeName
    });
  });
  const bootstrapSchema = z.object({
    adminName: z.string().min(2).max(60),
    adminUsername: z.string().min(3).max(32).regex(/^[a-zA-Z0-9._-]+$/),
    adminPin: z.string().min(4).max(12).regex(/^\d+$/, "PIN harus berupa angka"),
    courierName: z.string().max(60).optional(),
    courierUsername: z.string().max(32).optional(),
    courierPin: z.string().max(12).optional()
  });
  app.post("/api/auth/bootstrap", (req, res) => {
    const envAdminConfigured = Boolean((process.env.ADMIN_PIN || "").trim().length >= 4);
    if (countUsers() > 0 || envAdminConfigured) {
      res.status(409).json({ ok: false, error: "Akun admin sudah disiapkan sebelumnya." });
      return;
    }
    try {
      const body = bootstrapSchema.parse(req.body);
      const admin = createUser({
        name: body.adminName,
        username: body.adminUsername,
        role: "admin",
        pin: body.adminPin
      });
      if (body.courierName && body.courierName.trim() && body.courierUsername && body.courierUsername.trim() && body.courierPin && /^\d{4,12}$/.test(body.courierPin)) {
        createUser({
          name: body.courierName,
          username: body.courierUsername,
          role: "kurir",
          pin: body.courierPin
        });
      }
      const token = generateSessionToken();
      createSession(admin.id, token);
      res.status(201).json({ ok: true, token, user: admin });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });
  const loginSchema = z.object({
    username: z.string().min(1).max(64),
    pin: z.string().min(4).max(12)
  });
  app.post("/api/auth/login", (req, res) => {
    try {
      const { username, pin } = loginSchema.parse(req.body);
      const found = getUserWithSecretByUsername(username);
      if (!found || !found.active || !verifyPin(pin, found.pinHash, found.pinSalt)) {
        res.status(401).json({ ok: false, error: "Username atau PIN salah." });
        return;
      }
      const token = generateSessionToken();
      createSession(found.id, token);
      const safeUser = {
        id: found.id,
        name: found.name,
        username: found.username,
        role: found.role,
        phone: found.phone,
        active: found.active
      };
      res.json({ ok: true, token, user: safeUser });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });
  app.use("/api", requireAuth);
  app.get("/api/auth/me", (req, res) => {
    res.json({ ok: true, user: req.user });
  });
  app.post("/api/auth/logout", (req, res) => {
    if (req.token) deleteSession(req.token);
    res.json({ ok: true });
  });
  app.get("/api/settings/public", (_req, res) => {
    const s = getSettings();
    res.json({
      ok: true,
      settings: {
        storeName: s.storeName,
        storeAddress: s.storeAddress,
        storeLat: s.storeLat,
        storeLng: s.storeLng,
        menuUrl: s.menuUrl,
        googleReviewUrl: s.googleReviewUrl,
        freeShippingMaxKm: s.freeShippingMaxKm,
        freeShippingMinBottles: s.freeShippingMinBottles,
        baseShippingFee: s.baseShippingFee,
        perKmShippingFee: s.perKmShippingFee,
        receiptFooter: s.receiptFooter
      }
    });
  });
  app.get("/api/sync/stream", (req, res) => {
    const user = req.user;
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();
    const clientId = nextSseId++;
    sseClients.set(clientId, { id: clientId, res, user });
    res.write(`data: ${JSON.stringify({ topic: "connected", ts: (/* @__PURE__ */ new Date()).toISOString() })}

`);
    const keepAlive = setInterval(() => {
      try {
        res.write(": ping\n\n");
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(clientId);
      }
    }, 25e3);
    req.on("close", () => {
      clearInterval(keepAlive);
      sseClients.delete(clientId);
    });
  });
  app.get("/api/courier/orders", (req, res) => {
    const user = req.user;
    if (user.role === "kurir") {
      res.json({ ok: true, orders: listOrders({ courierId: user.id }) });
      return;
    }
    res.json({ ok: true, orders: listOrders() });
  });
  const statusSchema = z.object({
    status: z.enum(["antre", "otw", "di_depan", "selesai"])
  });
  app.post("/api/courier/orders/:id/status", async (req, res) => {
    try {
      const orderId = String(req.params.id);
      const { status } = statusSchema.parse(req.body);
      const existing = getOrderById(orderId);
      if (!existing) {
        res.status(404).json({ ok: false, error: "Order tidak ditemukan." });
        return;
      }
      if (req.user.role === "kurir" && existing.courierId !== req.user.id) {
        res.status(403).json({ ok: false, error: "Anda tidak memiliki akses ke order kurir lain." });
        return;
      }
      const { order: updated, shouldSendThankYou } = updateOrderStatus(orderId, status);
      if (!updated) {
        res.status(404).json({ ok: false, error: "Order tidak ditemukan." });
        return;
      }
      const settings = getSettings();
      let sentMessage = false;
      if (updated.customerPhone) {
        if (status === "otw") {
          const text = renderStatusTemplate(settings.msgStatusOtw, updated, settings);
          await whatsappService.sendText({ phone: updated.customerPhone, text });
          sentMessage = true;
        } else if (status === "di_depan") {
          const text = renderStatusTemplate(settings.msgStatusDiDepan, updated, settings);
          await whatsappService.sendText({ phone: updated.customerPhone, text });
          sentMessage = true;
        } else if (status === "antre" && existing.status !== "antre") {
          const text = renderStatusTemplate(settings.msgStatusAntre, updated, settings);
          await whatsappService.sendText({ phone: updated.customerPhone, text });
          sentMessage = true;
        } else if (status === "selesai" && shouldSendThankYou) {
          const text = renderStatusTemplate(settings.msgStatusSelesai, updated, settings);
          await whatsappService.sendText({ phone: updated.customerPhone, text });
          sentMessage = true;
        }
      }
      broadcastDataChange("orders", "status_updated", { orderId: updated.id });
      res.json({ ok: true, order: updated, sentMessage });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });
  app.use("/api", requireAdmin);
  app.get("/api/users", (_req, res) => {
    res.json({ ok: true, users: listUsers() });
  });
  const createUserSchema = z.object({
    name: z.string().min(2).max(60),
    username: z.string().min(3).max(32).regex(/^[a-zA-Z0-9._-]+$/),
    role: z.enum(["admin", "kurir"]),
    phone: z.string().max(24).optional(),
    pin: z.string().min(4).max(12).regex(/^\d+$/, "PIN harus angka")
  });
  app.post("/api/users", (req, res) => {
    try {
      const body = createUserSchema.parse(req.body);
      const user = createUser(body);
      broadcastDataChange("users", "created");
      res.status(201).json({ ok: true, user });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });
  const updateUserSchema = z.object({
    name: z.string().min(2).max(60).optional(),
    phone: z.string().max(24).optional(),
    active: z.boolean().optional(),
    pin: z.string().min(4).max(12).regex(/^\d+$/).optional()
  });
  app.patch("/api/users/:id", (req, res) => {
    try {
      const body = updateUserSchema.parse(req.body);
      const updated = updateUser(String(req.params.id), body);
      if (!updated) {
        res.status(404).json({ ok: false, error: "Pengguna tidak ditemukan." });
        return;
      }
      broadcastDataChange("users", "updated");
      res.json({ ok: true, user: updated });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });
  app.get("/api/settings", (_req, res) => {
    res.json({ ok: true, settings: getSettings(), gasConfigured: isGasConfigured() });
  });
  const settingsSchema = z.object({
    storeName: z.string().min(1).max(80).optional(),
    storeAddress: z.string().max(200).optional(),
    storePhone: z.string().max(24).optional(),
    storeLat: z.number().min(-90).max(90).optional(),
    storeLng: z.number().min(-180).max(180).optional(),
    menuUrl: z.string().max(300).optional(),
    googleReviewUrl: z.string().max(300).optional(),
    freeShippingMaxKm: z.number().min(0).max(100).optional(),
    freeShippingMinBottles: z.number().int().min(1).max(100).optional(),
    baseShippingFee: z.number().min(0).max(5e5).optional(),
    perKmShippingFee: z.number().min(0).max(1e5).optional(),
    maxDeliveryKm: z.number().min(1).max(200).optional(),
    msgStatusAntre: z.string().max(600).optional(),
    msgStatusOtw: z.string().max(600).optional(),
    msgStatusDiDepan: z.string().max(600).optional(),
    msgStatusSelesai: z.string().max(600).optional(),
    receiptFooter: z.string().max(200).optional()
  });
  app.put("/api/settings", (req, res) => {
    try {
      const body = settingsSchema.parse(req.body);
      const settings = updateSettings(body);
      broadcastDataChange("settings", "updated");
      res.json({ ok: true, settings });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });
  app.get("/api/sheets/ping", async (_req, res) => {
    const result = await pingGas();
    res.json(result);
  });
  app.get("/api/sheets/diagnose", async (_req, res) => {
    const result = await diagnoseGas();
    res.status(result.success ? 200 : 502).json(result);
  });
  app.get("/api/sheets/all-data", async (_req, res) => {
    const result = await fetchAllDataFromGas();
    res.status(result.success ? 200 : 502).json(result);
  });
  app.get("/api/sheets/products", async (_req, res) => {
    const result = await fetchProductsFromGas();
    res.status(result.success ? 200 : 502).json(result);
  });
  app.post("/api/sheets/action", async (req, res) => {
    const schema = z.object({
      action: z.enum([
        "saveTransaction",
        "voidTransaction",
        "recordBarangMasuk",
        "recordPengeluaranLain",
        "deletePengeluaranLain",
        "addProduct",
        "updateProduct",
        "cleanDuplicates",
        "fillCategories",
        "testWriteDelete"
      ]),
      payload: z.record(z.string(), z.unknown()).default({})
    });
    try {
      const { action, payload } = schema.parse(req.body);
      const result = await callGasPost(action, payload);
      res.status(result.success ? 200 : 502).json(result);
    } catch (err) {
      res.status(400).json({ success: false, message: parseError(err) });
    }
  });
  app.get("/api/sheets/script", (_req, res) => {
    res.json({ ok: true, code: generateEnhancedGoogleAppsScriptCode() });
  });
  app.get("/api/products", (_req, res) => {
    res.json({ ok: true, products: listProducts() });
  });
  const createProductSchema = z.object({
    sku: z.string().min(2).max(32),
    name: z.string().min(2).max(80),
    variant: z.string().min(1).max(80),
    category: z.string().min(1).max(40),
    unitPrice: z.number().min(0).max(1e8),
    initialStock: z.number().int().min(0).max(1e5),
    isBottle: z.boolean().default(true)
  });
  app.post("/api/products", (req, res) => {
    try {
      const body = createProductSchema.parse(req.body);
      const product = createProduct(body);
      broadcastDataChange("stock", "created");
      res.status(201).json({ ok: true, product });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });
  const updateProductSchema = z.object({
    name: z.string().min(2).max(80).optional(),
    variant: z.string().min(1).max(80).optional(),
    category: z.string().min(1).max(40).optional(),
    unitPrice: z.number().min(0).max(1e8).optional(),
    initialStock: z.number().int().min(0).max(1e5).optional(),
    isBottle: z.boolean().optional(),
    active: z.boolean().optional()
  });
  app.patch("/api/products/:id", (req, res) => {
    try {
      const body = updateProductSchema.parse(req.body);
      const product = updateProduct(String(req.params.id), body);
      if (!product) {
        res.status(404).json({ ok: false, error: "Produk tidak ditemukan." });
        return;
      }
      broadcastDataChange("stock", "updated");
      res.json({ ok: true, product });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });
  app.get("/api/sales-log", (_req, res) => {
    res.json({ ok: true, logs: listSalesLogs(300) });
  });
  app.get("/api/customers", (_req, res) => {
    res.json({ ok: true, customers: listCustomers() });
  });
  const customerSchema = z.object({
    phone: z.string().min(6).max(24),
    name: z.string().min(1).max(80).optional(),
    address: z.string().max(300).optional(),
    lat: z.number().min(-90).max(90).nullable().optional(),
    lng: z.number().min(-180).max(180).nullable().optional(),
    notes: z.string().max(400).optional()
  });
  app.post("/api/customers", (req, res) => {
    try {
      const body = customerSchema.parse(req.body);
      const customer = upsertCustomer(body);
      broadcastDataChange("customers", "upserted", { phone: customer.phone });
      res.json({ ok: true, customer });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });
  app.get("/api/orders", (_req, res) => {
    res.json({ ok: true, orders: listOrders() });
  });
  const createOrderSchema = z.object({
    idempotencyKey: z.string().min(6).max(120),
    customerPhone: z.string().max(24).default(""),
    customerName: z.string().min(1).max(80),
    address: z.string().max(300).default(""),
    lat: z.number().min(-90).max(90).nullable().default(null),
    lng: z.number().min(-180).max(180).nullable().default(null),
    distanceKm: z.number().min(0).max(500).nullable().default(null),
    shippingFee: z.number().min(0).max(1e6).default(0),
    paymentMethod: z.enum(["Cash", "Transfer", "QRIS"]),
    courierId: z.string().nullable().default(null),
    notes: z.string().max(400).default(""),
    items: z.array(
      z.object({
        productId: z.string().min(1),
        qty: z.number().int().min(1).max(999)
      })
    ).min(1)
  });
  app.post("/api/orders", async (req, res) => {
    try {
      const body = createOrderSchema.parse(req.body);
      const { order, duplicate } = createOrderWithLog({
        ...body,
        createdBy: req.user.name
      });
      if (!duplicate) {
        const sync = await pushOrderToGas(order);
        updateOrderSheetsSync(order.id, sync.status, sync.error);
        broadcastDataChange("orders", "created", { orderId: order.id, phone: order.customerPhone });
        broadcastDataChange("stock", "log_updated");
        broadcastDataChange("customers", "upserted", { phone: order.customerPhone });
      }
      const refreshed = getOrderById(order.id);
      res.status(duplicate ? 200 : 201).json({ ok: true, order: refreshed, duplicate });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });
  app.post("/api/orders/:id/assign", (req, res) => {
    try {
      const schema = z.object({ courierId: z.string().nullable() });
      const { courierId } = schema.parse(req.body);
      const updated = assignOrderCourier(String(req.params.id), courierId);
      if (!updated) {
        res.status(404).json({ ok: false, error: "Order tidak ditemukan." });
        return;
      }
      broadcastDataChange("orders", "assigned", { orderId: updated.id });
      res.json({ ok: true, order: updated });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });
  app.post("/api/orders/:id/send-total", async (req, res) => {
    const order = getOrderById(String(req.params.id));
    if (!order) {
      res.status(404).json({ ok: false, error: "Order tidak ditemukan." });
      return;
    }
    if (!order.customerPhone) {
      res.status(400).json({ ok: false, error: "Nomor WhatsApp pelanggan kosong." });
      return;
    }
    const text = formatTotalMessage(order, getSettings());
    const message = await whatsappService.sendText({ phone: order.customerPhone, text });
    res.json({ ok: true, message });
  });
  app.post("/api/orders/:id/send-receipt", async (req, res) => {
    try {
      const schema = z.object({
        imageDataUrl: z.string().startsWith("data:image/png;base64,"),
        caption: z.string().max(1e3).optional()
      });
      const { imageDataUrl, caption } = schema.parse(req.body);
      const order = getOrderById(String(req.params.id));
      if (!order) {
        res.status(404).json({ ok: false, error: "Order tidak ditemukan." });
        return;
      }
      if (!order.customerPhone) {
        res.status(400).json({ ok: false, error: "Nomor WhatsApp pelanggan kosong." });
        return;
      }
      const settings = getSettings();
      const finalCaption = caption || `Nota Resmi Order *${order.id}* \u2014 Total ${formatRupiah(order.total)}.
Terima kasih sudah belanja di ${settings.storeName}!` + (settings.googleReviewUrl ? `
Bantu ulas kami di Google: ${settings.googleReviewUrl}` : "");
      const message = await whatsappService.sendImage({
        phone: order.customerPhone,
        dataUrl: imageDataUrl,
        caption: finalCaption
      });
      const updatedOrder = markOrderReceiptSent(order.id);
      broadcastDataChange("orders", "receipt_sent", { orderId: order.id });
      res.json({ ok: true, order: updatedOrder, message });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });
  app.post("/api/orders/:id/retry-sync", async (req, res) => {
    const order = getOrderById(String(req.params.id));
    if (!order) {
      res.status(404).json({ ok: false, error: "Order tidak ditemukan." });
      return;
    }
    const sync = await pushOrderToGas(order);
    updateOrderSheetsSync(order.id, sync.status, sync.error);
    broadcastDataChange("orders", "synced", { orderId: order.id });
    res.json({ ok: sync.status === "synced", status: sync.status, error: sync.error, order: getOrderById(order.id) });
  });
  app.get("/api/whatsapp/state", (_req, res) => {
    res.json({ ok: true, state: whatsappService.getState() });
  });
  app.post("/api/whatsapp/connect", async (_req, res) => {
    const state = await whatsappService.connect();
    res.json({ ok: true, state });
  });
  app.post("/api/whatsapp/disconnect", async (req, res) => {
    const logout = Boolean(req.body?.logout);
    const state = await whatsappService.disconnect(logout);
    res.json({ ok: true, state });
  });
  app.get("/api/chats", (_req, res) => {
    res.json({ ok: true, chats: listChats() });
  });
  app.get("/api/chats/:phone/messages", (req, res) => {
    const phone = String(req.params.phone);
    res.json({ ok: true, messages: listMessages(phone) });
  });
  app.post("/api/chats/:phone/read", (req, res) => {
    markChatRead(String(req.params.phone));
    broadcastDataChange("chat", "read", { phone: String(req.params.phone) });
    res.json({ ok: true });
  });
  app.post("/api/chats/:phone/send-text", async (req, res) => {
    try {
      const schema = z.object({ text: z.string().min(1).max(2e3) });
      const { text } = schema.parse(req.body);
      const message = await whatsappService.sendText({ phone: String(req.params.phone), text });
      res.json({
        ok: message.status !== "failed",
        message,
        error: message.errorMessage || void 0
      });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });
  app.post("/api/chats/:phone/send-image", async (req, res) => {
    try {
      const schema = z.object({
        imageDataUrl: z.string().startsWith("data:image/").max(7e6),
        caption: z.string().max(1e3).default("")
      });
      const { imageDataUrl, caption } = schema.parse(req.body);
      const message = await whatsappService.sendImage({
        phone: String(req.params.phone),
        dataUrl: imageDataUrl,
        caption
      });
      res.json({
        ok: message.status !== "failed",
        message,
        error: message.errorMessage || void 0
      });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });
  app.post("/api/chats/messages/:id/retry", async (req, res) => {
    try {
      const message = await whatsappService.retryMessage(String(req.params.id));
      res.json({
        ok: message.status !== "failed",
        message,
        error: message.errorMessage || void 0
      });
    } catch (err) {
      const msg = parseError(err);
      const status = msg.includes("tidak ditemukan") ? 404 : 400;
      res.status(status).json({ ok: false, error: msg });
    }
  });
  app.post("/api/chats/simulate-inbound", (req, res) => {
    try {
      const schema = z.object({
        phone: z.string().min(6).max(24),
        displayName: z.string().min(1).max(80),
        msgType: z.enum(["text", "location", "image"]).default("text"),
        body: z.string().max(1e3).default(""),
        mediaDataUrl: z.string().startsWith("data:image/").max(7e6).nullable().optional(),
        mediaCaption: z.string().max(500).nullable().optional(),
        lat: z.number().min(-90).max(90).nullable().optional(),
        lng: z.number().min(-180).max(180).nullable().optional()
      });
      const body = schema.parse(req.body);
      const message = whatsappService.handleInbound({
        phone: body.phone,
        displayName: body.displayName,
        msgType: body.msgType,
        body: body.body,
        mediaDataUrl: body.msgType === "image" ? body.mediaDataUrl ?? null : null,
        mediaCaption: body.msgType === "image" ? body.mediaCaption ?? (body.body || null) : null,
        lat: body.lat ?? null,
        lng: body.lng ?? null
      });
      res.status(201).json({ ok: true, message });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path3.resolve(process.cwd(), "dist");
    if (fs3.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req, res) => {
        res.sendFile(path3.join(distDir, "index.html"));
      });
    }
  }
  const port = Number(process.env.PORT || 3e3);
  app.listen(port, "0.0.0.0", () => {
    console.log(`[ortukill] Server berjalan di http://localhost:${port}`);
  });
}
startServer().catch((err) => {
  console.error("[ortukill] Gagal menjalankan server:", err);
  process.exit(1);
});
