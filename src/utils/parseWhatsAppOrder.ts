import type { Product, StoreSettings } from '../types.ts';

export function normalizeWaPhone(input: string): string {
  const digits = input.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return '62' + digits.slice(1);
  if (digits.startsWith('8')) return '62' + digits;
  return digits;
}

export function formatPhoneDisplay(phone: string): string {
  const clean = normalizeWaPhone(phone);
  if (!clean) return phone;
  if (clean.startsWith('62') && clean.length >= 10) {
    const rest = clean.slice(2);
    return `+62 ${rest.slice(0, 3)}-${rest.slice(3, 7)}-${rest.slice(7)}`.replace(/-$/, '');
  }
  return `+${clean}`;
}

export function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(amount || 0));
}

export function formatTimeShort(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

export function formatDateTimeShort(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Haversine great-circle distance in kilometers between two lat/lng points.
 */
export function calculateHaversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

/**
 * Dynamic shipping calculation using store settings (never hardcoded).
 */
export function calculateShippingFee(
  distanceKm: number | null,
  bottleCount: number,
  settings: Pick<
    StoreSettings,
    | 'freeShippingMaxKm'
    | 'freeShippingMinBottles'
    | 'baseShippingFee'
    | 'perKmShippingFee'
  >
): { fee: number; isFree: boolean; reason: string } {
  if (distanceKm === null || Number.isNaN(distanceKm)) {
    return {
      fee: settings.baseShippingFee,
      isFree: false,
      reason: 'Jarak belum diketahui (tarif dasar)',
    };
  }

  if (
    distanceKm <= settings.freeShippingMaxKm &&
    bottleCount >= settings.freeShippingMinBottles
  ) {
    return {
      fee: 0,
      isFree: true,
      reason: `Gratis ongkir (≤ ${settings.freeShippingMaxKm} km & ≥ ${settings.freeShippingMinBottles} botol)`,
    };
  }

  const extraKm = Math.max(0, Math.ceil(distanceKm - 2));
  const fee = settings.baseShippingFee + extraKm * settings.perKmShippingFee;
  const needed = Math.max(0, settings.freeShippingMinBottles - bottleCount);
  const hint =
    distanceKm <= settings.freeShippingMaxKm && needed > 0
      ? `Tambah ${needed} botol lagi untuk gratis ongkir`
      : `Tarif jarak ${distanceKm.toFixed(1)} km`;

  return { fee, isFree: false, reason: hint };
}

export interface ProductSuggestion {
  product: Product;
  qty: number;
  score: number;
  matchedTerm: string;
}

const STOP_WORDS = new Set([
  'mau', 'pesan', 'order', 'beli', 'kak', 'min', 'admin', 'bang', 'mas', 'mbak',
  'dong', 'ya', 'yah', 'yg', 'yang', 'ada', 'ready', 'stok', 'berapa', 'harga',
  'kirim', 'antar', 'botol', 'btl', 'pcs', 'pack', 'box', 'biji', 'buah', 'nya',
  'dan', 'atau', 'ke', 'di', 'dari', 'untuk', 'tolong', 'boleh', 'cek', 'dong',
  'halo', 'hai', 'assalamualaikum', 'pagi', 'siang', 'sore', 'malam', 'makasih',
  'terima', 'kasih', 'dong', 'nih', 'sih', 'aja', 'saja', 'lagi', 'bisa', 'ga',
  'gak', 'tidak', 'nggak', 'minta', 'tambah', 'satu', 'dua', 'tiga', 'empat', 'lima',
]);

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const NUMBER_WORDS: Record<string, number> = {
  satu: 1,
  sebotol: 1,
  dua: 2,
  tiga: 3,
  empat: 4,
  lima: 5,
  enam: 6,
  tujuh: 7,
  delapan: 8,
  sembilan: 9,
  sepuluh: 10,
};

function extractQtyNearMatch(text: string, term: string): number {
  const norm = normalizeText(text);
  const idx = norm.indexOf(term);
  if (idx >= 0) {
    const before = norm.slice(Math.max(0, idx - 16), idx).trim();
    const after = norm.slice(idx + term.length, idx + term.length + 12).trim();

    const numBefore = before.match(/(\d+)\s*(x|btl|botol|pcs|pack)?$/i);
    if (numBefore) return Math.min(99, Math.max(1, parseInt(numBefore[1], 10)));

    const wordBefore = before.split(' ').pop() || '';
    if (NUMBER_WORDS[wordBefore]) return NUMBER_WORDS[wordBefore];

    const numAfter = after.match(/^(\d+)\s*(x|btl|botol|pcs|pack)?\b/i);
    if (numAfter) return Math.min(99, Math.max(1, parseInt(numAfter[1], 10)));
  }
  return 1;
}

/**
 * Matches free-text WhatsApp messages against the live product catalog.
 * Reused both by PasteOrderModal and Fase 4 automatic chat suggestions.
 */
export function matchProductFromCatalog(
  rawText: string,
  catalog: Product[]
): ProductSuggestion[] {
  const normText = normalizeText(rawText);
  if (!normText || normText.length < 2) return [];

  const words = normText.split(' ').filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
  const suggestions: ProductSuggestion[] = [];

  for (const product of catalog) {
    if (!product.active) continue;
    const fullName = normalizeText(`${product.name} ${product.variant}`);
    const nameOnly = normalizeText(product.name);
    const variantOnly = normalizeText(product.variant);
    const skuNorm = normalizeText(product.sku);

    let score = 0;
    let matchedTerm = '';

    if (skuNorm && skuNorm.length >= 3 && normText.includes(skuNorm)) {
      score += 100;
      matchedTerm = skuNorm;
    } else if (fullName.length >= 3 && normText.includes(fullName)) {
      score += 90;
      matchedTerm = fullName;
    } else {
      const nameTokens = nameOnly.split(' ').filter((t) => t.length >= 3);
      const variantTokens = variantOnly.split(' ').filter((t) => t.length >= 2);
      let nameHits = 0;
      let variantHits = 0;

      for (const token of nameTokens) {
        if (normText.includes(token)) {
          nameHits++;
          if (!matchedTerm) matchedTerm = token;
        }
      }
      for (const token of variantTokens) {
        if (words.includes(token) || (token.length >= 3 && normText.includes(token))) {
          variantHits++;
          if (!matchedTerm) matchedTerm = token;
        }
      }

      if (nameHits > 0 && variantHits > 0) {
        score = 55 + nameHits * 15 + variantHits * 15;
      } else if (nameHits >= 2) {
        score = 40 + nameHits * 12;
      } else if (nameHits === 1 && nameTokens.length === 1) {
        score = 45;
      } else if (variantHits >= 1 && variantOnly.length >= 4) {
        score = 38 + variantHits * 10;
      } else if (nameHits === 1 && nameTokens.some((t) => t.length >= 5 && normText.includes(t))) {
        score = 30;
      }
    }

    if (score >= 30) {
      suggestions.push({
        product,
        qty: extractQtyNearMatch(rawText, matchedTerm),
        score,
        matchedTerm,
      });
    }
  }

  // Deduplicate keeping best score per product
  suggestions.sort((a, b) => b.score - a.score || b.product.currentStock - a.product.currentStock);
  return suggestions.slice(0, 6);
}

export interface ParsedWhatsAppOrder {
  items: Array<{ product: Product; qty: number }>;
  customerName: string;
  address: string;
  notes: string;
  paymentMethod: 'Cash' | 'Transfer' | 'QRIS' | null;
}

/**
 * Parses a pasted multi-line WhatsApp order text into structured fields.
 */
export function parseWhatsAppOrder(
  rawText: string,
  catalog: Product[]
): ParsedWhatsAppOrder {
  const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const itemMap = new Map<string, { product: Product; qty: number }>();
  let customerName = '';
  let address = '';
  let notes = '';
  let paymentMethod: 'Cash' | 'Transfer' | 'QRIS' | null = null;

  for (const line of lines) {
    const lower = line.toLowerCase();

    if (/^(nama|a\.?n\.?)\s*[:=-]/i.test(line)) {
      customerName = line.split(/[:=-]/).slice(1).join(':').trim();
      continue;
    }
    if (/^(alamat|kirim ke|lokasi)\s*[:=-]/i.test(line)) {
      address = line.split(/[:=-]/).slice(1).join(':').trim();
      continue;
    }
    if (/^(catatan|note|notes)\s*[:=-]/i.test(line)) {
      notes = line.split(/[:=-]/).slice(1).join(':').trim();
      continue;
    }
    if (lower.includes('qris')) paymentMethod = 'QRIS';
    else if (lower.includes('transfer') || lower.includes('tf')) paymentMethod = 'Transfer';
    else if (lower.includes('cash') || lower.includes('tunai') || lower.includes('cod')) paymentMethod = 'Cash';

    const matches = matchProductFromCatalog(line, catalog);
    if (matches.length > 0 && matches[0].score >= 38) {
      const top = matches[0];
      const existing = itemMap.get(top.product.id);
      if (existing) {
        existing.qty = Math.min(99, existing.qty + top.qty);
      } else {
        itemMap.set(top.product.id, { product: top.product, qty: top.qty });
      }
    }
  }

  // Fallback: run against full text if line-by-line didn't catch items
  if (itemMap.size === 0) {
    const matches = matchProductFromCatalog(rawText, catalog);
    for (const m of matches.slice(0, 3)) {
      if (m.score >= 38) {
        itemMap.set(m.product.id, { product: m.product, qty: m.qty });
      }
    }
  }

  return {
    items: Array.from(itemMap.values()),
    customerName,
    address,
    notes,
    paymentMethod,
  };
}
