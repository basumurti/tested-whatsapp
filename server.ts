import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { generateSessionToken, verifyPin } from './src/server/auth.ts';
import {
  assignOrderCourier,
  countUsers,
  createOrderWithLog,
  createProduct,
  createSession,
  createUser,
  deleteSession,
  getOrderById,
  getSettings,
  getUserWithSecretByUsername,
  initDatabase,
  listChats,
  listCustomers,
  listMessages,
  listOrders,
  listProducts,
  listSalesLogs,
  listUsers,
  markChatRead,
  markOrderReceiptSent,
  resolveSessionUser,
  updateOrderSheetsSync,
  updateOrderStatus,
  updateProduct,
  updateSettings,
  updateUser,
  upsertCustomer,
} from './src/server/db.ts';
import {
  callGasPost,
  diagnoseGas,
  fetchAllDataFromGas,
  fetchProductsFromGas,
  isGasConfigured,
  pingGas,
  pushOrderToGas,
} from './src/server/gasClient.ts';
import { generateEnhancedGoogleAppsScriptCode } from './src/services/gasCodeGenerator.ts';
import { whatsappService } from './src/server/whatsapp/service.ts';
import type { AuthUser, Order, OrderStatus, StoreSettings, SyncEventPayload } from './src/types.ts';
import { formatRupiah } from './src/utils/parseWhatsAppOrder.ts';

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      token?: string;
    }
  }
}

interface SseClient {
  id: number;
  res: Response;
  user: AuthUser;
}

let nextSseId = 1;
const sseClients = new Map<number, SseClient>();

function broadcastDataChange(
  topic: SyncEventPayload['topic'],
  action: string,
  meta?: { phone?: string; orderId?: string }
): void {
  const payload: SyncEventPayload = {
    topic,
    action,
    phone: meta?.phone,
    orderId: meta?.orderId,
    timestamp: new Date().toISOString(),
  };
  const encoded = `data: ${JSON.stringify(payload)}\n\n`;

  for (const [id, client] of sseClients.entries()) {
    // Couriers only receive order sync events (no chat/stock/customer broadcasts)
    if (client.user.role === 'kurir' && topic !== 'orders') {
      continue;
    }
    try {
      client.res.write(encoded);
    } catch {
      sseClients.delete(id);
    }
  }
}

function renderStatusTemplate(
  template: string,
  order: Order,
  settings: StoreSettings
): string {
  return template
    .replaceAll('{nama}', order.customerName)
    .replaceAll('{id}', order.id)
    .replaceAll('{kurir}', order.courierName || 'Kurir Toko')
    .replaceAll('{toko}', settings.storeName)
    .replaceAll('{total}', formatRupiah(order.total))
    .replaceAll('{ulasan}', settings.googleReviewUrl || '');
}

function formatTotalMessage(order: Order, settings: StoreSettings): string {
  const lines = order.items.map(
    (item) => `• ${item.qty}x ${item.name} (${item.variant}) — ${formatRupiah(item.subtotal)}`
  );
  const shipLine =
    order.shippingFee === 0
      ? '• Ongkir: GRATIS'
      : `• Ongkir: ${formatRupiah(order.shippingFee)}`;
  return [
    `Halo ${order.customerName}, berikut ringkasan order *${order.id}* di *${settings.storeName}*:`,
    '',
    ...lines,
    shipLine,
    '',
    `*Total: ${formatRupiah(order.total)}*`,
    `Metode bayar: ${order.paymentMethod}`,
    order.address ? `Alamat: ${order.address}` : '',
    '',
    'Mohon konfirmasi ya, terima kasih!',
  ]
    .filter((l, i, arr) => !(l === '' && arr[i - 1] === ''))
    .join('\n');
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ ok: false, error: 'Autentikasi diperlukan. Silakan login dengan PIN.' });
    return;
  }
  const user = resolveSessionUser(token);
  if (!user) {
    res.status(401).json({ ok: false, error: 'Sesi tidak valid atau sudah berakhir.' });
    return;
  }
  req.user = user;
  req.token = token;
  next();
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ ok: false, error: 'Akses ditolak. Fitur ini khusus admin.' });
    return;
  }
  next();
}

function parseError(err: unknown): string {
  if (err instanceof z.ZodError) {
    return err.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join(', ');
  }
  if (err instanceof Error) return err.message;
  return 'Terjadi kesalahan pada server.';
}

async function startServer() {
  await initDatabase();
  whatsappService.setBroadcaster((topic, action, meta) => {
    broadcastDataChange(topic, action, meta);
  });
  await whatsappService.init();

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '6mb' }));

  // Lightweight security headers (avoid X-Frame-Options for AI Studio iframe preview)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // --- Public Routes ---
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'ortukill-pos', ts: new Date().toISOString() });
  });

  app.get('/api/auth/status', (_req, res) => {
    const envAdminConfigured = Boolean((process.env.ADMIN_PIN || '').trim().length >= 4);
    const settings = getSettings();
    res.json({
      ok: true,
      needsSetup: countUsers() === 0 && !envAdminConfigured,
      envAdminConfigured,
      gasConfigured: isGasConfigured(),
      storeName: settings.storeName,
    });
  });

  const bootstrapSchema = z.object({
    adminName: z.string().min(2).max(60),
    adminUsername: z.string().min(3).max(32).regex(/^[a-zA-Z0-9._-]+$/),
    adminPin: z.string().min(4).max(12).regex(/^\d+$/, 'PIN harus berupa angka'),
    courierName: z.string().max(60).optional(),
    courierUsername: z.string().max(32).optional(),
    courierPin: z.string().max(12).optional(),
  });

  app.post('/api/auth/bootstrap', (req, res) => {
    const envAdminConfigured = Boolean((process.env.ADMIN_PIN || '').trim().length >= 4);
    if (countUsers() > 0 || envAdminConfigured) {
      res.status(409).json({ ok: false, error: 'Akun admin sudah disiapkan sebelumnya.' });
      return;
    }
    try {
      const body = bootstrapSchema.parse(req.body);
      const admin = createUser({
        name: body.adminName,
        username: body.adminUsername,
        role: 'admin',
        pin: body.adminPin,
      });

      if (
        body.courierName &&
        body.courierName.trim() &&
        body.courierUsername &&
        body.courierUsername.trim() &&
        body.courierPin &&
        /^\d{4,12}$/.test(body.courierPin)
      ) {
        createUser({
          name: body.courierName,
          username: body.courierUsername,
          role: 'kurir',
          pin: body.courierPin,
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
    pin: z.string().min(4).max(12),
  });

  app.post('/api/auth/login', (req, res) => {
    try {
      const { username, pin } = loginSchema.parse(req.body);
      const found = getUserWithSecretByUsername(username);
      if (!found || !found.active || !verifyPin(pin, found.pinHash, found.pinSalt)) {
        res.status(401).json({ ok: false, error: 'Username atau PIN salah.' });
        return;
      }
      const token = generateSessionToken();
      createSession(found.id, token);
      const safeUser: AuthUser = {
        id: found.id,
        name: found.name,
        username: found.username,
        role: found.role,
        phone: found.phone,
        active: found.active,
      };
      res.json({ ok: true, token, user: safeUser });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });

  // --- Everything below requires authentication ---
  app.use('/api', requireAuth);

  app.get('/api/auth/me', (req, res) => {
    res.json({ ok: true, user: req.user });
  });

  app.post('/api/auth/logout', (req, res) => {
    if (req.token) deleteSession(req.token);
    res.json({ ok: true });
  });

  app.get('/api/settings/public', (_req, res) => {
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
        receiptFooter: s.receiptFooter,
      },
    });
  });

  // Authenticated SSE stream
  app.get('/api/sync/stream', (req, res) => {
    const user = req.user!;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const clientId = nextSseId++;
    sseClients.set(clientId, { id: clientId, res, user });
    res.write(`data: ${JSON.stringify({ topic: 'connected', ts: new Date().toISOString() })}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(clientId);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(clientId);
    });
  });

  // --- Courier Routes (Strict Ownership Enforced Server-Side) ---
  app.get('/api/courier/orders', (req, res) => {
    const user = req.user!;
    if (user.role === 'kurir') {
      res.json({ ok: true, orders: listOrders({ courierId: user.id }) });
      return;
    }
    res.json({ ok: true, orders: listOrders() });
  });

  const statusSchema = z.object({
    status: z.enum(['antre', 'otw', 'di_depan', 'selesai']),
  });

  app.post('/api/courier/orders/:id/status', async (req, res) => {
    try {
      const orderId = String(req.params.id);
      const { status } = statusSchema.parse(req.body);
      const existing = getOrderById(orderId);
      if (!existing) {
        res.status(404).json({ ok: false, error: 'Order tidak ditemukan.' });
        return;
      }

      // Enforce ownership strictly for couriers
      if (req.user!.role === 'kurir' && existing.courierId !== req.user!.id) {
        res.status(403).json({ ok: false, error: 'Anda tidak memiliki akses ke order kurir lain.' });
        return;
      }

      const { order: updated, shouldSendThankYou } = updateOrderStatus(orderId, status as OrderStatus);
      if (!updated) {
        res.status(404).json({ ok: false, error: 'Order tidak ditemukan.' });
        return;
      }

      const settings = getSettings();
      let sentMessage = false;

      if (updated.customerPhone) {
        if (status === 'otw') {
          const text = renderStatusTemplate(settings.msgStatusOtw, updated, settings);
          await whatsappService.sendText({ phone: updated.customerPhone, text });
          sentMessage = true;
        } else if (status === 'di_depan') {
          const text = renderStatusTemplate(settings.msgStatusDiDepan, updated, settings);
          await whatsappService.sendText({ phone: updated.customerPhone, text });
          sentMessage = true;
        } else if (status === 'antre' && existing.status !== 'antre') {
          const text = renderStatusTemplate(settings.msgStatusAntre, updated, settings);
          await whatsappService.sendText({ phone: updated.customerPhone, text });
          sentMessage = true;
        } else if (status === 'selesai' && shouldSendThankYou) {
          const text = renderStatusTemplate(settings.msgStatusSelesai, updated, settings);
          await whatsappService.sendText({ phone: updated.customerPhone, text });
          sentMessage = true;
        }
      }

      broadcastDataChange('orders', 'status_updated', { orderId: updated.id });
      res.json({ ok: true, order: updated, sentMessage });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });

  // --- Admin-only Middleware ---
  app.use('/api', requireAdmin);

  // Users Management
  app.get('/api/users', (_req, res) => {
    res.json({ ok: true, users: listUsers() });
  });

  const createUserSchema = z.object({
    name: z.string().min(2).max(60),
    username: z.string().min(3).max(32).regex(/^[a-zA-Z0-9._-]+$/),
    role: z.enum(['admin', 'kurir']),
    phone: z.string().max(24).optional(),
    pin: z.string().min(4).max(12).regex(/^\d+$/, 'PIN harus angka'),
  });

  app.post('/api/users', (req, res) => {
    try {
      const body = createUserSchema.parse(req.body);
      const user = createUser(body);
      broadcastDataChange('users', 'created');
      res.status(201).json({ ok: true, user });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });

  const updateUserSchema = z.object({
    name: z.string().min(2).max(60).optional(),
    phone: z.string().max(24).optional(),
    active: z.boolean().optional(),
    pin: z.string().min(4).max(12).regex(/^\d+$/).optional(),
  });

  app.patch('/api/users/:id', (req, res) => {
    try {
      const body = updateUserSchema.parse(req.body);
      const updated = updateUser(String(req.params.id), body);
      if (!updated) {
        res.status(404).json({ ok: false, error: 'Pengguna tidak ditemukan.' });
        return;
      }
      broadcastDataChange('users', 'updated');
      res.json({ ok: true, user: updated });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });

  // Settings
  app.get('/api/settings', (_req, res) => {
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
    baseShippingFee: z.number().min(0).max(500000).optional(),
    perKmShippingFee: z.number().min(0).max(100000).optional(),
    maxDeliveryKm: z.number().min(1).max(200).optional(),
    msgStatusAntre: z.string().max(600).optional(),
    msgStatusOtw: z.string().max(600).optional(),
    msgStatusDiDepan: z.string().max(600).optional(),
    msgStatusSelesai: z.string().max(600).optional(),
    receiptFooter: z.string().max(200).optional(),
  });

  app.put('/api/settings', (req, res) => {
    try {
      const body = settingsSchema.parse(req.body);
      const settings = updateSettings(body);
      broadcastDataChange('settings', 'updated');
      res.json({ ok: true, settings });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });

  // Google Sheets Proxy (V3.6 — server-only URL & GAS_SHARED_SECRET)
  app.get('/api/sheets/ping', async (_req, res) => {
    const result = await pingGas();
    res.json(result);
  });

  app.get('/api/sheets/diagnose', async (_req, res) => {
    const result = await diagnoseGas();
    res.status(result.success ? 200 : 502).json(result);
  });

  app.get('/api/sheets/all-data', async (_req, res) => {
    const result = await fetchAllDataFromGas();
    res.status(result.success ? 200 : 502).json(result);
  });

  app.get('/api/sheets/products', async (_req, res) => {
    const result = await fetchProductsFromGas();
    res.status(result.success ? 200 : 502).json(result);
  });

  app.post('/api/sheets/action', async (req, res) => {
    const schema = z.object({
      action: z.enum([
        'saveTransaction',
        'voidTransaction',
        'recordBarangMasuk',
        'recordPengeluaranLain',
        'deletePengeluaranLain',
        'addProduct',
        'updateProduct',
        'cleanDuplicates',
        'fillCategories',
        'testWriteDelete',
      ]),
      payload: z.record(z.string(), z.unknown()).default({}),
    });
    try {
      const { action, payload } = schema.parse(req.body);
      const result = await callGasPost(action, payload);
      res.status(result.success ? 200 : 502).json(result);
    } catch (err) {
      res.status(400).json({ success: false, message: parseError(err) });
    }
  });

  app.get('/api/sheets/script', (_req, res) => {
    res.json({ ok: true, code: generateEnhancedGoogleAppsScriptCode() });
  });

  // Products & Computed Stock
  app.get('/api/products', (_req, res) => {
    res.json({ ok: true, products: listProducts() });
  });

  const createProductSchema = z.object({
    sku: z.string().min(2).max(32),
    name: z.string().min(2).max(80),
    variant: z.string().min(1).max(80),
    category: z.string().min(1).max(40),
    unitPrice: z.number().min(0).max(100000000),
    initialStock: z.number().int().min(0).max(100000),
    isBottle: z.boolean().default(true),
  });

  app.post('/api/products', (req, res) => {
    try {
      const body = createProductSchema.parse(req.body);
      const product = createProduct(body);
      broadcastDataChange('stock', 'created');
      res.status(201).json({ ok: true, product });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });

  const updateProductSchema = z.object({
    name: z.string().min(2).max(80).optional(),
    variant: z.string().min(1).max(80).optional(),
    category: z.string().min(1).max(40).optional(),
    unitPrice: z.number().min(0).max(100000000).optional(),
    initialStock: z.number().int().min(0).max(100000).optional(),
    isBottle: z.boolean().optional(),
    active: z.boolean().optional(),
  });

  app.patch('/api/products/:id', (req, res) => {
    try {
      const body = updateProductSchema.parse(req.body);
      const product = updateProduct(String(req.params.id), body);
      if (!product) {
        res.status(404).json({ ok: false, error: 'Produk tidak ditemukan.' });
        return;
      }
      broadcastDataChange('stock', 'updated');
      res.json({ ok: true, product });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });

  app.get('/api/sales-log', (_req, res) => {
    res.json({ ok: true, logs: listSalesLogs(300) });
  });

  // Customers (Server Customer Book)
  app.get('/api/customers', (_req, res) => {
    res.json({ ok: true, customers: listCustomers() });
  });

  const customerSchema = z.object({
    phone: z.string().min(6).max(24),
    name: z.string().min(1).max(80).optional(),
    address: z.string().max(300).optional(),
    lat: z.number().min(-90).max(90).nullable().optional(),
    lng: z.number().min(-180).max(180).nullable().optional(),
    notes: z.string().max(400).optional(),
  });

  app.post('/api/customers', (req, res) => {
    try {
      const body = customerSchema.parse(req.body);
      const customer = upsertCustomer(body);
      broadcastDataChange('customers', 'upserted', { phone: customer.phone });
      res.json({ ok: true, customer });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });

  // Orders
  app.get('/api/orders', (_req, res) => {
    res.json({ ok: true, orders: listOrders() });
  });

  const createOrderSchema = z.object({
    idempotencyKey: z.string().min(6).max(120),
    customerPhone: z.string().max(24).default(''),
    customerName: z.string().min(1).max(80),
    address: z.string().max(300).default(''),
    lat: z.number().min(-90).max(90).nullable().default(null),
    lng: z.number().min(-180).max(180).nullable().default(null),
    distanceKm: z.number().min(0).max(500).nullable().default(null),
    shippingFee: z.number().min(0).max(1000000).default(0),
    paymentMethod: z.enum(['Cash', 'Transfer', 'QRIS']),
    courierId: z.string().nullable().default(null),
    notes: z.string().max(400).default(''),
    items: z
      .array(
        z.object({
          productId: z.string().min(1),
          qty: z.number().int().min(1).max(999),
        })
      )
      .min(1),
  });

  app.post('/api/orders', async (req, res) => {
    try {
      const body = createOrderSchema.parse(req.body);
      const { order, duplicate } = createOrderWithLog({
        ...body,
        createdBy: req.user!.name,
      });

      if (!duplicate) {
        const sync = await pushOrderToGas(order);
        updateOrderSheetsSync(order.id, sync.status, sync.error);
        broadcastDataChange('orders', 'created', { orderId: order.id, phone: order.customerPhone });
        broadcastDataChange('stock', 'log_updated');
        broadcastDataChange('customers', 'upserted', { phone: order.customerPhone });
      }

      const refreshed = getOrderById(order.id)!;
      res.status(duplicate ? 200 : 201).json({ ok: true, order: refreshed, duplicate });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });

  app.post('/api/orders/:id/assign', (req, res) => {
    try {
      const schema = z.object({ courierId: z.string().nullable() });
      const { courierId } = schema.parse(req.body);
      const updated = assignOrderCourier(String(req.params.id), courierId);
      if (!updated) {
        res.status(404).json({ ok: false, error: 'Order tidak ditemukan.' });
        return;
      }
      broadcastDataChange('orders', 'assigned', { orderId: updated.id });
      res.json({ ok: true, order: updated });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });

  app.post('/api/orders/:id/send-total', async (req, res) => {
    const order = getOrderById(String(req.params.id));
    if (!order) {
      res.status(404).json({ ok: false, error: 'Order tidak ditemukan.' });
      return;
    }
    if (!order.customerPhone) {
      res.status(400).json({ ok: false, error: 'Nomor WhatsApp pelanggan kosong.' });
      return;
    }
    const text = formatTotalMessage(order, getSettings());
    const message = await whatsappService.sendText({ phone: order.customerPhone, text });
    res.json({ ok: true, message });
  });

  app.post('/api/orders/:id/send-receipt', async (req, res) => {
    try {
      const schema = z.object({
        imageDataUrl: z.string().startsWith('data:image/png;base64,'),
        caption: z.string().max(1000).optional(),
      });
      const { imageDataUrl, caption } = schema.parse(req.body);
      const order = getOrderById(String(req.params.id));
      if (!order) {
        res.status(404).json({ ok: false, error: 'Order tidak ditemukan.' });
        return;
      }
      if (!order.customerPhone) {
        res.status(400).json({ ok: false, error: 'Nomor WhatsApp pelanggan kosong.' });
        return;
      }

      const settings = getSettings();
      const finalCaption =
        caption ||
        `Nota Resmi Order *${order.id}* — Total ${formatRupiah(order.total)}.\n` +
          `Terima kasih sudah belanja di ${settings.storeName}!` +
          (settings.googleReviewUrl ? `\nBantu ulas kami di Google: ${settings.googleReviewUrl}` : '');

      const message = await whatsappService.sendImage({
        phone: order.customerPhone,
        dataUrl: imageDataUrl,
        caption: finalCaption,
      });
      const updatedOrder = markOrderReceiptSent(order.id);
      broadcastDataChange('orders', 'receipt_sent', { orderId: order.id });
      res.json({ ok: true, order: updatedOrder, message });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });

  app.post('/api/orders/:id/retry-sync', async (req, res) => {
    const order = getOrderById(String(req.params.id));
    if (!order) {
      res.status(404).json({ ok: false, error: 'Order tidak ditemukan.' });
      return;
    }
    const sync = await pushOrderToGas(order);
    updateOrderSheetsSync(order.id, sync.status, sync.error);
    broadcastDataChange('orders', 'synced', { orderId: order.id });
    res.json({ ok: sync.status === 'synced', status: sync.status, error: sync.error, order: getOrderById(order.id) });
  });

  // WhatsApp Connection Control
  app.get('/api/whatsapp/state', (_req, res) => {
    res.json({ ok: true, state: whatsappService.getState() });
  });

  app.post('/api/whatsapp/connect', async (req, res) => {
    const reset = Boolean(req.body?.reset);
    const state = reset
      ? await whatsappService.resetAndReconnect()
      : await whatsappService.connect();
    res.json({ ok: true, state });
  });

  app.post('/api/whatsapp/reset-session', async (_req, res) => {
    const state = await whatsappService.resetAndReconnect();
    res.json({ ok: true, state });
  });

  app.post('/api/whatsapp/disconnect', async (req, res) => {
    const logout = Boolean(req.body?.logout);
    const state = await whatsappService.disconnect(logout);
    res.json({ ok: true, state });
  });

  // Inbox Chats (Admin-only)
  app.get('/api/chats', (_req, res) => {
    res.json({ ok: true, chats: listChats() });
  });

  app.get('/api/chats/:phone/messages', (req, res) => {
    const phone = String(req.params.phone);
    res.json({ ok: true, messages: listMessages(phone) });
  });

  app.post('/api/chats/:phone/read', (req, res) => {
    markChatRead(String(req.params.phone));
    broadcastDataChange('chat', 'read', { phone: String(req.params.phone) });
    res.json({ ok: true });
  });

  app.post('/api/chats/:phone/send-text', async (req, res) => {
    try {
      const schema = z.object({ text: z.string().min(1).max(2000) });
      const { text } = schema.parse(req.body);
      const message = await whatsappService.sendText({ phone: String(req.params.phone), text });
      res.json({
        ok: message.status !== 'failed',
        message,
        error: message.errorMessage || undefined,
      });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });

  app.post('/api/chats/:phone/send-image', async (req, res) => {
    try {
      const schema = z.object({
        imageDataUrl: z.string().startsWith('data:image/').max(7_000_000),
        caption: z.string().max(1000).default(''),
      });
      const { imageDataUrl, caption } = schema.parse(req.body);
      const message = await whatsappService.sendImage({
        phone: String(req.params.phone),
        dataUrl: imageDataUrl,
        caption,
      });
      res.json({
        ok: message.status !== 'failed',
        message,
        error: message.errorMessage || undefined,
      });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });

  app.post('/api/chats/messages/:id/retry', async (req, res) => {
    try {
      const message = await whatsappService.retryMessage(String(req.params.id));
      res.json({
        ok: message.status !== 'failed',
        message,
        error: message.errorMessage || undefined,
      });
    } catch (err) {
      const msg = parseError(err);
      const status = msg.includes('tidak ditemukan') ? 404 : 400;
      res.status(status).json({ ok: false, error: msg });
    }
  });

  // Local test inbound message route for previewing chat/location/image/suggestion flows without a live phone
  app.post('/api/chats/simulate-inbound', (req, res) => {
    try {
      const schema = z.object({
        phone: z.string().min(6).max(24),
        displayName: z.string().min(1).max(80),
        msgType: z.enum(['text', 'location', 'image']).default('text'),
        body: z.string().max(1000).default(''),
        mediaDataUrl: z.string().startsWith('data:image/').max(7_000_000).nullable().optional(),
        mediaCaption: z.string().max(500).nullable().optional(),
        lat: z.number().min(-90).max(90).nullable().optional(),
        lng: z.number().min(-180).max(180).nullable().optional(),
      });
      const body = schema.parse(req.body);
      const message = whatsappService.handleInbound({
        phone: body.phone,
        displayName: body.displayName,
        msgType: body.msgType,
        body: body.body,
        mediaDataUrl: body.msgType === 'image' ? body.mediaDataUrl ?? null : null,
        mediaCaption: body.msgType === 'image' ? body.mediaCaption ?? (body.body || null) : null,
        lat: body.lat ?? null,
        lng: body.lng ?? null,
      });
      res.status(201).json({ ok: true, message });
    } catch (err) {
      res.status(400).json({ ok: false, error: parseError(err) });
    }
  });

  // Vite dev middleware OR production static dist
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`[ortukill] Server berjalan di http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('[ortukill] Gagal menjalankan server:', err);
  process.exit(1);
});
