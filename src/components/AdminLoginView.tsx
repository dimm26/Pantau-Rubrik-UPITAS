import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { setAdminToken } from '../lib/adminClient.ts';

export interface AdminUser {
  username: string;
  role: 'admin';
}

interface AdminLoginViewProps {
  reason?: string;
  onSuccess: (admin: AdminUser, source: 'env' | 'db') => void;
  onCancel?: () => void;
}

type AdminStatusState = 'loading' | 'ready' | 'error';

export function AdminLoginView({ reason, onSuccess, onCancel }: AdminLoginViewProps) {
  const [statusState, setStatusState] = useState<AdminStatusState>('loading');
  const [needsSetup, setNeedsSetup] = useState(false);
  const [statusSource, setStatusSource] = useState<'env' | 'db' | 'none'>('none');

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    async function checkStatus() {
      setStatusState('loading');
      setError('');
      try {
        const res = await fetch('/api/admin/status');
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          throw new Error('Server API belum siap memverifikasi status admin.');
        }
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Gagal memeriksa status akun admin.');
        }
        if (!cancelled) {
          setNeedsSetup(!data.configured);
          setStatusSource(data.source || 'none');
          setStatusState('ready');
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Gagal terhubung ke server.');
          setStatusState('error');
        }
      }
    }
    void checkStatus();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanUser = username.trim();
    if (!cleanUser) {
      setError('Username admin wajib diisi.');
      return;
    }
    if (!password) {
      setError('Password admin wajib diisi.');
      return;
    }
    if (needsSetup) {
      if (password.length < 8) {
        setError('Password admin minimal 8 karakter.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Konfirmasi password belum cocok.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = needsSetup ? '/api/admin/setup' : '/api/admin/login';
      const body = needsSetup
        ? { username: cleanUser, password, confirmPassword }
        : { username: cleanUser, password };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.needsSetup) {
          setNeedsSetup(true);
        }
        throw new Error(data.error || 'Login admin gagal. Periksa kembali username dan password.');
      }
      setAdminToken(data.token);
      setPassword('');
      setConfirmPassword('');
      onSuccess(data.user, data.source === 'env' ? 'env' : 'db');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Terjadi kesalahan saat masuk sebagai admin.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md py-4 sm:py-8">
      {onCancel && (
        <button
          type="button"
          onClick={onCancel}
          className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-[#4C717B] transition-colors hover:text-[#15424E] dark:text-[#9FC2CC] dark:hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Kembali ke Jenis Rubrik
        </button>
      )}

      <div className="overflow-hidden rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] shadow-sm dark:border-[#274B58] dark:bg-[#18333D]">
        <div
          className="h-1.5 w-full bg-gradient-to-r from-[#63BAC9] to-[#D87EA7]"
          aria-hidden="true"
        />
        <div className="p-6 sm:p-7">
          <div className="flex flex-col items-center text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#63BAC9] text-white shadow-sm">
              {needsSetup ? <ShieldCheck className="h-6 w-6" /> : <Lock className="h-6 w-6" />}
            </span>
            <h1 className="mt-4 font-serif-display text-2xl font-bold text-[#15424E] dark:text-[#EAF6F8]">
              {needsSetup ? 'Pengaturan Akun Admin' : 'Login Admin'}
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-[#4C717B] dark:text-[#9FC2CC]">
              {needsSetup
                ? 'Buat username dan password admin pertama kali untuk mengunci Arsip Laporan, Kelola Rubrik, dan Link Kolaborasi.'
                : reason ||
                  'Masuk dengan username dan password admin untuk membuka Arsip Laporan, Kelola Rubrik, dan membuat Link Kolaborasi.'}
            </p>
          </div>

          {statusState === 'loading' ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-[#4C717B] dark:text-[#9FC2CC]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Memeriksa status keamanan...
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-200"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="admin-username"
                  className="mb-1.5 block text-xs font-semibold text-[#3C6470] dark:text-[#A8CCD6]"
                >
                  Username Admin
                </label>
                <input
                  id="admin-username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Contoh: admin_hmpgsd"
                  disabled={submitting}
                  className="w-full rounded-xl border border-[#CCE5EB] bg-white px-3.5 py-2.5 text-sm text-[#15424E] placeholder:text-[#7FA2AD] transition-colors focus:border-[#63BAC9] focus:outline-none focus:ring-2 focus:ring-[#63BAC9]/25 dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#EAF6F8] dark:placeholder:text-[#6B909B]"
                />
              </div>

              <div>
                <label
                  htmlFor="admin-password"
                  className="mb-1.5 block text-xs font-semibold text-[#3C6470] dark:text-[#A8CCD6]"
                >
                  {needsSetup ? 'Password Baru (min. 8 karakter)' : 'Password Admin'}
                </label>
                <div className="relative">
                  <input
                    id="admin-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={needsSetup ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={needsSetup ? 'Buat password yang kuat' : 'Masukkan password admin'}
                    disabled={submitting}
                    className="w-full rounded-xl border border-[#CCE5EB] bg-white py-2.5 pl-3.5 pr-11 text-sm text-[#15424E] placeholder:text-[#7FA2AD] transition-colors focus:border-[#63BAC9] focus:outline-none focus:ring-2 focus:ring-[#63BAC9]/25 dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#EAF6F8] dark:placeholder:text-[#6B909B]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                    className="absolute right-2.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[#4C717B] transition-colors hover:bg-[#EFF9FB] dark:text-[#9FC2CC] dark:hover:bg-[#18333D]"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {needsSetup && (
                <div>
                  <label
                    htmlFor="admin-confirm-password"
                    className="mb-1.5 block text-xs font-semibold text-[#3C6470] dark:text-[#A8CCD6]"
                  >
                    Konfirmasi Password
                  </label>
                  <input
                    id="admin-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Ulangi password baru"
                    disabled={submitting}
                    className="w-full rounded-xl border border-[#CCE5EB] bg-white px-3.5 py-2.5 text-sm text-[#15424E] placeholder:text-[#7FA2AD] transition-colors focus:border-[#63BAC9] focus:outline-none focus:ring-2 focus:ring-[#63BAC9]/25 dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#EAF6F8] dark:placeholder:text-[#6B909B]"
                  />
                </div>
              )}

              <motion.button
                whileTap={{ scale: 0.98 }}
                type="submit"
                disabled={submitting}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#D87EA7] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#C46390] disabled:opacity-60"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                {submitting
                  ? 'Memproses...'
                  : needsSetup
                    ? 'Simpan & Masuk sebagai Admin'
                    : 'Masuk sebagai Admin'}
              </motion.button>

              {needsSetup && (
                <p className="rounded-xl border border-[#CCE5EB] bg-white/80 px-3.5 py-2.5 text-xs leading-relaxed text-[#4C717B] dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#9FC2CC]">
                  Setelah akun ini disimpan, formulir pengaturan ini otomatis terkunci permanen. Untuk produksi (Vercel), Anda juga bisa mengatur{' '}
                  <strong className="font-mono text-[#15424E] dark:text-[#EAF6F8]">ADMIN_USERNAME</strong> dan{' '}
                  <strong className="font-mono text-[#15424E] dark:text-[#EAF6F8]">ADMIN_PASSWORD</strong> di Settings → Secrets atau Environment Variables.
                </p>
              )}

              {!needsSetup && statusSource === 'db' && (
                <p className="text-center text-[11px] text-[#4C717B] dark:text-[#9FC2CC]">
                  Sesi admin disimpan sementara di memori halaman dan otomatis keluar saat halaman dimuat ulang.
                </p>
              )}

              {!needsSetup && statusSource === 'env' && (
                <p className="text-center text-[11px] text-[#4C717B] dark:text-[#9FC2CC]">
                  Kredensial admin aktif dari konfigurasi server. Sesi otomatis berakhir setelah halaman dimuat ulang.
                </p>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
