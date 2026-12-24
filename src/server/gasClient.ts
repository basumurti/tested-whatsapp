import type { Order } from '../types.ts';

function getGasConfig() {
  const url = (process.env.GAS_WEB_APP_URL || '').trim();
  const secret = (process.env.GAS_SHARED_SECRET || '').trim();
  return { url, secret, configured: Boolean(url && secret) };
}

export function isGasConfigured(): boolean {
  return getGasConfig().configured;
}

function isSafeGasUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && u.hostname === 'script.google.com';
  } catch {
    return false;
  }
}

export interface GasResponse<T = Record<string, unknown>> {
  success: boolean;
  message?: string;
  [key: string]: unknown;
  data?: T;
}

function formatJakartaTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const map = new Map(parts.map((p) => [p.type, p.value]));
  return `${map.get('day')}/${map.get('month')}/${map.get('year')} ${map.get('hour')}:${map.get('minute')}:${map.get('second')}`;
}

function normalizeGasPaymentMethod(method: string): 'CASH' | 'TRANSFER' | 'QRIS' {
  const up = method.trim().toUpperCase();
  if (up.includes('QRIS')) return 'QRIS';
  if (up.includes('TRANS') || up.includes('BCA') || up.includes('JAGO') || up.includes('GOPAY')) {
    return 'TRANSFER';
  }
  return 'CASH';
}

export async function callGasGet(
  action: string,
  extraParams: Record<string, string> = {}
): Promise<GasResponse> {
  const { url, secret, configured } = getGasConfig();
  if (!configured) {
    return {
      success: false,
      message: 'GAS_WEB_APP_URL dan GAS_SHARED_SECRET belum diisi di file .env server.',
    };
  }
  if (!isSafeGasUrl(url)) {
    return {
      success: false,
      message: 'GAS_WEB_APP_URL harus menggunakan HTTPS menuju script.google.com.',
    };
  }

  try {
    const target = new URL(url);
    target.searchParams.set('action', action);
    target.searchParams.set('secret', secret);
    for (const [k, v] of Object.entries(extraParams)) {
      if (v) target.searchParams.set(k, v);
    }
    const res = await fetch(target.toString(), { method: 'GET', redirect: 'follow' });
    const data = (await res.json()) as GasResponse;
    return data;
  } catch (err) {
    return {
      success: false,
      message: err instanceof Error ? err.message : 'Gagal menghubungi Google Apps Script.',
    };
  }
}

export async function callGasPost(
  action: string,
  body: Record<string, unknown> = {}
): Promise<GasResponse> {
  const { url, secret, configured } = getGasConfig();
  if (!configured) {
    return {
      success: false,
      message: 'GAS_WEB_APP_URL dan GAS_SHARED_SECRET belum diisi di file .env server.',
    };
  }
  if (!isSafeGasUrl(url)) {
    return {
      success: false,
      message: 'GAS_WEB_APP_URL harus menggunakan HTTPS menuju script.google.com.',
    };
  }

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'follow',
      body: JSON.stringify({
        ...body,
        action,
        secret,
      }),
    });
    const data = (await res.json()) as GasResponse;
    return data;
  } catch (err) {
    return {
      success: false,
      message: err instanceof Error ? err.message : 'Koneksi Apps Script terputus.',
    };
  }
}

export async function pingGas(): Promise<{ ok: boolean; message: string }> {
  const data = await callGasGet('ping');
  return {
    ok: Boolean(data.success),
    message: String(data.message || (data.success ? 'ORTUKILL POS GAS Online' : 'Gagal terhubung.')),
  };
}

export async function diagnoseGas(): Promise<GasResponse> {
  return callGasGet('diagnose');
}

export async function fetchAllDataFromGas(): Promise<GasResponse> {
  return callGasGet('getAllData');
}

export async function fetchProductsFromGas(): Promise<GasResponse> {
  return callGasGet('getProducts');
}

/**
 * Mengirim transaksi ke endpoint saveTransaction pada Apps Script V3.6.
 * ATURAN V3.6:
 * - LOG_PENJUALAN (B7:M) selalu menggunakan regularPrice (Harga Biasa), bukan Harga Merah.
 * - Ongkir dikirim lewat shippingFee agar Apps Script mencatatnya otomatis ke sheet LAIN-LAIN.
 */
export async function pushOrderToGas(
  order: Order
): Promise<{ status: 'local' | 'synced' | 'error'; error: string | null }> {
  const { configured } = getGasConfig();
  if (!configured) {
    return { status: 'local', error: null };
  }

  const data = await callGasPost('saveTransaction', {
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
        regularPrice: item.unitPrice, // Harga Biasa (bukan Harga Merah)
        cost: 0,
        qty: item.qty,
        total: item.subtotal,
        margin: item.subtotal,
      })),
    },
  });

  if (!data.success) {
    return {
      status: 'error',
      error: String(data.message || 'Gagal mencatat ke Google Sheets.'),
    };
  }
  return { status: 'synced', error: null };
}
