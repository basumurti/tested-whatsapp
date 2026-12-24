import type { Order } from '../types.ts';

function getGasConfig() {
  const url = (process.env.GAS_WEB_APP_URL || '').trim();
  const secret = (process.env.GAS_SHARED_SECRET || '').trim();
  return { url, secret, configured: Boolean(url && secret) };
}

export function isGasConfigured(): boolean {
  return getGasConfig().configured;
}

function isSafeHttpsUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && u.hostname.endsWith('google.com');
  } catch {
    return false;
  }
}

export async function pingGas(): Promise<{ ok: boolean; message: string }> {
  const { url, secret, configured } = getGasConfig();
  if (!configured) {
    return {
      ok: false,
      message: 'GAS_WEB_APP_URL dan GAS_SHARED_SECRET belum diisi di file .env server.',
    };
  }
  if (!isSafeHttpsUrl(url)) {
    return {
      ok: false,
      message: 'GAS_WEB_APP_URL harus menggunakan HTTPS menuju script.google.com.',
    };
  }

  try {
    const target = new URL(url);
    target.searchParams.set('action', 'ping');
    target.searchParams.set('secret', secret);
    const res = await fetch(target.toString(), { method: 'GET' });
    const data = (await res.json()) as { ok?: boolean; sheet?: string; error?: string };
    if (!data.ok) {
      return { ok: false, message: data.error || 'Apps Script menolak permintaan.' };
    }
    return { ok: true, message: `Terhubung ke Google Sheets: ${data.sheet || 'OK'}` };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Gagal menghubungi Apps Script.',
    };
  }
}

export async function pushOrderToGas(
  order: Order
): Promise<{ status: 'local' | 'synced' | 'error'; error: string | null }> {
  const { url, secret, configured } = getGasConfig();
  if (!configured) {
    return { status: 'local', error: null };
  }
  if (!isSafeHttpsUrl(url)) {
    return { status: 'error', error: 'GAS_WEB_APP_URL tidak valid (wajib script.google.com).' };
  }

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        secret,
        action: 'append_order',
        order: {
          id: order.id,
          createdAt: order.createdAt,
          customerName: order.customerName,
          customerPhone: order.customerPhone,
          shippingFee: order.shippingFee,
          distanceKm: order.distanceKm,
          paymentMethod: order.paymentMethod,
          courierName: order.courierName || '',
          items: order.items.map((item) => ({
            sku: item.sku,
            name: item.name,
            variant: item.variant,
            qty: item.qty,
            unitPrice: item.unitPrice,
          })),
        },
      }),
    });
    const data = (await res.json()) as { ok?: boolean; error?: string };
    if (!data.ok) {
      return { status: 'error', error: data.error || 'Gagal mencatat ke Google Sheets.' };
    }
    return { status: 'synced', error: null };
  } catch (err) {
    return {
      status: 'error',
      error: err instanceof Error ? err.message : 'Koneksi Apps Script terputus.',
    };
  }
}
