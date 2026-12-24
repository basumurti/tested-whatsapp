import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  ClipboardPaste,
  FileText,
  Minus,
  Plus,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react';
import type {
  AuthUser,
  Order,
  PaymentMethod,
  Product,
  StoreSettings,
} from '../types.ts';
import { apiRequest } from '../services/api.ts';
import {
  calculateShippingFee,
  formatDateTimeShort,
  formatRupiah,
  normalizeWaPhone,
} from '../utils/parseWhatsAppOrder.ts';
import type { DraftOrderSeed } from './ChatInboxView.tsx';
import { PasteOrderModal } from './PasteOrderModal.tsx';
import { ReceiptModal } from './ReceiptModal.tsx';

interface OrderDeliveryViewProps {
  products: Product[];
  orders: Order[];
  couriers: AuthUser[];
  settings: StoreSettings;
  seed: DraftOrderSeed | null;
  onClearSeed: () => void;
  onRefreshAll: () => void;
}

const STATUS_LABELS: Record<Order['status'], string> = {
  antre: 'Antre',
  otw: 'Jalan (OTW)',
  di_depan: 'Di Depan',
  selesai: 'Selesai',
};

function makeIdempotencyKey(): string {
  return `ord_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function OrderDeliveryView({
  products,
  orders,
  couriers,
  settings,
  seed,
  onClearSeed,
  onRefreshAll,
}: OrderDeliveryViewProps) {
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [address, setAddress] = useState('');
  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);
  const [distanceKm, setDistanceKm] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('QRIS');
  const [courierId, setCourierId] = useState<string>('');
  const [notes, setNotes] = useState('');
  const [manualShipping, setManualShipping] = useState<string>('');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [idempotencyKey, setIdempotencyKey] = useState(makeIdempotencyKey);
  const [productQuery, setProductQuery] = useState('');

  const [pasteOpen, setPasteOpen] = useState(false);
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!seed) return;
    setCustomerPhone(seed.customerPhone);
    setCustomerName(seed.customerName);
    setAddress(seed.address);
    setLat(seed.lat);
    setLng(seed.lng);
    setDistanceKm(seed.distanceKm !== null ? String(seed.distanceKm) : '');
    const map: Record<string, number> = {};
    for (const i of seed.items) map[i.productId] = (map[i.productId] || 0) + i.qty;
    setCart(map);
    setIdempotencyKey(makeIdempotencyKey());
    setFeedback(null);
    onClearSeed();
  }, [seed]);

  const cartItems = useMemo(() => {
    const pMap = new Map(products.map((p) => [p.id, p]));
    return Object.entries(cart)
      .filter(([, q]) => q > 0)
      .map(([productId, qty]) => {
        const product = pMap.get(productId);
        return product ? { product, qty } : null;
      })
      .filter(Boolean) as Array<{ product: Product; qty: number }>;
  }, [cart, products]);

  const subtotal = cartItems.reduce((sum, i) => sum + i.product.unitPrice * i.qty, 0);
  const bottleCount = cartItems.reduce((sum, i) => sum + (i.product.isBottle ? i.qty : 0), 0);
  const parsedDist = distanceKm.trim() === '' ? null : Number(distanceKm);
  const autoShip = calculateShippingFee(
    parsedDist !== null && Number.isFinite(parsedDist) ? parsedDist : null,
    bottleCount,
    settings
  );
  const finalShipping =
    manualShipping.trim() !== '' && Number.isFinite(Number(manualShipping))
      ? Math.max(0, Math.round(Number(manualShipping)))
      : autoShip.fee;
  const grandTotal = subtotal + finalShipping;

  const pickerProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    const list = products.filter((p) => p.active);
    if (!q) return list;
    return list.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.variant.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }, [products, productQuery]);

  function adjustQty(productId: string, delta: number) {
    setCart((prev) => {
      const next = (prev[productId] || 0) + delta;
      if (next <= 0) {
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      }
      return { ...prev, [productId]: next };
    });
  }

  async function handleSubmitOrder(e: FormEvent) {
    e.preventDefault();
    if (cartItems.length === 0) {
      setFeedback({ type: 'err', text: 'Pilih minimal satu produk.' });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ ok: boolean; order: Order; duplicate: boolean }>(
        '/api/orders',
        {
          method: 'POST',
          body: JSON.stringify({
            idempotencyKey,
            customerPhone: normalizeWaPhone(customerPhone),
            customerName: customerName.trim(),
            address: address.trim(),
            lat,
            lng,
            distanceKm: parsedDist !== null && Number.isFinite(parsedDist) ? parsedDist : null,
            shippingFee: finalShipping,
            paymentMethod,
            courierId: courierId || null,
            notes: notes.trim(),
            items: cartItems.map((i) => ({ productId: i.product.id, qty: i.qty })),
          }),
        }
      );

      setFeedback({
        type: 'ok',
        text: res.duplicate
          ? `Order ${res.order.id} sudah tercatat sebelumnya (duplikasi dicegah).`
          : `Order ${res.order.id} tersimpan ke LOG_PENJUALAN. Silakan kirim nota PNG sebelum kurir jalan.`,
      });
      setReceiptOrder(res.order);
      setCart({});
      setManualShipping('');
      setNotes('');
      setIdempotencyKey(makeIdempotencyKey());
      onRefreshAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan order.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSendTotal(order: Order) {
    try {
      await apiRequest(`/api/orders/${order.id}/send-total`, { method: 'POST' });
      setFeedback({ type: 'ok', text: `Rincian total ${order.id} dikirim ke WhatsApp.` });
      onRefreshAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengirim total.',
      });
    }
  }

  async function handleAssignCourier(orderId: string, nextCourierId: string) {
    try {
      await apiRequest(`/api/orders/${orderId}/assign`, {
        method: 'POST',
        body: JSON.stringify({ courierId: nextCourierId || null }),
      });
      onRefreshAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menugaskan kurir.',
      });
    }
  }

  async function handleRetrySync(orderId: string) {
    try {
      const res = await apiRequest<{ ok: boolean; status: string; error?: string }>(
        `/api/orders/${orderId}/retry-sync`,
        { method: 'POST' }
      );
      setFeedback({
        type: res.ok ? 'ok' : 'err',
        text: res.ok
          ? `Order ${orderId} berhasil disinkronkan ke Google Sheets.`
          : res.error || 'Belum terhubung ke Google Sheets.',
      });
      onRefreshAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal sinkronisasi.',
      });
    }
  }

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-6 pb-24 md:pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#141A21] tracking-tight">
            Order &amp; Pengiriman
          </h1>
          <p className="text-sm text-[#5B6472] mt-0.5">
            Harga memakai Harga Biasa. Penjualan dicatat ke LOG_PENJUALAN dan ongkir ke LAIN-LAIN.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setPasteOpen(true)}
          className="h-10 px-4 text-xs font-semibold text-[#0F766E] bg-white border border-[#0F766E]/30 hover:bg-[#0F766E]/5 rounded-lg flex items-center gap-2 whitespace-nowrap cursor-pointer"
        >
          <ClipboardPaste className="w-4 h-4" />
          <span>Tempel Order WA</span>
        </button>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 text-sm rounded-lg border flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Product picker */}
        <div className="lg:col-span-7 bg-white border border-[#E2E6EC] rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E2E6EC] flex items-center justify-between gap-3">
            <h2 className="font-display text-sm font-bold text-[#141A21]">Pilih Produk</h2>
            <input
              type="search"
              value={productQuery}
              onChange={(e) => setProductQuery(e.target.value)}
              placeholder="Cari produk atau varian..."
              className="w-56 h-9 px-3 rounded-lg bg-[#F6F7F9] border border-[#E2E6EC] text-xs focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25"
            />
          </div>
          <div className="divide-y divide-[#F1F3F5] max-h-[430px] overflow-y-auto thin-scroll">
            {pickerProducts.map((p) => {
              const qty = cart[p.id] || 0;
              const out = p.currentStock <= 0;
              return (
                <div
                  key={p.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#F8FAFC]"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#141A21]">
                      {p.name} <span className="font-normal text-[#5B6472]">· {p.variant}</span>
                    </div>
                    <div className="text-xs text-[#5B6472] mt-0.5 font-mono tabular-nums">
                      {formatRupiah(p.unitPrice)} · {p.category} ·{' '}
                      <span className={out ? 'text-[#B91C1C] font-medium' : 'text-[#0F766E]'}>
                        {out ? 'Habis' : `Stok ${p.currentStock}`}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {qty > 0 ? (
                      <>
                        <button
                          type="button"
                          onClick={() => adjustQty(p.id, -1)}
                          className="w-9 h-9 rounded-lg border border-[#D1D5DB] flex items-center justify-center hover:bg-[#F3F4F6] cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-8 text-center text-sm font-mono font-semibold tabular-nums">
                          {qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => adjustQty(p.id, 1)}
                          className="w-9 h-9 rounded-lg bg-[#0F766E] text-white flex items-center justify-center hover:bg-[#115E59] cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={out}
                        onClick={() => adjustQty(p.id, 1)}
                        className="h-9 px-3.5 rounded-lg border border-[#D1D5DB] text-xs font-semibold text-[#141A21] hover:border-[#0F766E] hover:text-[#0F766E] disabled:opacity-35 cursor-pointer"
                      >
                        + Tambah
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Checkout form */}
        <form
          onSubmit={handleSubmitOrder}
          className="lg:col-span-5 bg-white border border-[#E2E6EC] rounded-xl p-5 space-y-4"
        >
          <h2 className="font-display text-sm font-bold text-[#141A21]">Form Order Baru</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">Nama Pelanggan</label>
              <input
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#D1D5DB] text-sm"
                placeholder="Nama penerima"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">Nomor WA</label>
              <input
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#D1D5DB] text-sm font-mono"
                placeholder="0812..."
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">Alamat Antar</label>
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-[#D1D5DB] text-sm"
              placeholder="Jalan, nomor rumah, patokan"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">Jarak (km)</label>
              <input
                type="number"
                step="0.1"
                min="0"
                value={distanceKm}
                onChange={(e) => setDistanceKm(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#D1D5DB] text-sm font-mono"
                placeholder="Otomatis dari pin"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">
                Ongkir (manual opsional)
              </label>
              <input
                type="number"
                min="0"
                value={manualShipping}
                onChange={(e) => setManualShipping(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#D1D5DB] text-sm font-mono"
                placeholder={`Auto: ${autoShip.fee}`}
              />
            </div>
          </div>

          <div className="text-xs text-[#0F766E] bg-[#ECFDF5] px-3 py-2 rounded-lg">
            {autoShip.reason} · {bottleCount} botol dalam keranjang
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">Metode Bayar</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full h-10 px-3 rounded-lg border border-[#D1D5DB] text-sm bg-white"
              >
                <option value="QRIS">QRIS</option>
                <option value="Transfer">Transfer</option>
                <option value="Cash">Cash</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">Tugaskan Kurir</label>
              <select
                value={courierId}
                onChange={(e) => setCourierId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#D1D5DB] text-sm bg-white"
              >
                <option value="">Belum ditugaskan</option>
                {couriers.filter((c) => c.active).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">Catatan</label>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-[#D1D5DB] text-sm"
              placeholder="Es dipisah, tanpa sedotan, dll."
            />
          </div>

          {/* Summary */}
          <div className="border-t border-[#E2E6EC] pt-3 space-y-1.5 text-sm">
            {cartItems.length > 0 && (
              <div className="space-y-1 pb-2 border-b border-[#F1F3F5]">
                {cartItems.map(({ product, qty }) => (
                  <div key={product.id} className="flex items-center justify-between text-xs">
                    <span className="text-[#374151] truncate pr-2">
                      {qty}× {product.name} ({product.variant})
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono tabular-nums">
                        {formatRupiah(product.unitPrice * qty)}
                      </span>
                      <button
                        type="button"
                        onClick={() => adjustQty(product.id, -qty)}
                        className="text-[#9CA3AF] hover:text-[#B91C1C] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="flex justify-between text-xs text-[#5B6472]">
              <span>Subtotal barang</span>
              <span className="font-mono tabular-nums">{formatRupiah(subtotal)}</span>
            </div>
            <div className="flex justify-between text-xs text-[#5B6472]">
              <span>Ongkir (LAIN-LAIN)</span>
              <span className="font-mono tabular-nums">
                {finalShipping === 0 ? 'GRATIS' : formatRupiah(finalShipping)}
              </span>
            </div>
            <div className="flex justify-between text-base font-bold text-[#141A21] pt-1">
              <span>Total</span>
              <span className="font-mono tabular-nums text-[#0F766E]">
                {formatRupiah(grandTotal)}
              </span>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || cartItems.length === 0}
            className="w-full h-11 bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-50 text-white text-sm font-semibold rounded-lg cursor-pointer"
          >
            {submitting ? 'Menyimpan...' : 'Simpan Order & Terbitkan Nota'}
          </button>
        </form>
      </div>

      {/* Order History Table */}
      <div className="bg-white border border-[#E2E6EC] rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E2E6EC]">
          <h2 className="font-display text-sm font-bold text-[#141A21]">
            Daftar Order ({orders.length})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[780px]">
            <thead>
              <tr className="border-b border-[#E2E6EC] text-xs font-medium text-[#5B6472] bg-[#F8FAFC]">
                <th className="py-2.5 px-4">Order ID</th>
                <th className="py-2.5 px-3">Pelanggan</th>
                <th className="py-2.5 px-3">Total</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Kurir</th>
                <th className="py-2.5 px-3">Sheets</th>
                <th className="py-2.5 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F3F5] text-xs">
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-[#6B7280]">
                    Belum ada order tercatat.
                  </td>
                </tr>
              ) : (
                orders.map((order) => (
                  <tr key={order.id} className="hover:bg-[#F8FAFC]">
                    <td className="py-3 px-4">
                      <div className="font-mono font-semibold text-[#141A21]">{order.id}</div>
                      <div className="text-[11px] font-mono text-[#6B7280]">
                        {formatDateTimeShort(order.createdAt)}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-medium text-[#141A21]">{order.customerName}</div>
                      <div className="text-[11px] text-[#5B6472] truncate max-w-[200px]">
                        {order.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums">
                      <div className="font-semibold text-[#141A21]">{formatRupiah(order.total)}</div>
                      <div className="text-[11px] text-[#6B7280]">{order.paymentMethod}</div>
                    </td>
                    <td className="py-3 px-3 font-medium text-[#0F766E]">
                      {STATUS_LABELS[order.status]}
                      {order.receiptSentAt && (
                        <div className="text-[11px] font-normal text-[#5B6472]">Nota terkirim</div>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <select
                        value={order.courierId || ''}
                        onChange={(e) => handleAssignCourier(order.id, e.target.value)}
                        className="h-8 px-2 rounded-md border border-[#D1D5DB] text-xs bg-white"
                      >
                        <option value="">Belum dipilih</option>
                        {couriers.filter((c) => c.active).map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[#5B6472]">
                          {order.sheetsSyncStatus === 'synced'
                            ? 'Tersinkron'
                            : order.sheetsSyncStatus === 'error'
                            ? 'Gagal'
                            : 'Lokal'}
                        </span>
                        {order.sheetsSyncStatus !== 'synced' && (
                          <button
                            type="button"
                            onClick={() => handleRetrySync(order.id)}
                            title="Coba kirim ulang ke Google Sheets"
                            className="text-[#0F766E] hover:bg-[#0F766E]/10 p-1 rounded cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={!order.customerPhone}
                          onClick={() => handleSendTotal(order)}
                          className="h-8 px-2.5 border border-[#D1D5DB] hover:bg-[#F3F4F6] disabled:opacity-40 rounded-md inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          <Send className="w-3 h-3" />
                          <span>Total</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setReceiptOrder(order)}
                          className="h-8 px-2.5 bg-[#0F766E] text-white hover:bg-[#115E59] rounded-md inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          <FileText className="w-3 h-3" />
                          <span>Nota</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <PasteOrderModal
        open={pasteOpen}
        catalog={products}
        onClose={() => setPasteOpen(false)}
        onApply={(parsed) => {
          const nextCart: Record<string, number> = { ...cart };
          for (const item of parsed.items) {
            nextCart[item.product.id] = (nextCart[item.product.id] || 0) + item.qty;
          }
          setCart(nextCart);
          if (parsed.customerName) setCustomerName(parsed.customerName);
          if (parsed.address) setAddress(parsed.address);
          if (parsed.notes) setNotes(parsed.notes);
          if (parsed.paymentMethod) setPaymentMethod(parsed.paymentMethod);
        }}
      />

      <ReceiptModal
        order={receiptOrder}
        settings={settings}
        onClose={() => setReceiptOrder(null)}
        onSent={() => onRefreshAll()}
      />
    </div>
  );
}
