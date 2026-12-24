import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Plus, Pencil, X } from 'lucide-react';
import type { Product, SalesLogRow } from '../types.ts';
import { apiRequest } from '../services/api.ts';
import { formatDateTimeShort, formatRupiah } from '../utils/parseWhatsAppOrder.ts';

interface StockCatalogViewProps {
  products: Product[];
  onRefreshProducts: () => void;
}

export function StockCatalogView({ products, onRefreshProducts }: StockCatalogViewProps) {
  const [tab, setTab] = useState<'catalog' | 'log'>('catalog');
  const [search, setSearch] = useState('');
  const [logs, setLogs] = useState<SalesLogRow[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [error, setError] = useState('');

  // Form fields
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [variant, setVariant] = useState('');
  const [category, setCategory] = useState('Kopi');
  const [unitPrice, setUnitPrice] = useState('18000');
  const [initialStock, setInitialStock] = useState('20');
  const [isBottle, setIsBottle] = useState(true);

  useEffect(() => {
    if (tab === 'log') {
      apiRequest<{ ok: boolean; logs: SalesLogRow[] }>('/api/sales-log')
        .then((res) => setLogs(res.logs))
        .catch(() => {});
    }
  }, [tab, products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.variant.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }, [products, search]);

  function openCreate() {
    setEditing(null);
    setSku('');
    setName('');
    setVariant('');
    setCategory('Kopi');
    setUnitPrice('18000');
    setInitialStock('20');
    setIsBottle(true);
    setError('');
    setModalOpen(true);
  }

  function openEdit(p: Product) {
    setEditing(p);
    setSku(p.sku);
    setName(p.name);
    setVariant(p.variant);
    setCategory(p.category);
    setUnitPrice(String(p.unitPrice));
    setInitialStock(String(p.initialStock));
    setIsBottle(p.isBottle);
    setError('');
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      if (editing) {
        await apiRequest(`/api/products/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name,
            variant,
            category,
            unitPrice: Number(unitPrice),
            initialStock: Number(initialStock),
            isBottle,
          }),
        });
      } else {
        await apiRequest('/api/products', {
          method: 'POST',
          body: JSON.stringify({
            sku,
            name,
            variant,
            category,
            unitPrice: Number(unitPrice),
            initialStock: Number(initialStock),
            isBottle,
          }),
        });
      }
      setModalOpen(false);
      onRefreshProducts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan produk.');
    }
  }

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-5 pb-24 md:pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#141A21] tracking-tight">
            Stok &amp; Log Penjualan
          </h1>
          <p className="text-sm text-[#5B6472] mt-0.5">
            Stok dihitung otomatis dari Stok Awal dikurangi qty pada LOG_PENJUALAN.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="h-10 px-4 bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Tambah Produk</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 bg-[#E9ECEF] rounded-lg">
          <button
            type="button"
            onClick={() => setTab('catalog')}
            className={`h-8 px-3.5 text-xs font-medium rounded-md cursor-pointer ${
              tab === 'catalog' ? 'bg-white text-[#141A21] shadow-sm' : 'text-[#5B6472]'
            }`}
          >
            Katalog &amp; Stok ({products.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('log')}
            className={`h-8 px-3.5 text-xs font-medium rounded-md cursor-pointer ${
              tab === 'log' ? 'bg-white text-[#141A21] shadow-sm' : 'text-[#5B6472]'
            }`}
          >
            LOG_PENJUALAN &amp; LAIN-LAIN
          </button>
        </div>

        {tab === 'catalog' && (
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari SKU, nama, kategori..."
            className="w-full sm:w-64 h-9 px-3 rounded-lg bg-white border border-[#E2E6EC] text-xs focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25"
          />
        )}
      </div>

      {tab === 'catalog' ? (
        <div className="bg-white border border-[#E2E6EC] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[680px]">
              <thead>
                <tr className="border-b border-[#E2E6EC] bg-[#F8FAFC] text-xs font-medium text-[#5B6472]">
                  <th className="py-2.5 px-4">SKU</th>
                  <th className="py-2.5 px-3">Produk &amp; Varian</th>
                  <th className="py-2.5 px-3">Kategori</th>
                  <th className="py-2.5 px-3 text-right">Harga Biasa</th>
                  <th className="py-2.5 px-3 text-right">Awal</th>
                  <th className="py-2.5 px-3 text-right">Terjual</th>
                  <th className="py-2.5 px-3 text-right">Sisa Stok</th>
                  <th className="py-2.5 px-4 text-right">Edit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F3F5] text-xs">
                {filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-[#F8FAFC]">
                    <td className="py-3 px-4 font-mono text-[#5B6472]">{p.sku}</td>
                    <td className="py-3 px-3">
                      <span className="font-semibold text-[#141A21]">{p.name}</span>
                      <span className="text-[#5B6472]"> · {p.variant}</span>
                    </td>
                    <td className="py-3 px-3 text-[#5B6472]">{p.category}</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#141A21]">
                      {formatRupiah(p.unitPrice)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#5B6472]">
                      {p.initialStock}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#5B6472]">
                      {p.soldQty}
                    </td>
                    <td
                      className={`py-3 px-3 text-right font-mono font-semibold tabular-nums ${
                        p.currentStock <= 0 ? 'text-[#B91C1C]' : 'text-[#0F766E]'
                      }`}
                    >
                      {p.currentStock <= 0 ? 'Habis (0)' : p.currentStock}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => openEdit(p)}
                        className="w-8 h-8 inline-flex items-center justify-center rounded-md text-[#5B6472] hover:bg-[#F3F4F6] hover:text-[#141A21] cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-[#E2E6EC] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="border-b border-[#E2E6EC] bg-[#F8FAFC] text-xs font-medium text-[#5B6472]">
                  <th className="py-2.5 px-4">Sheet</th>
                  <th className="py-2.5 px-3">Order ID</th>
                  <th className="py-2.5 px-3">Waktu</th>
                  <th className="py-2.5 px-3">Pelanggan</th>
                  <th className="py-2.5 px-3">Item / Keterangan</th>
                  <th className="py-2.5 px-3 text-right">Qty</th>
                  <th className="py-2.5 px-4 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F3F5] text-xs">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-[#6B7280]">
                      Belum ada baris tercatat di LOG_PENJUALAN atau LAIN-LAIN.
                    </td>
                  </tr>
                ) : (
                  logs.map((row) => (
                    <tr key={row.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-2.5 px-4 font-mono font-medium text-[#0F766E]">
                        {row.sheet}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[#141A21]">{row.orderId}</td>
                      <td className="py-2.5 px-3 font-mono text-[#5B6472]">
                        {formatDateTimeShort(row.createdAt)}
                      </td>
                      <td className="py-2.5 px-3">{row.customerName}</td>
                      <td className="py-2.5 px-3">
                        {row.itemName} <span className="text-[#5B6472]">· {row.variant}</span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{row.qty}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium">
                        {formatRupiah(row.total)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E6EC] rounded-xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 border-b border-[#E2E6EC] flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-[#141A21]">
                {editing ? 'Edit Produk' : 'Tambah Produk Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="w-8 h-8 flex items-center justify-center rounded-md hover:bg-[#F3F4F6] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-3">
              {error && (
                <div className="px-3 py-2 text-xs text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-lg">
                  {error}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1">SKU</label>
                  <input
                    required
                    disabled={Boolean(editing)}
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-[#D1D5DB] text-xs font-mono disabled:bg-[#F3F4F6]"
                    placeholder="ORK-KP-05"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1">Kategori</label>
                  <input
                    required
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-[#D1D5DB] text-xs"
                    placeholder="Kopi / Non-Kopi / Teh"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">Nama Produk</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#D1D5DB] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">Varian / Ukuran</label>
                <input
                  required
                  value={variant}
                  onChange={(e) => setVariant(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#D1D5DB] text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1">
                    Harga Biasa (Rp)
                  </label>
                  <input
                    required
                    type="number"
                    min="0"
                    value={unitPrice}
                    onChange={(e) => setUnitPrice(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-[#D1D5DB] text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1">Stok Awal</label>
                  <input
                    required
                    type="number"
                    min="0"
                    value={initialStock}
                    onChange={(e) => setInitialStock(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-[#D1D5DB] text-sm font-mono"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-[#374151] pt-1">
                <input
                  type="checkbox"
                  checked={isBottle}
                  onChange={(e) => setIsBottle(e.target.checked)}
                  className="w-4 h-4 accent-[#0F766E]"
                />
                <span>Termasuk hitungan botol (untuk syarat gratis ongkir)</span>
              </label>
              <button
                type="submit"
                className="w-full h-10 bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                Simpan Produk
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
