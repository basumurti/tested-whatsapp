import { useMemo, useState, type FormEvent } from 'react';
import { MessageSquare, Plus, ShoppingBag, X } from 'lucide-react';
import type { Customer } from '../types.ts';
import { customerBookService } from '../services/customerBookService.ts';
import {
  formatDateTimeShort,
  formatPhoneDisplay,
  formatRupiah,
} from '../utils/parseWhatsAppOrder.ts';

interface CustomersViewProps {
  customers: Customer[];
  onRefresh: () => void;
  onOpenChat: (phone: string) => void;
  onCreateOrder: (customer: Customer) => void;
}

export function CustomersView({
  customers,
  onRefresh,
  onOpenChat,
  onCreateOrder,
}: CustomersViewProps) {
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.includes(q) ||
        c.address.toLowerCase().includes(q)
    );
  }, [customers, search]);

  function openNew() {
    setPhone('');
    setName('');
    setAddress('');
    setNotes('');
    setModalOpen(true);
  }

  function openEdit(c: Customer) {
    setPhone(c.phone);
    setName(c.name);
    setAddress(c.address);
    setNotes(c.notes);
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    await customerBookService.save({ phone, name, address, notes });
    setModalOpen(false);
    onRefresh();
  }

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-5 pb-24 md:pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#141A21] tracking-tight">
            Buku Pelanggan
          </h1>
          <p className="text-sm text-[#5B6472] mt-0.5">
            Tersimpan di server SQLite dan terhubung langsung ke nomor WhatsApp pelanggan.
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="h-10 px-4 bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Tambah Pelanggan</span>
        </button>
      </div>

      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Cari nama, nomor WA, atau alamat..."
        className="w-full sm:w-80 h-10 px-3.5 rounded-lg bg-white border border-[#E2E6EC] text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25"
      />

      <div className="bg-white border border-[#E2E6EC] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[700px]">
            <thead>
              <tr className="border-b border-[#E2E6EC] bg-[#F8FAFC] text-xs font-medium text-[#5B6472]">
                <th className="py-2.5 px-4">Pelanggan</th>
                <th className="py-2.5 px-3">Nomor WA</th>
                <th className="py-2.5 px-3">Alamat</th>
                <th className="py-2.5 px-3 text-right">Order</th>
                <th className="py-2.5 px-3 text-right">Total Belanja</th>
                <th className="py-2.5 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F3F5] text-xs">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[#6B7280]">
                    Belum ada data pelanggan tersimpan. Pelanggan otomatis tercatat dari chat atau order.
                  </td>
                </tr>
              ) : (
                filtered.map((c) => (
                  <tr key={c.phone} className="hover:bg-[#F8FAFC]">
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => openEdit(c)}
                        className="font-semibold text-[#141A21] hover:text-[#0F766E] cursor-pointer text-left"
                      >
                        {c.name}
                      </button>
                      {c.notes && (
                        <div className="text-[11px] text-[#6B7280] truncate max-w-[180px]">
                          {c.notes}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono text-[#374151]">
                      {formatPhoneDisplay(c.phone)}
                    </td>
                    <td className="py-3 px-3 text-[#5B6472] max-w-[240px] truncate">
                      {c.address || '-'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {c.orderCount}
                      {c.lastOrderAt && (
                        <div className="text-[10px] text-[#6B7280]">
                          {formatDateTimeShort(c.lastOrderAt)}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold">
                      {formatRupiah(c.totalSpent)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenChat(c.phone)}
                          className="h-8 px-2.5 border border-[#D1D5DB] hover:bg-[#F3F4F6] rounded-md inline-flex items-center gap-1 cursor-pointer"
                        >
                          <MessageSquare className="w-3 h-3" />
                          <span>Chat</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onCreateOrder(c)}
                          className="h-8 px-2.5 bg-[#0F766E] text-white hover:bg-[#115E59] rounded-md inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ShoppingBag className="w-3 h-3" />
                          <span>Order</span>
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

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E6EC] rounded-xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 border-b border-[#E2E6EC] flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-[#141A21]">Data Pelanggan</h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="w-8 h-8 flex items-center justify-center rounded-md hover:bg-[#F3F4F6] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">Nomor WA</label>
                <input
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#D1D5DB] text-sm font-mono"
                  placeholder="0812..."
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">Nama</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#D1D5DB] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">Alamat</label>
                <textarea
                  rows={2}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D1D5DB] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">Catatan</label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#D1D5DB] text-sm"
                />
              </div>
              <button
                type="submit"
                className="w-full h-10 bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                Simpan Pelanggan
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
