import { useState, type FormEvent } from 'react';
import { Lock, ArrowRight, Store, UserPlus } from 'lucide-react';
import type { AppBootstrapStatus, AuthUser } from '../types.ts';
import { apiRequest, setAuthToken } from '../services/api.ts';

interface AuthScreenProps {
  status: AppBootstrapStatus;
  onAuthenticated: (user: AuthUser) => void;
}

export function AuthScreen({ status, onAuthenticated }: AuthScreenProps) {
  const [username, setUsername] = useState(status.envAdminConfigured ? 'admin' : '');
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // First-run setup fields
  const [adminName, setAdminName] = useState('Admin Toko');
  const [adminUsername, setAdminUsername] = useState('admin');
  const [adminPin, setAdminPin] = useState('');
  const [courierName, setCourierName] = useState('');
  const [courierUsername, setCourierUsername] = useState('');
  const [courierPin, setCourierPin] = useState('');

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{ ok: boolean; token: string; user: AuthUser }>(
        '/api/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ username: username.trim(), pin: pin.trim() }),
        }
      );
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal login.');
    } finally {
      setLoading(false);
    }
  }

  async function handleBootstrap(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!/^\d{4,12}$/.test(adminPin.trim())) {
      setError('PIN admin wajib 4 sampai 12 digit angka.');
      return;
    }
    if (courierUsername.trim() && !/^\d{4,12}$/.test(courierPin.trim())) {
      setError('PIN kurir wajib 4 sampai 12 digit angka.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ ok: boolean; token: string; user: AuthUser }>(
        '/api/auth/bootstrap',
        {
          method: 'POST',
          body: JSON.stringify({
            adminName: adminName.trim(),
            adminUsername: adminUsername.trim(),
            adminPin: adminPin.trim(),
            courierName: courierName.trim() || undefined,
            courierUsername: courierUsername.trim() || undefined,
            courierPin: courierPin.trim() || undefined,
          }),
        }
      );
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyiapkan akun awal.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F6F7F9] flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md bg-white border border-[#E2E6EC] rounded-xl p-6 sm:p-8 shadow-sm">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-lg bg-[#0F766E] text-white flex items-center justify-center shrink-0">
            <Store className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight text-[#141A21]">
              {status.storeName || 'ORTUKILL'}
            </h1>
            <p className="text-xs text-[#5B6472]">
              {status.needsSetup
                ? 'Penyiapan awal akun toko'
                : 'Masuk dengan PIN pengguna'}
            </p>
          </div>
        </div>

        {error && (
          <div className="mb-5 px-3.5 py-2.5 text-sm text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-lg">
            {error}
          </div>
        )}

        {status.needsSetup ? (
          <form onSubmit={handleBootstrap} className="space-y-4">
            <p className="text-sm text-[#4B5563] leading-relaxed">
              Belum ada akun terdaftar. Buat akun <span className="font-semibold text-[#141A21]">admin</span> pertama untuk mengamankan kasir dan inbox WhatsApp. Anda bisa menambahkan kurir sekarang atau nanti di Pengaturan.
            </p>

            <div className="space-y-3 pt-1">
              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">
                  Nama Admin
                </label>
                <input
                  type="text"
                  required
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-lg border border-[#D1D5DB] text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                  placeholder="Contoh: Budi Admin"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1">
                    Username Admin
                  </label>
                  <input
                    type="text"
                    required
                    value={adminUsername}
                    onChange={(e) => setAdminUsername(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-lg border border-[#D1D5DB] text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                    placeholder="admin"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1">
                    PIN Admin (angka)
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    pattern="\d{4,12}"
                    required
                    value={adminPin}
                    onChange={(e) => setAdminPin(e.target.value.replace(/\D/g, '').slice(0, 12))}
                    className="w-full h-11 px-3.5 rounded-lg border border-[#D1D5DB] text-sm font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                    placeholder="123456"
                  />
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-[#E2E6EC] space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[#5B6472]">
                <UserPlus className="w-3.5 h-3.5" />
                <span>Kurir pertama (opsional)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  value={courierName}
                  onChange={(e) => setCourierName(e.target.value)}
                  className="h-10 px-3 rounded-lg border border-[#D1D5DB] text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                  placeholder="Nama kurir"
                />
                <input
                  type="text"
                  value={courierUsername}
                  onChange={(e) => setCourierUsername(e.target.value)}
                  className="h-10 px-3 rounded-lg border border-[#D1D5DB] text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                  placeholder="Username"
                />
                <input
                  type="password"
                  inputMode="numeric"
                  value={courierPin}
                  onChange={(e) => setCourierPin(e.target.value.replace(/\D/g, '').slice(0, 12))}
                  className="h-10 px-3 rounded-lg border border-[#D1D5DB] text-sm font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                  placeholder="PIN"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full h-11 mt-2 bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-60 text-white text-sm font-semibold rounded-lg flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <span>{loading ? 'Menyimpan...' : 'Simpan & Masuk'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        ) : (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">
                Username
              </label>
              <input
                type="text"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full h-11 px-3.5 rounded-lg border border-[#D1D5DB] text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                placeholder="admin atau nama kurir"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">
                PIN
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#9CA3AF] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="current-password"
                  required
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 12))}
                  className="w-full h-11 pl-10 pr-3.5 rounded-lg border border-[#D1D5DB] text-base font-mono tracking-[0.25em] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                  placeholder="••••"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full h-11 bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-60 text-white text-sm font-semibold rounded-lg flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <span>{loading ? 'Memeriksa...' : 'Masuk'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}
      </div>

      <p className="mt-6 text-xs text-[#6B7280] text-center max-w-sm">
        Sesi login diverifikasi server dan akses dibedakan otomatis antara peran Admin dan Kurir.
      </p>
    </div>
  );
}
