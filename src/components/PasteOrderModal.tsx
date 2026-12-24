import { useState } from 'react';
import { X, ClipboardPaste } from 'lucide-react';
import type { Product } from '../types.ts';
import {
  formatRupiah,
  parseWhatsAppOrder,
  type ParsedWhatsAppOrder,
} from '../utils/parseWhatsAppOrder.ts';

interface PasteOrderModalProps {
  open: boolean;
  catalog: Product[];
  onClose: () => void;
  onApply: (parsed: ParsedWhatsAppOrder) => void;
}

export function PasteOrderModal({ open, catalog, onClose, onApply }: PasteOrderModalProps) {
  const [text, setText] = useState('');

  if (!open) return null;

  const preview = parseWhatsAppOrder(text, catalog);

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="bg-white border border-[#E2E6EC] rounded-xl w-full max-w-lg overflow-hidden shadow-xl">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#E2E6EC]">
          <div className="flex items-center gap-2">
            <ClipboardPaste className="w-4 h-4 text-[#0F766E]" />
            <h3 className="font-display text-base font-bold text-[#141A21]">
              Tempel Pesan Order WA
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 flex items-center justify-center rounded-lg text-[#5B6472] hover:bg-[#F3F4F6] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">
              Tempel teks chat pelanggan
            </label>
            <textarea
              rows={5}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={`Contoh:\n2x Kopi Susu Gula Aren\n1x Matcha Latte\nNama: Rina\nAlamat: Jl. Melati No. 5\nBayar: QRIS`}
              className="w-full px-3 py-2.5 text-sm rounded-lg border border-[#D1D5DB] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
            />
          </div>

          <div className="border-t border-[#E2E6EC] pt-3 space-y-2">
            <p className="text-xs font-medium text-[#5B6472]">
              Hasil deteksi otomatis (mohon konfirmasi)
            </p>
            {preview.items.length === 0 ? (
              <p className="text-xs text-[#9CA3AF]">
                Belum ada produk yang cocok dengan katalog.
              </p>
            ) : (
              <div className="divide-y divide-[#F1F3F5] border border-[#E2E6EC] rounded-lg">
                {preview.items.map(({ product, qty }) => (
                  <div
                    key={product.id}
                    className="px-3 py-2 flex items-center justify-between text-xs"
                  >
                    <div>
                      <span className="font-semibold text-[#141A21]">{product.name}</span>{' '}
                      <span className="text-[#5B6472]">{product.variant}</span>
                    </div>
                    <span className="font-mono tabular-nums text-[#0F766E] font-medium">
                      {qty}× · {formatRupiah(product.unitPrice * qty)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {(preview.customerName || preview.address || preview.paymentMethod) && (
              <div className="text-xs text-[#4B5563] space-y-0.5 pt-1">
                {preview.customerName && <div>Nama: {preview.customerName}</div>}
                {preview.address && <div>Alamat: {preview.address}</div>}
                {preview.paymentMethod && <div>Bayar: {preview.paymentMethod}</div>}
              </div>
            )}
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-[#E2E6EC] flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-4 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6] rounded-lg cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={preview.items.length === 0}
            onClick={() => {
              onApply(preview);
              setText('');
              onClose();
            }}
            className="h-10 px-4 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-50 rounded-lg cursor-pointer"
          >
            Terapkan ke Form Order
          </button>
        </div>
      </div>
    </div>
  );
}
