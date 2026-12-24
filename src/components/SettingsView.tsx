import { useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Copy,
  FileSpreadsheet,
  QrCode,
  RefreshCw,
  Save,
  UserPlus,
} from 'lucide-react';
import type { AuthUser, StoreSettings, UserRole, WhatsAppState } from '../types.ts';
import { apiRequest } from '../services/api.ts';

interface SettingsViewProps {
  settings: StoreSettings;
  users: AuthUser[];
  waState: WhatsAppState | null;
  gasConfigured: boolean;
  onRefreshSettings: () => void;
  onRefreshUsers: () => void;
  onRefreshWa: () => void;
}

export function SettingsView({
  settings,
  users,
  waState,
  gasConfigured,
  onRefreshSettings,
  onRefreshUsers,
  onRefreshWa,
}: SettingsViewProps) {
  const [form, setForm] = useState<StoreSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [gasResult, setGasResult] = useState('');
  const [waBusy, setWaBusy] = useState(false);
  const [waActionError, setWaActionError] = useState('');

  // Add user state
  const [uName, setUName] = useState('');
  const [uUsername, setUUsername] = useState('');
  const [uRole, setURole] = useState<UserRole>('kurir');
  const [uPhone, setUPhone] = useState('');
  const [uPin, setUPin] = useState('');

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  // Poll state while waiting for QR or post-scan handshake so UI never stalls if SSE drops
  useEffect(() => {
    if (!waState?.connecting || waState?.qrDataUrl || waState?.connected) return;
    const timer = window.setInterval(() => {
      onRefreshWa();
    }, 1500);
    return () => window.clearInterval(timer);
  }, [waState?.connecting, waState?.qrDataUrl, waState?.connected, onRefreshWa]);

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setNotice('');
    try {
      await apiRequest('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      setNotice('Pengaturan berhasil disimpan.');
      onRefreshSettings();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.');
    } finally {
      setSaving(false);
    }
  }

  async function handleWaConnect() {
    setWaBusy(true);
    setWaActionError('');
    try {
      await apiRequest('/api/whatsapp/connect', { method: 'POST' });
      onRefreshWa();
    } catch (err) {
      setWaActionError(err instanceof Error ? err.message : 'Gagal memulai koneksi WhatsApp.');
    } finally {
      setWaBusy(false);
    }
  }

  async function handleWaResetAndLogin() {
    setWaBusy(true);
    setWaActionError('');
    try {
      await apiRequest('/api/whatsapp/reset-session', { method: 'POST' });
      onRefreshWa();
    } catch (err) {
      setWaActionError(err instanceof Error ? err.message : 'Gagal mereset sesi WhatsApp.');
    } finally {
      setWaBusy(false);
    }
  }

  async function handleWaDisconnect(logout = false) {
    setWaBusy(true);
    setWaActionError('');
    try {
      await apiRequest('/api/whatsapp/disconnect', {
        method: 'POST',
        body: JSON.stringify({ logout }),
      });
      onRefreshWa();
    } catch (err) {
      setWaActionError(err instanceof Error ? err.message : 'Gagal memutuskan sesi WhatsApp.');
    } finally {
      setWaBusy(false);
    }
  }

  async function handlePingGas() {
    setGasResult('Memeriksa koneksi...');
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>('/api/sheets/ping');
      setGasResult(res.message);
    } catch (err) {
      setGasResult(err instanceof Error ? err.message : 'Gagal menghubungi Apps Script.');
    }
  }

  async function handleDiagnoseGas() {
    setGasResult('Menjalankan diagnostik sheet...');
    try {
      const res = await apiRequest<{
        success?: boolean;
        message?: string;
        spreadsheetName?: string;
        sheetsStatus?: {
          productsSheetName?: string;
          productsRowCount?: number;
          salesLogSheetName?: string;
          salesLogRowCount?: number;
          salesLogFirstEmptyRow?: number | null;
          barangMasukRowCount?: number;
          pengeluaranLainRowCount?: number;
        };
      }>('/api/sheets/diagnose');
      if (!res.success) {
        setGasResult(res.message || 'Diagnostik gagal.');
        return;
      }
      const st = res.sheetsStatus;
      setGasResult(
        `OK (${res.spreadsheetName || 'Sheet'}): Produk ${st?.productsSheetName || '-'} (${st?.productsRowCount ?? 0} baris), ` +
          `LOG_PENJUALAN (${st?.salesLogRowCount ?? 0} baris, kosong di ${st?.salesLogFirstEmptyRow ?? '-'}), ` +
          `LOG_BARANG_MASUK (${st?.barangMasukRowCount ?? 0} baris), ` +
          `LAIN-LAIN (${st?.pengeluaranLainRowCount ?? 0} baris).`
      );
    } catch (err) {
      setGasResult(err instanceof Error ? err.message : 'Diagnostik gagal.');
    }
  }

  async function handleCopyGasScript() {
    try {
      const res = await apiRequest<{ ok: boolean; code: string }>('/api/sheets/script');
      await navigator.clipboard.writeText(res.code);
      setGasResult('Kode Apps Script V3.6 + proteksi secret berhasil disalin ke clipboard.');
    } catch (err) {
      setGasResult(err instanceof Error ? err.message : 'Gagal menyalin kode Apps Script.');
    }
  }

  async function handleAddUser(e: FormEvent) {
    e.preventDefault();
    setNotice('');
    try {
      await apiRequest('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          name: uName,
          username: uUsername,
          role: uRole,
          phone: uPhone,
          pin: uPin,
        }),
      });
      setUName('');
      setUUsername('');
      setUPhone('');
      setUPin('');
      setNotice('Akun pengguna berhasil ditambahkan.');
      onRefreshUsers();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Gagal menambah pengguna.');
    }
  }

  async function handleToggleUser(user: AuthUser) {
    await apiRequest(`/api/users/${user.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ active: !user.active }),
    });
    onRefreshUsers();
  }

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-6 pb-24 md:pb-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#141A21] tracking-tight">
          Pengaturan Toko &amp; Integrasi
        </h1>
        <p className="text-sm text-[#5B6472] mt-0.5">
          Koneksi WhatsApp (QR Baileys), Google Sheets proxy, aturan ongkir gratis, template pesan kurir, dan akun PIN.
        </p>
      </div>

      {notice && (
        <div className="px-4 py-2.5 text-xs bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] rounded-lg flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* 1. WhatsApp QR & Google Sheets Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="bg-white border border-[#E2E6EC] rounded-xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-[#141A21] flex items-center gap-2">
                <QrCode className="w-4 h-4 text-[#0F766E]" />
                <span>Tautan WhatsApp (Baileys)</span>
              </h2>
              <p className="text-xs text-[#5B6472] mt-0.5">
                {waState?.statusText || 'Memeriksa status...'}
              </p>
            </div>
            <button
              type="button"
              onClick={onRefreshWa}
              className="w-8 h-8 flex items-center justify-center rounded-md border border-[#E2E6EC] hover:bg-[#F3F4F6] cursor-pointer"
              title="Muat ulang status"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>

          {waState?.qrDataUrl && (
            <div className="flex justify-center p-3 bg-white border border-[#E2E6EC] rounded-lg">
              <img
                src={waState.qrDataUrl}
                alt="QR Code WhatsApp"
                className="w-56 h-56 object-contain"
              />
            </div>
          )}

          {(waActionError || waState?.lastError) && (
            <div
              className={`px-3 py-2 text-xs rounded-lg leading-relaxed border ${
                waActionError
                  ? 'text-[#991B1B] bg-[#FEF2F2] border-[#FECACA]'
                  : 'text-[#92400E] bg-[#FFFBEB] border-[#FDE68A]'
              }`}
            >
              {waActionError || waState?.lastError}
            </div>
          )}

          <div className="text-[11px] font-mono text-[#5B6472] bg-[#F8FAFC] px-3 py-2 rounded-lg break-all">
            Folder sesi permanen: {waState?.sessionDir || './wa-session'}
          </div>

          <div className="flex flex-wrap gap-2">
            {!waState?.connected ? (() => {
              const statusHint = `${waState?.statusText || ''} ${waState?.lastError || ''}`.toLowerCase();
              const needsFreshLogin =
                statusHint.includes('keluar') ||
                statusHint.includes('digantikan') ||
                statusHint.includes('bermasalah') ||
                statusHint.includes('gagal');
              return (
                <>
                  <button
                    type="button"
                    disabled={waBusy || (Boolean(waState?.connecting) && !waState?.qrDataUrl && !needsFreshLogin)}
                    onClick={needsFreshLogin || waState?.qrDataUrl ? handleWaResetAndLogin : handleWaConnect}
                    className="h-9 px-4 bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    {waBusy
                      ? 'Memproses...'
                      : needsFreshLogin
                      ? 'Masuk Ulang (Scan QR Baru)'
                      : waState?.qrDataUrl
                      ? 'Buat QR Baru'
                      : waState?.connecting
                      ? 'Menyiapkan QR...'
                      : 'Mulai / Tampilkan QR'}
                  </button>
                  {!needsFreshLogin && !waState?.qrDataUrl && (
                    <button
                      type="button"
                      disabled={waBusy}
                      onClick={handleWaResetAndLogin}
                      className="h-9 px-3.5 border border-[#D1D5DB] text-[#374151] hover:bg-[#F3F4F6] text-xs font-medium rounded-lg cursor-pointer disabled:opacity-50"
                    >
                      {waState?.connecting ? 'Batalkan & Reset QR' : 'Reset Sesi & QR Baru'}
                    </button>
                  )}
                </>
              );
            })() : (
              <>
                <button
                  type="button"
                  disabled={waBusy}
                  onClick={() => handleWaDisconnect(false)}
                  className="h-9 px-3.5 border border-[#D1D5DB] hover:bg-[#F3F4F6] text-xs font-medium rounded-lg cursor-pointer disabled:opacity-50"
                >
                  Putuskan Sementara
                </button>
                <button
                  type="button"
                  disabled={waBusy}
                  onClick={() => handleWaDisconnect(true)}
                  className="h-9 px-3.5 border border-[#FECACA] text-[#991B1B] hover:bg-[#FEF2F2] text-xs font-medium rounded-lg cursor-pointer disabled:opacity-50"
                >
                  Logout Sesi
                </button>
              </>
            )}
          </div>
        </section>

        <section className="bg-white border border-[#E2E6EC] rounded-xl p-5 space-y-4">
          <div>
            <h2 className="font-display text-base font-bold text-[#141A21] flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-[#0F766E]" />
              <span>Google Sheets Proxy</span>
            </h2>
            <p className="text-xs text-[#5B6472] mt-0.5">
              Browser tidak memanggil Apps Script langsung. URL dan secret hanya dibaca server dari file <span className="font-mono">.env</span>.
            </p>
          </div>

          <div className="text-xs bg-[#F8FAFC] border border-[#E2E6EC] rounded-lg p-3 space-y-1.5">
            <div className="flex justify-between">
              <span className="text-[#5B6472]">Status env server</span>
              <span className={`font-semibold ${gasConfigured ? 'text-[#0F766E]' : 'text-[#92400E]'}`}>
                {gasConfigured ? 'Terkonfigurasi' : 'Belum diisi'}
              </span>
            </div>
            <div className="text-[11px] text-[#6B7280] leading-relaxed">
              Isi <span className="font-mono">GAS_WEB_APP_URL</span> (link <span className="font-mono">/exec</span>) dan{' '}
              <span className="font-mono">GAS_SHARED_SECRET</span> di file <span className="font-mono">.env</span> PC toko.{' '}
              Atur secret yang sama di Apps Script → Project Settings → Script Properties.
              Kode V3.6 + pengecekan secret tersedia lewat tombol salin di bawah.
            </div>
          </div>

          {gasResult && (
            <div className="text-xs text-[#374151] bg-[#F3F4F6] px-3 py-2 rounded-lg leading-relaxed break-words">
              {gasResult}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handlePingGas}
              className="h-9 px-3.5 border border-[#0F766E] text-[#0F766E] hover:bg-[#0F766E]/5 text-xs font-semibold rounded-lg cursor-pointer"
            >
              Tes Ping
            </button>
            <button
              type="button"
              onClick={handleDiagnoseGas}
              className="h-9 px-3.5 border border-[#D1D5DB] text-[#374151] hover:bg-[#F3F4F6] text-xs font-medium rounded-lg cursor-pointer"
            >
              Diagnostik Sheet
            </button>
            <button
              type="button"
              onClick={handleCopyGasScript}
              className="h-9 px-3.5 bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Salin Kode GAS V3.6</span>
            </button>
          </div>
        </section>
      </div>

      {/* 2. Store Info, Ongkir Gratis & Message Templates */}
      <form onSubmit={handleSaveSettings} className="bg-white border border-[#E2E6EC] rounded-xl p-5 space-y-5">
        <h2 className="font-display text-base font-bold text-[#141A21]">
          Profil Toko, Aturan Ongkir Gratis &amp; Template Pesan
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">Nama Toko</label>
            <input
              value={form.storeName}
              onChange={(e) => setForm({ ...form, storeName: e.target.value })}
              className="w-full h-10 px-3 rounded-lg border border-[#D1D5DB] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">Alamat Toko</label>
            <input
              value={form.storeAddress}
              onChange={(e) => setForm({ ...form, storeAddress: e.target.value })}
              className="w-full h-10 px-3 rounded-lg border border-[#D1D5DB] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">
              Latitude Toko (titik hitung jarak)
            </label>
            <input
              type="number"
              step="any"
              value={form.storeLat}
              onChange={(e) => setForm({ ...form, storeLat: Number(e.target.value) })}
              className="w-full h-10 px-3 rounded-lg border border-[#D1D5DB] text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">
              Longitude Toko (titik hitung jarak)
            </label>
            <input
              type="number"
              step="any"
              value={form.storeLng}
              onChange={(e) => setForm({ ...form, storeLng: Number(e.target.value) })}
              className="w-full h-10 px-3 rounded-lg border border-[#D1D5DB] text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">
              Link Menu (tombol Kirim Menu)
            </label>
            <input
              value={form.menuUrl}
              onChange={(e) => setForm({ ...form, menuUrl: e.target.value })}
              className="w-full h-10 px-3 rounded-lg border border-[#D1D5DB] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">
              Link Ulasan Google (caption nota &amp; selesai)
            </label>
            <input
              value={form.googleReviewUrl}
              onChange={(e) => setForm({ ...form, googleReviewUrl: e.target.value })}
              className="w-full h-10 px-3 rounded-lg border border-[#D1D5DB] text-sm"
            />
          </div>
        </div>

        <div className="pt-4 border-t border-[#E2E6EC] space-y-3">
          <h3 className="text-xs font-semibold text-[#141A21]">
            Aturan Ongkir Gratis (tidak ditanam di kode)
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs text-[#5B6472] mb-1">Batas Gratis (km)</label>
              <input
                type="number"
                step="0.5"
                min="0"
                value={form.freeShippingMaxKm}
                onChange={(e) => setForm({ ...form, freeShippingMaxKm: Number(e.target.value) })}
                className="w-full h-10 px-3 rounded-lg border border-[#D1D5DB] text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-[#5B6472] mb-1">Min. Botol</label>
              <input
                type="number"
                min="1"
                value={form.freeShippingMinBottles}
                onChange={(e) =>
                  setForm({ ...form, freeShippingMinBottles: Number(e.target.value) })
                }
                className="w-full h-10 px-3 rounded-lg border border-[#D1D5DB] text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-[#5B6472] mb-1">Ongkir Dasar (Rp)</label>
              <input
                type="number"
                min="0"
                value={form.baseShippingFee}
                onChange={(e) => setForm({ ...form, baseShippingFee: Number(e.target.value) })}
                className="w-full h-10 px-3 rounded-lg border border-[#D1D5DB] text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-[#5B6472] mb-1">Tarif / km (Rp)</label>
              <input
                type="number"
                min="0"
                value={form.perKmShippingFee}
                onChange={(e) => setForm({ ...form, perKmShippingFee: Number(e.target.value) })}
                className="w-full h-10 px-3 rounded-lg border border-[#D1D5DB] text-sm font-mono"
              />
            </div>
          </div>
        </div>

        <div className="pt-4 border-t border-[#E2E6EC] space-y-3">
          <h3 className="text-xs font-semibold text-[#141A21]">
            Template Pesan Status Kurir (variabel: {'{nama}'}, {'{id}'}, {'{kurir}'}, {'{toko}'}, {'{ulasan}'})
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#5B6472] mb-1">Antre</label>
              <textarea
                rows={2}
                value={form.msgStatusAntre}
                onChange={(e) => setForm({ ...form, msgStatusAntre: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-[#D1D5DB] text-xs"
              />
            </div>
            <div>
              <label className="block text-xs text-[#5B6472] mb-1">Jalan (OTW)</label>
              <textarea
                rows={2}
                value={form.msgStatusOtw}
                onChange={(e) => setForm({ ...form, msgStatusOtw: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-[#D1D5DB] text-xs"
              />
            </div>
            <div>
              <label className="block text-xs text-[#5B6472] mb-1">Di Depan</label>
              <textarea
                rows={2}
                value={form.msgStatusDiDepan}
                onChange={(e) => setForm({ ...form, msgStatusDiDepan: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-[#D1D5DB] text-xs"
              />
            </div>
            <div>
              <label className="block text-xs text-[#5B6472] mb-1">Selesai (dikirim 1× saja)</label>
              <textarea
                rows={2}
                value={form.msgStatusSelesai}
                onChange={(e) => setForm({ ...form, msgStatusSelesai: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-[#D1D5DB] text-xs"
              />
            </div>
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="h-10 px-5 bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{saving ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
        </button>
      </form>

      {/* 3. Admin & Kurir User Management */}
      <section className="bg-white border border-[#E2E6EC] rounded-xl p-5 space-y-4">
        <h2 className="font-display text-base font-bold text-[#141A21] flex items-center gap-2">
          <UserPlus className="w-4 h-4 text-[#0F766E]" />
          <span>Akun Pengguna (PIN)</span>
        </h2>

        <div className="divide-y divide-[#F1F3F5] border border-[#E2E6EC] rounded-lg">
          {users.map((u) => (
            <div key={u.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
              <div>
                <span className="font-semibold text-[#141A21]">{u.name}</span>
                <span className="text-[#5B6472] font-mono"> · @{u.username}</span>
                <span className="text-[#0F766E] font-medium"> · {u.role}</span>
              </div>
              <button
                type="button"
                onClick={() => handleToggleUser(u)}
                className="h-7 px-2.5 border border-[#D1D5DB] rounded-md text-[11px] hover:bg-[#F3F4F6] cursor-pointer"
              >
                {u.active ? 'Aktif (Nonaktifkan)' : 'Nonaktif (Aktifkan)'}
              </button>
            </div>
          ))}
        </div>

        <form onSubmit={handleAddUser} className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 pt-2">
          <input
            required
            value={uName}
            onChange={(e) => setUName(e.target.value)}
            placeholder="Nama lengkap"
            className="h-9 px-3 rounded-lg border border-[#D1D5DB] text-xs"
          />
          <input
            required
            value={uUsername}
            onChange={(e) => setUUsername(e.target.value)}
            placeholder="username"
            className="h-9 px-3 rounded-lg border border-[#D1D5DB] text-xs font-mono"
          />
          <select
            value={uRole}
            onChange={(e) => setURole(e.target.value as UserRole)}
            className="h-9 px-2.5 rounded-lg border border-[#D1D5DB] text-xs bg-white"
          >
            <option value="kurir">Kurir</option>
            <option value="admin">Admin</option>
          </select>
          <input
            required
            type="password"
            inputMode="numeric"
            value={uPin}
            onChange={(e) => setUPin(e.target.value.replace(/\D/g, '').slice(0, 12))}
            placeholder="PIN (4-12 angka)"
            className="h-9 px-3 rounded-lg border border-[#D1D5DB] text-xs font-mono"
          />
          <button
            type="submit"
            className="h-9 bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            Tambah Akun
          </button>
        </form>
      </section>
    </div>
  );
}
