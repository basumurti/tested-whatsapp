import { useState } from 'react';
import { ExternalLink, MapPin, CheckCircle2, Clock } from 'lucide-react';
import type { AuthUser, Order, OrderStatus } from '../types.ts';
import { apiRequest } from '../services/api.ts';
import { formatRupiah, formatTimeShort } from '../utils/parseWhatsAppOrder.ts';

interface CourierDispatchViewProps {
  user: AuthUser;
  orders: Order[];
  couriers?: AuthUser[];
  onRefresh: () => void;
}

const STEPS: Array<{ key: OrderStatus; label: string }> = [
  { key: 'antre', label: 'Antre' },
  { key: 'otw', label: 'Jalan (OTW)' },
  { key: 'di_depan', label: 'Di Depan' },
  { key: 'selesai', label: 'Selesai' },
];

export function CourierDispatchView({
  user,
  orders,
  couriers = [],
  onRefresh,
}: CourierDispatchViewProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'aktif' | 'selesai' | 'semua'>('aktif');
  const [message, setMessage] = useState<string>('');

  const visibleOrders = orders.filter((o) => {
    if (filter === 'aktif') return o.status !== 'selesai';
    if (filter === 'selesai') return o.status === 'selesai';
    return true;
  });

  async function handleStatus(orderId: string, status: OrderStatus) {
    setBusyId(orderId);
    setMessage('');
    try {
      const res = await apiRequest<{ ok: boolean; sentMessage: boolean }>(
        `/api/courier/orders/${orderId}/status`,
        {
          method: 'POST',
          body: JSON.stringify({ status }),
        }
      );
      setMessage(
        res.sentMessage
          ? `Status ${orderId} diperbarui & pesan otomatis dikirim ke pelanggan.`
          : `Status ${orderId} diperbarui.`
      );
      onRefresh();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Gagal memperbarui status.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleAssign(orderId: string, courierId: string) {
    try {
      await apiRequest(`/api/orders/${orderId}/assign`, {
        method: 'POST',
        body: JSON.stringify({ courierId: courierId || null }),
      });
      onRefresh();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Gagal menugaskan kurir.');
    }
  }

  function mapHref(order: Order): string {
    if (order.lat !== null && order.lng !== null) {
      return `https://www.google.com/maps/search/?api=1&query=${order.lat},${order.lng}`;
    }
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
      order.address || order.customerName
    )}`;
  }

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-5 pb-24 md:pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#141A21] tracking-tight">
            {user.role === 'kurir' ? 'Pengantaran Saya' : 'Monitor & Tugas Kurir'}
          </h1>
          <p className="text-sm text-[#5B6472] mt-0.5">
            {user.role === 'kurir'
              ? 'Hanya menampilkan order yang ditugaskan kepada Anda. Setiap status mengirim pesan otomatis ke pelanggan.'
              : 'Tugaskan order ke kurir dan pantau jam tiap status pengiriman.'}
          </p>
        </div>

        <div className="inline-flex p-1 bg-[#E9ECEF] rounded-lg">
          {(['aktif', 'selesai', 'semua'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilter(k)}
              className={`h-8 px-3 text-xs font-medium rounded-md capitalize cursor-pointer ${
                filter === k ? 'bg-white text-[#141A21] shadow-sm' : 'text-[#5B6472]'
              }`}
            >
              {k}
            </button>
          ))}
        </div>
      </div>

      {message && (
        <div className="px-4 py-2.5 text-xs bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] rounded-lg flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {visibleOrders.length === 0 ? (
        <div className="bg-white border border-[#E2E6EC] rounded-xl p-10 text-center">
          <p className="text-sm font-semibold text-[#374151]">
            {filter === 'aktif'
              ? 'Tidak ada order aktif saat ini'
              : 'Belum ada data pengantaran'}
          </p>
          <p className="text-xs text-[#6B7280] mt-1">
            {user.role === 'kurir'
              ? 'Order yang ditugaskan admin kepada Anda akan muncul otomatis di sini.'
              : 'Buat order terlebih dahulu lalu pilih kurir pengantar.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleOrders.map((order) => (
            <article
              key={order.id}
              className="bg-white border border-[#E2E6EC] rounded-xl p-4 sm:p-5 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs font-mono text-[#5B6472]">
                    <span className="font-semibold text-[#141A21]">{order.id}</span>
                    <span>·</span>
                    <span>{order.paymentMethod}</span>
                    {order.distanceKm !== null && (
                      <>
                        <span>·</span>
                        <span>{order.distanceKm.toFixed(1)} km</span>
                      </>
                    )}
                  </div>
                  <h2 className="font-display text-lg font-bold text-[#141A21] mt-0.5">
                    {order.customerName}
                  </h2>
                </div>

                <div className="text-right">
                  <div className="font-mono text-lg font-bold tabular-nums text-[#0F766E]">
                    {formatRupiah(order.total)}
                  </div>
                  {user.role === 'admin' && (
                    <select
                      value={order.courierId || ''}
                      onChange={(e) => handleAssign(order.id, e.target.value)}
                      className="mt-1 h-8 px-2 rounded-md border border-[#D1D5DB] text-xs bg-white"
                    >
                      <option value="">Belum ditugaskan</option>
                      {couriers
                        .filter((c) => c.active)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            Kurir: {c.name}
                          </option>
                        ))}
                    </select>
                  )}
                </div>
              </div>

              {/* Items list */}
              <div className="border-y border-[#F1F3F5] py-2.5 space-y-1 text-sm">
                {order.items.map((item, idx) => (
                  <div key={item.id || idx} className="flex justify-between gap-2">
                    <span className="text-[#141A21]">
                      <span className="font-mono font-semibold">{item.qty}×</span> {item.name}{' '}
                      <span className="text-[#5B6472] text-xs">({item.variant})</span>
                    </span>
                    <span className="font-mono text-xs tabular-nums text-[#5B6472] shrink-0">
                      {formatRupiah(item.subtotal)}
                    </span>
                  </div>
                ))}
              </div>

              {/* Address + Maps button */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2 text-sm text-[#374151] min-w-0">
                  <MapPin className="w-4 h-4 text-[#0F766E] mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <div className="break-words">{order.address || 'Alamat belum diisi'}</div>
                    {order.notes && (
                      <div className="text-xs text-[#6B7280] mt-0.5">Catatan: {order.notes}</div>
                    )}
                  </div>
                </div>
                <a
                  href={mapHref(order)}
                  target="_blank"
                  rel="noreferrer"
                  className="h-11 px-4 rounded-lg border border-[#0F766E] text-[#0F766E] hover:bg-[#0F766E]/5 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Buka Maps</span>
                </a>
              </div>

              {/* 4 Status Buttons + Recorded Timestamps */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                {STEPS.map((step) => {
                  const active = order.status === step.key;
                  const time =
                    step.key === 'antre'
                      ? order.queuedAt
                      : step.key === 'otw'
                      ? order.otwAt
                      : step.key === 'di_depan'
                      ? order.arrivedAt
                      : order.completedAt;

                  return (
                    <button
                      key={step.key}
                      type="button"
                      disabled={busyId === order.id}
                      onClick={() => handleStatus(order.id, step.key)}
                      className={`min-h-[54px] px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer disabled:opacity-60 ${
                        active
                          ? 'bg-[#0F766E] border-[#0F766E] text-white'
                          : time
                          ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                          : 'bg-[#F8FAFC] border-[#E2E6EC] text-[#374151] hover:border-[#0F766E]'
                      }`}
                    >
                      <div className="text-xs font-semibold">{step.label}</div>
                      <div
                        className={`text-[11px] font-mono tabular-nums mt-0.5 flex items-center gap-1 ${
                          active ? 'text-white/85' : 'text-[#5B6472]'
                        }`}
                      >
                        <Clock className="w-3 h-3" />
                        <span>{time ? formatTimeShort(time) : '-'}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
              {order.thankYouSentAt && (
                <div className="text-[11px] text-[#0F766E]">
                  Ucapan terima kasih sudah terkirim satu kali ({formatTimeShort(order.thankYouSentAt)}).
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
