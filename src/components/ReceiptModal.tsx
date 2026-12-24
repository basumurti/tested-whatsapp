import { useEffect, useRef, useState } from 'react';
import { Send, X, Download, CheckCircle2 } from 'lucide-react';
import type { Order, StoreSettings } from '../types.ts';
import { formatDateTimeShort, formatRupiah } from '../utils/parseWhatsAppOrder.ts';
import { apiRequest } from '../services/api.ts';

interface ReceiptModalProps {
  order: Order | null;
  settings: Partial<StoreSettings>;
  onClose: () => void;
  onSent: (updated: Order) => void;
}

export function renderReceiptToDataUrl(
  canvas: HTMLCanvasElement,
  order: Order,
  settings: Partial<StoreSettings>
): string {
  const width = 560;
  const lineH = 26;
  const headerH = 175;
  const itemsH = order.items.length * 46 + 24;
  const totalsH = 170;
  const footerH = 95;
  const height = headerH + itemsH + totalsH + footerH;

  const dpr = 2;
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);

  // Paper background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Top emerald accent bar
  ctx.fillStyle = '#0F766E';
  ctx.fillRect(0, 0, width, 10);

  let y = 46;
  ctx.fillStyle = '#141A21';
  ctx.font = '700 24px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText((settings.storeName || 'ORTUKILL').toUpperCase(), width / 2, y);

  y += 22;
  ctx.fillStyle = '#5B6472';
  ctx.font = '400 13px "DM Sans", system-ui, sans-serif';
  ctx.fillText(settings.storeAddress || 'Toko Pusat', width / 2, y);

  // Dashed divider
  const drawDashed = (posY: number) => {
    ctx.save();
    ctx.strokeStyle = '#D1D5DB';
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(32, posY);
    ctx.lineTo(width - 32, posY);
    ctx.stroke();
    ctx.restore();
  };

  y += 24;
  drawDashed(y);

  // Order metadata
  y += 26;
  ctx.textAlign = 'left';
  ctx.font = '500 13px "JetBrains Mono", monospace';
  ctx.fillStyle = '#374151';
  ctx.fillText(`No. Order : ${order.id}`, 36, y);
  y += 21;
  ctx.fillText(`Waktu     : ${formatDateTimeShort(order.createdAt)}`, 36, y);
  y += 21;
  ctx.fillText(`Pelanggan : ${order.customerName}`, 36, y);
  y += 21;
  ctx.fillText(`Bayar     : ${order.paymentMethod}`, 36, y);

  y += 18;
  drawDashed(y);

  // Items
  y += 28;
  for (const item of order.items) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#141A21';
    ctx.font = '600 14px "DM Sans", system-ui, sans-serif';
    ctx.fillText(`${item.name} — ${item.variant}`, 36, y);

    y += 20;
    ctx.fillStyle = '#5B6472';
    ctx.font = '400 13px "JetBrains Mono", monospace';
    ctx.fillText(`${item.qty} x ${formatRupiah(item.unitPrice)}`, 36, y);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#141A21';
    ctx.font = '600 13px "JetBrains Mono", monospace';
    ctx.fillText(formatRupiah(item.subtotal), width - 36, y);
    y += 26;
  }

  drawDashed(y - 6);
  y += 24;

  // Subtotal & shipping
  const row = (label: string, val: string, bold = false) => {
    ctx.textAlign = 'left';
    ctx.fillStyle = bold ? '#141A21' : '#4B5563';
    ctx.font = `${bold ? '700 17px' : '400 14px'} "DM Sans", system-ui, sans-serif`;
    ctx.fillText(label, 36, y);

    ctx.textAlign = 'right';
    ctx.fillStyle = bold ? '#0F766E' : '#141A21';
    ctx.font = `${bold ? '700 18px' : '500 14px'} "JetBrains Mono", monospace`;
    ctx.fillText(val, width - 36, y);
    y += lineH;
  };

  row('Subtotal', formatRupiah(order.subtotal));
  row(
    order.distanceKm !== null ? `Ongkir (${order.distanceKm} km)` : 'Ongkir',
    order.shippingFee === 0 ? 'GRATIS' : formatRupiah(order.shippingFee)
  );
  y += 4;
  drawDashed(y - 8);
  y += 14;
  row('TOTAL', formatRupiah(order.total), true);

  if (order.address) {
    y += 6;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#6B7280';
    ctx.font = '400 12px "DM Sans", system-ui, sans-serif';
    ctx.fillText(`Alamat: ${order.address.slice(0, 68)}`, 36, y);
  }

  // Footer
  y = height - 48;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#6B7280';
  ctx.font = '400 12px "DM Sans", system-ui, sans-serif';
  ctx.fillText(
    settings.receiptFooter || 'Simpan nota ini sebagai bukti transaksi resmi.',
    width / 2,
    y
  );
  y += 18;
  ctx.fillStyle = '#0F766E';
  ctx.font = '500 12px "DM Sans", system-ui, sans-serif';
  ctx.fillText('Terima kasih telah berbelanja!', width / 2, y);

  return canvas.toDataURL('image/png');
}

export function ReceiptModal({ order, settings, onClose, onSent }: ReceiptModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [dataUrl, setDataUrl] = useState<string>('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [sentDone, setSentDone] = useState(false);

  const defaultCaption = order
    ? `Nota Resmi Order *${order.id}* — Total ${formatRupiah(order.total)}.\n` +
      `Terima kasih sudah belanja di ${settings.storeName || 'ORTUKILL'}!` +
      (settings.googleReviewUrl ? `\nBantu ulas kami di Google: ${settings.googleReviewUrl}` : '')
    : '';
  const [caption, setCaption] = useState(defaultCaption);

  useEffect(() => {
    setCaption(defaultCaption);
    setSentDone(false);
    setError('');
  }, [order?.id]);

  useEffect(() => {
    if (!order || !canvasRef.current) return;
    const png = renderReceiptToDataUrl(canvasRef.current, order, settings);
    setDataUrl(png);
  }, [order, settings]);

  if (!order) return null;

  async function handleSend() {
    if (!order || !dataUrl) return;
    setSending(true);
    setError('');
    try {
      const res = await apiRequest<{ ok: boolean; order: Order }>(
        `/api/orders/${order.id}/send-receipt`,
        {
          method: 'POST',
          body: JSON.stringify({ imageDataUrl: dataUrl, caption }),
        }
      );
      setSentDone(true);
      onSent(res.order);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengirim nota.');
    } finally {
      setSending(false);
    }
  }

  function handleDownload() {
    if (!dataUrl || !order) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${order.id}.png`;
    a.click();
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="bg-white border border-[#E2E6EC] rounded-xl w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#E2E6EC]">
          <div>
            <h3 className="font-display text-base font-bold text-[#141A21]">
              Nota PNG — {order.id}
            </h3>
            <p className="text-xs text-[#5B6472]">
              Kirim langsung ke chat WhatsApp tanpa download
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 flex items-center justify-center rounded-lg text-[#5B6472] hover:bg-[#F3F4F6] cursor-pointer"
            aria-label="Tutup"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto thin-scroll p-5 space-y-4 bg-[#F6F7F9]">
          <div className="flex justify-center">
            <canvas
              ref={canvasRef}
              className="w-full max-w-[340px] h-auto rounded-lg border border-[#E2E6EC] bg-white shadow-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">
              Caption nota (termasuk link ulasan Google)
            </label>
            <textarea
              rows={3}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-[#D1D5DB] bg-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
            />
          </div>

          {error && (
            <div className="px-3 py-2 text-xs text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-lg">
              {error}
            </div>
          )}

          {sentDone && (
            <div className="px-3 py-2 text-xs text-[#065F46] bg-[#ECFDF5] border border-[#A7F3D0] rounded-lg flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Nota PNG berhasil dikirim ke chat pelanggan.</span>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-[#E2E6EC] bg-white flex items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={handleDownload}
            className="h-10 px-3.5 text-xs font-medium text-[#374151] border border-[#D1D5DB] hover:bg-[#F9FAFB] rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Simpan PNG</span>
          </button>

          <button
            type="button"
            onClick={handleSend}
            disabled={sending || !order.customerPhone}
            className="h-10 px-4 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-50 rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>
              {sending
                ? 'Mengirim...'
                : order.receiptSentAt || sentDone
                ? 'Kirim Ulang ke WA'
                : 'Kirim Nota ke WA'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
