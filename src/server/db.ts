import fs from 'node:fs';
import path from 'node:path';
import initSqlJs, { type Database, type SqlValue } from 'sql.js';
import type {
  AuthUser,
  ChatMessage,
  ChatThread,
  Customer,
  Order,
  OrderItem,
  OrderStatus,
  PaymentMethod,
  Product,
  SalesLogRow,
  StoreSettings,
  UserRole,
} from '../types.ts';
import { calculateHaversineKm, normalizeWaPhone } from '../utils/parseWhatsAppOrder.ts';
import { generateId, hashPin, hashSessionToken } from './auth.ts';

const DB_PATH = path.resolve(process.cwd(), process.env.SQLITE_DB_PATH || './data/ortukill.sqlite');

export const DEFAULT_SETTINGS: StoreSettings = {
  storeName: 'ORTUKILL',
  storeAddress: 'Jl. Contoh Raya No. 12, Toko Pusat',
  storePhone: '6281200000000',
  storeLat: -6.2088,
  storeLng: 106.8456,
  menuUrl: 'https://menu.ortukill.id',
  googleReviewUrl: 'https://g.page/r/ortukill/review',
  freeShippingMaxKm: 3,
  freeShippingMinBottles: 2,
  baseShippingFee: 8000,
  perKmShippingFee: 2500,
  maxDeliveryKm: 15,
  msgStatusAntre:
    'Halo {nama}, order *{id}* sudah kami terima dan masuk antrean kirim. Nota terlampir ya.',
  msgStatusOtw:
    'Halo {nama}, kurir kami ({kurir}) sedang jalan (OTW) mengantar order *{id}*. Mohon stand by ya.',
  msgStatusDiDepan:
    'Halo {nama}, kurir kami sudah sampai di depan lokasi untuk order *{id}*. Terima kasih!',
  msgStatusSelesai:
    'Order *{id}* sudah selesai diterima. Terima kasih sudah belanja di {toko}! Semoga suka dan ditunggu order berikutnya. Ulasan: {ulasan}',
  receiptFooter: 'Simpan nota ini sebagai bukti transaksi resmi.',
};

interface SeedProduct {
  sku: string;
  name: string;
  variant: string;
  category: string;
  unitPrice: number;
  initialStock: number;
  isBottle: boolean;
}

const STARTER_CATALOG: SeedProduct[] = [
  { sku: 'ORK-KP-01', name: 'Kopi Susu Ortu', variant: 'Original 250ml', category: 'Kopi', unitPrice: 18000, initialStock: 24, isBottle: true },
  { sku: 'ORK-KP-02', name: 'Kopi Susu Ortu', variant: 'Gula Aren 250ml', category: 'Kopi', unitPrice: 20000, initialStock: 18, isBottle: true },
  { sku: 'ORK-KP-03', name: 'Kopi Susu Ortu', variant: 'Strong 1L', category: 'Kopi', unitPrice: 68000, initialStock: 0, isBottle: true },
  { sku: 'ORK-KP-04', name: 'Cold Brew Black', variant: 'House Blend 250ml', category: 'Kopi', unitPrice: 22000, initialStock: 12, isBottle: true },
  { sku: 'ORK-MT-01', name: 'Matcha Latte', variant: 'Creamy 250ml', category: 'Non-Kopi', unitPrice: 24000, initialStock: 15, isBottle: true },
  { sku: 'ORK-MT-02', name: 'Coklat Klasik', variant: 'Dark Choco 250ml', category: 'Non-Kopi', unitPrice: 22000, initialStock: 9, isBottle: true },
  { sku: 'ORK-MT-03', name: 'Matcha Latte', variant: 'Literan 1L', category: 'Non-Kopi', unitPrice: 82000, initialStock: 0, isBottle: true },
  { sku: 'ORK-TH-01', name: 'Thai Tea Ortu', variant: 'Original 250ml', category: 'Teh', unitPrice: 16000, initialStock: 20, isBottle: true },
  { sku: 'ORK-TH-02', name: 'Lemon Tea Fresh', variant: 'Low Sugar 250ml', category: 'Teh', unitPrice: 15000, initialStock: 14, isBottle: true },
  { sku: 'ORK-SN-01', name: 'Roti Butter', variant: 'Original Pack', category: 'Snack', unitPrice: 14000, initialStock: 10, isBottle: false },
];

let dbInstance: Database | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function persistSync(): void {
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

export function schedulePersist(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      persistSync();
    } catch (err) {
      console.error('[db] Gagal menyimpan SQLite:', err);
    }
  }, 50);
}

function execAll(sql: string, params: SqlValue[] = []): Array<Record<string, unknown>> {
  const db = getDb();
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows: Array<Record<string, unknown>> = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

function execOne(sql: string, params: SqlValue[] = []): Record<string, unknown> | null {
  const rows = execAll(sql, params);
  return rows[0] || null;
}

function execRun(sql: string, params: SqlValue[] = []): void {
  const db = getDb();
  db.run(sql, params);
  schedulePersist();
}

export function getDb(): Database {
  if (!dbInstance) {
    throw new Error('SQLite database belum diinisialisasi.');
  }
  return dbInstance;
}

export async function initDatabase(): Promise<Database> {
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

  // Safe migration for existing SQLite files created before error_message existed
  const msgCols = execAll('PRAGMA table_info(messages)');
  const hasErrorMsgCol = msgCols.some((c) => String(c.name) === 'error_message');
  if (!hasErrorMsgCol) {
    dbInstance.run('ALTER TABLE messages ADD COLUMN error_message TEXT');
  }

  // Seed default settings keys if missing
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    const existing = execOne('SELECT key FROM settings WHERE key = ?', [key]);
    if (!existing) {
      dbInstance.run('INSERT INTO settings (key, value) VALUES (?, ?)', [key, String(value)]);
    }
  }

  // Seed initial product catalog only when empty
  const prodCountRow = execOne('SELECT COUNT(*) as cnt FROM products');
  const prodCount = Number(prodCountRow?.cnt ?? 0);
  if (prodCount === 0) {
    for (const p of STARTER_CATALOG) {
      dbInstance.run(
        `INSERT INTO products (id, sku, name, variant, category, unit_price, initial_stock, is_bottle, active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [generateId('prd'), p.sku, p.name, p.variant, p.category, p.unitPrice, p.initialStock, p.isBottle ? 1 : 0]
      );
    }
  }

  // If ADMIN_PIN is explicitly set in environment, ensure an env-backed admin user exists
  const envAdminPin = (process.env.ADMIN_PIN || '').trim();
  if (envAdminPin.length >= 4) {
    const { hash, salt } = hashPin(envAdminPin);
    const existing = execOne('SELECT id FROM users WHERE username = ?', ['admin']);
    if (existing) {
      dbInstance.run(
        'UPDATE users SET pin_hash = ?, pin_salt = ?, role = ?, active = 1 WHERE username = ?',
        [hash, salt, 'admin', 'admin']
      );
    } else {
      dbInstance.run(
        `INSERT INTO users (id, name, username, role, phone, pin_hash, pin_salt, active, created_at)
         VALUES (?, ?, ?, 'admin', ?, ?, ?, 1, ?)`,
        [generateId('usr'), 'Admin Utama', 'admin', '', hash, salt, new Date().toISOString()]
      );
    }
  }

  persistSync();
  return dbInstance;
}

// --- Users & Sessions ---

export function countUsers(): number {
  const row = execOne('SELECT COUNT(*) as cnt FROM users');
  return Number(row?.cnt ?? 0);
}

export function listUsers(): AuthUser[] {
  return execAll(
    'SELECT id, name, username, role, phone, active FROM users ORDER BY role ASC, name ASC'
  ).map((r) => ({
    id: String(r.id),
    name: String(r.name),
    username: String(r.username),
    role: String(r.role) as UserRole,
    phone: String(r.phone || ''),
    active: Number(r.active) === 1,
  }));
}

export function getUserWithSecretByUsername(username: string) {
  const row = execOne(
    'SELECT id, name, username, role, phone, pin_hash, pin_salt, active FROM users WHERE LOWER(username) = LOWER(?)',
    [username.trim()]
  );
  if (!row) return null;
  return {
    id: String(row.id),
    name: String(row.name),
    username: String(row.username),
    role: String(row.role) as UserRole,
    phone: String(row.phone || ''),
    pinHash: String(row.pin_hash),
    pinSalt: String(row.pin_salt),
    active: Number(row.active) === 1,
  };
}

export function getUserById(id: string): AuthUser | null {
  const row = execOne('SELECT id, name, username, role, phone, active FROM users WHERE id = ?', [id]);
  if (!row) return null;
  return {
    id: String(row.id),
    name: String(row.name),
    username: String(row.username),
    role: String(row.role) as UserRole,
    phone: String(row.phone || ''),
    active: Number(row.active) === 1,
  };
}

export function createUser(input: {
  name: string;
  username: string;
  role: UserRole;
  phone?: string;
  pin: string;
}): AuthUser {
  const { hash, salt } = hashPin(input.pin);
  const id = generateId('usr');
  const cleanUsername = input.username.trim().toLowerCase();
  execRun(
    `INSERT INTO users (id, name, username, role, phone, pin_hash, pin_salt, active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    [id, input.name.trim(), cleanUsername, input.role, normalizeWaPhone(input.phone || ''), hash, salt, new Date().toISOString()]
  );
  return {
    id,
    name: input.name.trim(),
    username: cleanUsername,
    role: input.role,
    phone: normalizeWaPhone(input.phone || ''),
    active: true,
  };
}

export function updateUser(
  id: string,
  patch: { name?: string; phone?: string; active?: boolean; pin?: string }
): AuthUser | null {
  const current = getUserById(id);
  if (!current) return null;

  const nextName = patch.name !== undefined ? patch.name.trim() : current.name;
  const nextPhone = patch.phone !== undefined ? normalizeWaPhone(patch.phone) : current.phone;
  const nextActive = patch.active !== undefined ? (patch.active ? 1 : 0) : current.active ? 1 : 0;

  if (patch.pin && patch.pin.length >= 4) {
    const { hash, salt } = hashPin(patch.pin);
    execRun(
      'UPDATE users SET name = ?, phone = ?, active = ?, pin_hash = ?, pin_salt = ? WHERE id = ?',
      [nextName, nextPhone, nextActive, hash, salt, id]
    );
  } else {
    execRun('UPDATE users SET name = ?, phone = ?, active = ? WHERE id = ?', [
      nextName,
      nextPhone,
      nextActive,
      id,
    ]);
  }
  return getUserById(id);
}

export function createSession(userId: string, token: string): void {
  const tokenHash = hashSessionToken(token);
  const now = new Date();
  const expires = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 7); // 7 days
  execRun(
    'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
    [tokenHash, userId, expires.toISOString(), now.toISOString()]
  );
}

export function resolveSessionUser(token: string): AuthUser | null {
  if (!token) return null;
  const tokenHash = hashSessionToken(token);
  const row = execOne('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?', [tokenHash]);
  if (!row) return null;
  if (new Date(String(row.expires_at)).getTime() < Date.now()) {
    execRun('DELETE FROM sessions WHERE token_hash = ?', [tokenHash]);
    return null;
  }
  const user = getUserById(String(row.user_id));
  if (!user || !user.active) return null;
  return user;
}

export function deleteSession(token: string): void {
  if (!token) return;
  execRun('DELETE FROM sessions WHERE token_hash = ?', [hashSessionToken(token)]);
}

// --- Settings ---

export function getSettings(): StoreSettings {
  const rows = execAll('SELECT key, value FROM settings');
  const map = new Map<string, string>();
  for (const r of rows) map.set(String(r.key), String(r.value));

  const num = (k: keyof StoreSettings) => {
    const val = Number(map.get(k));
    return Number.isFinite(val) ? val : Number(DEFAULT_SETTINGS[k]);
  };
  const str = (k: keyof StoreSettings) => map.get(k) ?? String(DEFAULT_SETTINGS[k]);

  return {
    storeName: str('storeName'),
    storeAddress: str('storeAddress'),
    storePhone: str('storePhone'),
    storeLat: num('storeLat'),
    storeLng: num('storeLng'),
    menuUrl: str('menuUrl'),
    googleReviewUrl: str('googleReviewUrl'),
    freeShippingMaxKm: num('freeShippingMaxKm'),
    freeShippingMinBottles: num('freeShippingMinBottles'),
    baseShippingFee: num('baseShippingFee'),
    perKmShippingFee: num('perKmShippingFee'),
    maxDeliveryKm: num('maxDeliveryKm'),
    msgStatusAntre: str('msgStatusAntre'),
    msgStatusOtw: str('msgStatusOtw'),
    msgStatusDiDepan: str('msgStatusDiDepan'),
    msgStatusSelesai: str('msgStatusSelesai'),
    receiptFooter: str('receiptFooter'),
  };
}

export function updateSettings(patch: Partial<StoreSettings>): StoreSettings {
  const allowedKeys = Object.keys(DEFAULT_SETTINGS) as Array<keyof StoreSettings>;
  const db = getDb();
  for (const key of allowedKeys) {
    if (patch[key] !== undefined) {
      db.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [
        key,
        String(patch[key]),
      ]);
    }
  }
  schedulePersist();
  return getSettings();
}

// --- Products & Stock (Computed from LOG_PENJUALAN, NEVER manually decremented) ---

export function listProducts(): Product[] {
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
      active: Number(r.active) === 1,
    };
  });
}

export function getProductById(id: string): Product | null {
  return listProducts().find((p) => p.id === id) || null;
}

export function createProduct(input: {
  sku: string;
  name: string;
  variant: string;
  category: string;
  unitPrice: number;
  initialStock: number;
  isBottle: boolean;
}): Product {
  const id = generateId('prd');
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
      input.isBottle ? 1 : 0,
    ]
  );
  return getProductById(id)!;
}

export function updateProduct(
  id: string,
  patch: Partial<{
    name: string;
    variant: string;
    category: string;
    unitPrice: number;
    initialStock: number;
    isBottle: boolean;
    active: boolean;
  }>
): Product | null {
  const existing = execOne('SELECT * FROM products WHERE id = ?', [id]);
  if (!existing) return null;

  execRun(
    `UPDATE products
     SET name = ?, variant = ?, category = ?, unit_price = ?, initial_stock = ?, is_bottle = ?, active = ?
     WHERE id = ?`,
    [
      patch.name !== undefined ? patch.name.trim() : String(existing.name),
      patch.variant !== undefined ? patch.variant.trim() : String(existing.variant),
      patch.category !== undefined ? patch.category.trim() : String(existing.category),
      patch.unitPrice !== undefined ? Math.max(0, Math.round(patch.unitPrice)) : Number(existing.unit_price),
      patch.initialStock !== undefined ? Math.max(0, Math.round(patch.initialStock)) : Number(existing.initial_stock),
      patch.isBottle !== undefined ? (patch.isBottle ? 1 : 0) : Number(existing.is_bottle),
      patch.active !== undefined ? (patch.active ? 1 : 0) : Number(existing.active),
      id,
    ]
  );
  return getProductById(id);
}

// --- Customers (Server-side Customer Book keyed by WhatsApp phone) ---

export function listCustomers(): Customer[] {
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
    address: String(r.address || ''),
    lat: r.lat === null || r.lat === undefined ? null : Number(r.lat),
    lng: r.lng === null || r.lng === undefined ? null : Number(r.lng),
    notes: String(r.notes || ''),
    orderCount: Number(r.order_count || 0),
    totalSpent: Number(r.total_spent || 0),
    lastOrderAt: r.last_order_at ? String(r.last_order_at) : null,
    updatedAt: String(r.updated_at),
  }));
}

export function getCustomerByPhone(phone: string): Customer | null {
  const clean = normalizeWaPhone(phone);
  return listCustomers().find((c) => c.phone === clean) || null;
}

export function upsertCustomer(input: {
  phone: string;
  name?: string;
  address?: string;
  lat?: number | null;
  lng?: number | null;
  notes?: string;
}): Customer {
  const clean = normalizeWaPhone(input.phone);
  const existing = execOne('SELECT * FROM customers WHERE phone = ?', [clean]);
  const now = new Date().toISOString();

  if (existing) {
    execRun(
      `UPDATE customers SET name = ?, address = ?, lat = ?, lng = ?, notes = ?, updated_at = ? WHERE phone = ?`,
      [
        input.name !== undefined && input.name.trim() ? input.name.trim() : String(existing.name),
        input.address !== undefined ? input.address.trim() : String(existing.address || ''),
        input.lat !== undefined ? input.lat : (existing.lat === null ? null : Number(existing.lat)),
        input.lng !== undefined ? input.lng : (existing.lng === null ? null : Number(existing.lng)),
        input.notes !== undefined ? input.notes.trim() : String(existing.notes || ''),
        now,
        clean,
      ]
    );
  } else {
    execRun(
      `INSERT INTO customers (phone, name, address, lat, lng, notes, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        clean,
        (input.name || clean).trim(),
        (input.address || '').trim(),
        input.lat ?? null,
        input.lng ?? null,
        (input.notes || '').trim(),
        now,
      ]
    );
  }
  return getCustomerByPhone(clean)!;
}

// --- Orders & Sales Log ---

function mapOrderRow(r: Record<string, unknown>, itemsMap: Map<string, OrderItem[]>, userMap: Map<string, string>): Order {
  const id = String(r.id);
  const courierId = r.courier_id ? String(r.courier_id) : null;
  return {
    id,
    idempotencyKey: String(r.idempotency_key),
    customerPhone: String(r.customer_phone),
    customerName: String(r.customer_name),
    address: String(r.address || ''),
    lat: r.lat === null || r.lat === undefined ? null : Number(r.lat),
    lng: r.lng === null || r.lng === undefined ? null : Number(r.lng),
    distanceKm: r.distance_km === null || r.distance_km === undefined ? null : Number(r.distance_km),
    shippingFee: Number(r.shipping_fee || 0),
    subtotal: Number(r.subtotal || 0),
    total: Number(r.total || 0),
    paymentMethod: String(r.payment_method) as PaymentMethod,
    status: String(r.status) as OrderStatus,
    courierId,
    courierName: courierId ? userMap.get(courierId) || null : null,
    notes: String(r.notes || ''),
    receiptSentAt: r.receipt_sent_at ? String(r.receipt_sent_at) : null,
    queuedAt: String(r.queued_at),
    otwAt: r.otw_at ? String(r.otw_at) : null,
    arrivedAt: r.arrived_at ? String(r.arrived_at) : null,
    completedAt: r.completed_at ? String(r.completed_at) : null,
    thankYouSentAt: r.thank_you_sent_at ? String(r.thank_you_sent_at) : null,
    sheetsSyncStatus: String(r.sheets_sync_status || 'local') as 'local' | 'synced' | 'error',
    sheetsSyncError: r.sheets_sync_error ? String(r.sheets_sync_error) : null,
    createdAt: String(r.created_at),
    createdBy: String(r.created_by),
    items: itemsMap.get(id) || [],
  };
}

export function listOrders(filter?: { courierId?: string }): Order[] {
  const users = listUsers();
  const userMap = new Map(users.map((u) => [u.id, u.name]));

  const rows = filter?.courierId
    ? execAll('SELECT * FROM orders WHERE courier_id = ? ORDER BY created_at DESC', [filter.courierId])
    : execAll('SELECT * FROM orders ORDER BY created_at DESC');

  const itemRows = execAll('SELECT * FROM order_items');
  const itemsMap = new Map<string, OrderItem[]>();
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
      isBottle: Number(ir.is_bottle) === 1,
    });
    itemsMap.set(orderId, list);
  }

  return rows.map((r) => mapOrderRow(r, itemsMap, userMap));
}

export function getOrderById(orderId: string): Order | null {
  return listOrders().find((o) => o.id === orderId) || null;
}

export function getOrderByIdempotencyKey(key: string): Order | null {
  const row = execOne('SELECT id FROM orders WHERE idempotency_key = ?', [key]);
  if (!row) return null;
  return getOrderById(String(row.id));
}

function nextOrderId(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const prefix = `ORK-${y}${m}${d}-`;
  const row = execOne(
    'SELECT COUNT(*) as cnt FROM orders WHERE id LIKE ?',
    [`${prefix}%`]
  );
  const seq = Number(row?.cnt ?? 0) + 1;
  return `${prefix}${String(seq).padStart(3, '0')}`;
}

export function createOrderWithLog(input: {
  idempotencyKey: string;
  customerPhone: string;
  customerName: string;
  address: string;
  lat: number | null;
  lng: number | null;
  distanceKm: number | null;
  shippingFee: number;
  paymentMethod: PaymentMethod;
  courierId: string | null;
  notes: string;
  createdBy: string;
  items: Array<{ productId: string; qty: number }>;
}): { order: Order; duplicate: boolean } {
  const existing = getOrderByIdempotencyKey(input.idempotencyKey);
  if (existing) {
    return { order: existing, duplicate: true };
  }

  const catalog = listProducts();
  const catalogMap = new Map(catalog.map((p) => [p.id, p]));
  const normalizedItems: OrderItem[] = [];
  let subtotal = 0;

  for (const reqItem of input.items) {
    const product = catalogMap.get(reqItem.productId);
    if (!product) {
      throw new Error(`Produk tidak ditemukan: ${reqItem.productId}`);
    }
    const qty = Math.max(1, Math.min(999, Math.round(reqItem.qty)));
    const lineTotal = product.unitPrice * qty; // Harga Biasa!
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
      isBottle: product.isBottle,
    });
  }

  if (normalizedItems.length === 0) {
    throw new Error('Minimal satu produk harus dipilih.');
  }

  const shippingFee = Math.max(0, Math.round(input.shippingFee));
  const total = subtotal + shippingFee;
  const orderId = nextOrderId();
  const now = new Date().toISOString();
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
      input.createdBy,
    ]
  );

  // Write order_items + LOG_PENJUALAN (1 row per item, Harga Biasa)
  for (const item of normalizedItems) {
    db.run(
      `INSERT INTO order_items (id, order_id, product_id, sku, name, variant, category, qty, unit_price, subtotal, is_bottle)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        generateId('oit'),
        orderId,
        item.productId,
        item.sku,
        item.name,
        item.variant,
        item.category,
        item.qty,
        item.unitPrice,
        item.subtotal,
        item.isBottle ? 1 : 0,
      ]
    );

    db.run(
      `INSERT INTO sales_log (id, order_id, sheet, created_at, customer_name, customer_phone, sku, item_name, variant, qty, unit_price, total, payment_method, courier_name)
       VALUES (?, ?, 'LOG_PENJUALAN', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        generateId('log'),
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
        courier?.name || '',
      ]
    );
  }

  // Write shipping fee to LAIN-LAIN
  if (shippingFee > 0) {
    db.run(
      `INSERT INTO sales_log (id, order_id, sheet, created_at, customer_name, customer_phone, sku, item_name, variant, qty, unit_price, total, payment_method, courier_name)
       VALUES (?, ?, 'LAIN-LAIN', ?, ?, ?, 'ONGKIR', 'Ongkos Kirim', ?, 1, ?, ?, ?, ?)`,
      [
        generateId('log'),
        orderId,
        now,
        input.customerName.trim(),
        cleanPhone,
        input.distanceKm !== null ? `${input.distanceKm} km` : 'Tarif dasar',
        shippingFee,
        shippingFee,
        input.paymentMethod,
        courier?.name || '',
      ]
    );
  }

  // Update server-side Customer Book
  if (cleanPhone) {
    upsertCustomer({
      phone: cleanPhone,
      name: input.customerName.trim(),
      address: input.address.trim(),
      lat: input.lat,
      lng: input.lng,
    });
  }

  schedulePersist();
  return { order: getOrderById(orderId)!, duplicate: false };
}

export function updateOrderSheetsSync(
  orderId: string,
  status: 'local' | 'synced' | 'error',
  error: string | null = null
): void {
  execRun(
    'UPDATE orders SET sheets_sync_status = ?, sheets_sync_error = ? WHERE id = ?',
    [status, error, orderId]
  );
}

export function assignOrderCourier(orderId: string, courierId: string | null): Order | null {
  const courier = courierId ? getUserById(courierId) : null;
  execRun('UPDATE orders SET courier_id = ? WHERE id = ?', [courier ? courier.id : null, orderId]);
  execRun('UPDATE sales_log SET courier_name = ? WHERE order_id = ?', [courier?.name || '', orderId]);
  return getOrderById(orderId);
}

export function markOrderReceiptSent(orderId: string): Order | null {
  execRun('UPDATE orders SET receipt_sent_at = ? WHERE id = ?', [new Date().toISOString(), orderId]);
  return getOrderById(orderId);
}

export function updateOrderStatus(
  orderId: string,
  newStatus: OrderStatus
): { order: Order | null; shouldSendThankYou: boolean } {
  const existing = getOrderById(orderId);
  if (!existing) return { order: null, shouldSendThankYou: false };

  const now = new Date().toISOString();
  let shouldSendThankYou = false;

  if (newStatus === 'antre') {
    execRun('UPDATE orders SET status = ?, queued_at = COALESCE(queued_at, ?) WHERE id = ?', [
      'antre',
      now,
      orderId,
    ]);
  } else if (newStatus === 'otw') {
    execRun('UPDATE orders SET status = ?, otw_at = COALESCE(otw_at, ?) WHERE id = ?', [
      'otw',
      now,
      orderId,
    ]);
  } else if (newStatus === 'di_depan') {
    execRun('UPDATE orders SET status = ?, arrived_at = COALESCE(arrived_at, ?) WHERE id = ?', [
      'di_depan',
      now,
      orderId,
    ]);
  } else if (newStatus === 'selesai') {
    if (!existing.thankYouSentAt) {
      shouldSendThankYou = true;
      execRun(
        'UPDATE orders SET status = ?, completed_at = COALESCE(completed_at, ?), thank_you_sent_at = ? WHERE id = ?',
        ['selesai', now, now, orderId]
      );
    } else {
      execRun('UPDATE orders SET status = ?, completed_at = COALESCE(completed_at, ?) WHERE id = ?', [
        'selesai',
        now,
        orderId,
      ]);
    }
  }

  return { order: getOrderById(orderId), shouldSendThankYou };
}

export function listSalesLogs(limit = 200): SalesLogRow[] {
  return execAll('SELECT * FROM sales_log ORDER BY created_at DESC LIMIT ?', [limit]).map((r) => ({
    id: String(r.id),
    orderId: String(r.order_id),
    sheet: String(r.sheet) as 'LOG_PENJUALAN' | 'LAIN-LAIN',
    createdAt: String(r.created_at),
    customerName: String(r.customer_name),
    customerPhone: String(r.customer_phone),
    sku: String(r.sku),
    itemName: String(r.item_name),
    variant: String(r.variant),
    qty: Number(r.qty),
    unitPrice: Number(r.unit_price),
    total: Number(r.total),
    paymentMethod: String(r.payment_method) as PaymentMethod,
    courierName: String(r.courier_name || ''),
  }));
}

// --- Chats & Messages ---

export function listChats(): ChatThread[] {
  const customers = listCustomers();
  const custMap = new Map(customers.map((c) => [c.phone, c]));

  return execAll('SELECT * FROM chats ORDER BY last_message_at DESC').map((r) => {
    const phone = String(r.phone);
    const customer = custMap.get(phone) || null;
    return {
      phone,
      displayName: customer?.name || String(r.display_name || phone),
      lastMessagePreview: String(r.last_message_preview || ''),
      lastMessageAt: String(r.last_message_at),
      unreadCount: Number(r.unread_count || 0),
      lastLat: r.last_lat === null || r.last_lat === undefined ? null : Number(r.last_lat),
      lastLng: r.last_lng === null || r.last_lng === undefined ? null : Number(r.last_lng),
      lastDistanceKm:
        r.last_distance_km === null || r.last_distance_km === undefined
          ? null
          : Number(r.last_distance_km),
      customer,
    };
  });
}

function mapMessageRow(r: Record<string, unknown>): ChatMessage {
  return {
    id: String(r.id),
    phone: String(r.phone),
    direction: String(r.direction) as 'in' | 'out',
    msgType: String(r.msg_type) as 'text' | 'image' | 'location',
    body: String(r.body || ''),
    mediaDataUrl: r.media_data_url ? String(r.media_data_url) : null,
    mediaCaption: r.media_caption ? String(r.media_caption) : null,
    lat: r.lat === null || r.lat === undefined ? null : Number(r.lat),
    lng: r.lng === null || r.lng === undefined ? null : Number(r.lng),
    distanceKm:
      r.distance_km === null || r.distance_km === undefined ? null : Number(r.distance_km),
    status: String(r.status || 'sent') as 'received' | 'sent' | 'queued' | 'failed',
    errorMessage: r.error_message ? String(r.error_message) : null,
    createdAt: String(r.created_at),
  };
}

export function listMessages(phone: string): ChatMessage[] {
  const clean = normalizeWaPhone(phone);
  return execAll(
    'SELECT * FROM messages WHERE phone = ? ORDER BY created_at ASC',
    [clean]
  ).map(mapMessageRow);
}

export function getMessageById(id: string): ChatMessage | null {
  const row = execOne('SELECT * FROM messages WHERE id = ?', [id]);
  return row ? mapMessageRow(row) : null;
}

export function updateMessageStatus(
  id: string,
  status: 'received' | 'sent' | 'queued' | 'failed',
  errorMessage: string | null = null
): ChatMessage | null {
  const existing = execOne('SELECT id FROM messages WHERE id = ?', [id]);
  if (!existing) return null;
  execRun('UPDATE messages SET status = ?, error_message = ? WHERE id = ?', [
    status,
    errorMessage,
    id,
  ]);
  return getMessageById(id);
}

export function markChatRead(phone: string): void {
  const clean = normalizeWaPhone(phone);
  execRun('UPDATE chats SET unread_count = 0 WHERE phone = ?', [clean]);
}

export function recordMessage(input: {
  phone: string;
  displayName?: string;
  direction: 'in' | 'out';
  msgType: 'text' | 'image' | 'location';
  body?: string;
  mediaDataUrl?: string | null;
  mediaCaption?: string | null;
  lat?: number | null;
  lng?: number | null;
  status?: 'received' | 'sent' | 'queued' | 'failed';
  errorMessage?: string | null;
}): ChatMessage {
  const clean = normalizeWaPhone(input.phone);
  const now = new Date().toISOString();
  const settings = getSettings();

  let distanceKm: number | null = null;
  if (input.lat !== undefined && input.lat !== null && input.lng !== undefined && input.lng !== null) {
    distanceKm = calculateHaversineKm(settings.storeLat, settings.storeLng, input.lat, input.lng);
  }

  const msg: ChatMessage = {
    id: generateId('msg'),
    phone: clean,
    direction: input.direction,
    msgType: input.msgType,
    body: input.body || '',
    mediaDataUrl: input.mediaDataUrl || null,
    mediaCaption: input.mediaCaption || null,
    lat: input.lat ?? null,
    lng: input.lng ?? null,
    distanceKm,
    status: input.status || (input.direction === 'in' ? 'received' : 'sent'),
    errorMessage: input.errorMessage ?? null,
    createdAt: now,
  };

  const preview =
    input.msgType === 'location'
      ? `📍 Lokasi (${distanceKm ?? '?'} km)`
      : input.msgType === 'image'
      ? input.mediaCaption || '📷 Foto / Nota PNG'
      : (input.body || '').slice(0, 120);

  const existingChat = execOne('SELECT * FROM chats WHERE phone = ?', [clean]);
  if (existingChat) {
    const nextUnread =
      input.direction === 'in' ? Number(existingChat.unread_count || 0) + 1 : 0;
    const nextName =
      input.displayName && input.displayName.trim()
        ? input.displayName.trim()
        : String(existingChat.display_name);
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
        input.direction === 'in' ? 1 : 0,
        input.lat ?? null,
        input.lng ?? null,
        distanceKm,
      ]
    );
  }

  // Keep Customer Book synced with phone and latest location pin
  upsertCustomer({
    phone: clean,
    name: input.displayName,
    ...(input.lat !== undefined && input.lat !== null && input.lng !== undefined && input.lng !== null
      ? { lat: input.lat, lng: input.lng }
      : {}),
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
      msg.createdAt,
    ]
  );

  return msg;
}
