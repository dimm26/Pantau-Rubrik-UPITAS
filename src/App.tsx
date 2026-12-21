import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { motion, MotionConfig } from 'motion/react';
import {
  ArrowRight,
  LogIn,
  LogOut,
  Menu,
  Moon,
  Sun,
  X,
} from 'lucide-react';
import {
  auth,
  authFetch,
  logOut,
  signInWithGoogle,
} from './lib/firebase.ts';
import { RubricFiller } from './components/RubricFiller.tsx';
import { ArchiveList } from './components/ArchiveList.tsx';
import { RubricBuilder } from './components/RubricBuilder.tsx';
import { SubmissionReportView } from './components/SubmissionReportView.tsx';
import { InteractiveCard } from './components/InteractiveCard.tsx';
import {
  CountUpNumber,
  CourtyardShowcase,
  GedungIsolaShowcase,
  HeroWordReveal,
  MagneticButton,
  RevealBlock,
} from './components/motion/MotionPrimitives.tsx';
import {
  FORMULA_LABELS,
  type AuthUserProfile,
  type Rubric,
  type SubmissionDetail,
} from './lib/types.ts';

type ActiveView = 'beranda' | 'isi' | 'arsip' | 'kelola' | 'laporan';

interface PublicStats {
  totalRubrics: number;
  totalSubmissions: number;
  totalIndicators: number;
}

const GEDUNG_ISOLA_SRC = '/src/assets/images/upi_gedung_isola_hero_1797865404457.jpg';
const CAMPUS_COURTYARD_SRC = '/src/assets/images/upi_campus_courtyard_1797865406605.jpg';

export default function App() {
  const [view, setView] = useState<ActiveView>('beranda');
  const [rubrics, setRubrics] = useState<Rubric[]>([]);
  const [stats, setStats] = useState<PublicStats>({
    totalRubrics: 0,
    totalSubmissions: 0,
    totalIndicators: 0,
  });
  const [loadingRubrics, setLoadingRubrics] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    return document.documentElement.classList.contains('dark');
  });

  const [user, setUser] = useState<AuthUserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [selectedRubric, setSelectedRubric] = useState<Rubric | null>(null);
  const [activeReport, setActiveReport] = useState<SubmissionDetail | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [courtyardImgFailed, setCourtyardImgFailed] = useState(false);

  const toggleTheme = () => {
    setIsDark((prev) => {
      const next = !prev;
      if (next) {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
      try {
        localStorage.setItem('pantaurubrik-theme', next ? 'dark' : 'light');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const showToast = useCallback((message: string, tone: 'success' | 'error' = 'success') => {
    setToast({ message, tone });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 4500);
  }, []);

  const loadRubricsAndStats = useCallback(async () => {
    setLoadingRubrics(true);
    setLoadError('');
    try {
      const rubRes = await fetch('/api/rubrics?all=1');
      const rubContentType = rubRes.headers.get('content-type') || '';
      if (!rubContentType.includes('application/json')) {
        throw new Error(
          `Server API tidak mengembalikan data JSON (HTTP ${rubRes.status}). Pastikan fungsi serverless /api/index.ts sudah ikut ter-deploy dan DATABASE_URL valid.`,
        );
      }
      const rubData = await rubRes.json();
      if (!rubRes.ok) {
        throw new Error(rubData.error || 'Gagal memuat daftar rubrik.');
      }
      const list: Rubric[] = rubData.rubrics || [];
      setRubrics(list);
      setSelectedRubric((prev) => {
        if (!prev) return list.find((r) => r.isActive) || list[0] || null;
        return list.find((r) => r.id === prev.id) || list.find((r) => r.isActive) || list[0] || null;
      });
      const statRes = await fetch('/api/stats');
      if (statRes.ok && (statRes.headers.get('content-type') || '').includes('application/json')) {
        const sData = await statRes.json();
        setStats(sData);
      }
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Gagal terhubung ke server database.',
      );
    } finally {
      setLoadingRubrics(false);
    }
  }, []);

  useEffect(() => {
    void loadRubricsAndStats();
  }, [loadRubricsAndStats]);

  const syncProfile = useCallback(async (): Promise<AuthUserProfile | null> => {
    try {
      const res = await authFetch('/api/me');
      if (!res.ok || !(res.headers.get('content-type') || '').includes('application/json')) {
        return null;
      }
      const data = await res.json();
      setUser(data.user);
      return data.user;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        await syncProfile();
      } else {
        setUser(null);
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, [syncProfile]);

  const handleSignIn = useCallback(async (): Promise<AuthUserProfile | null> => {
    setSigningIn(true);
    try {
      await signInWithGoogle();
      const profile = await syncProfile();
      if (profile) {
        showToast(`Selamat datang, ${profile.displayName || profile.email}.`);
      }
      return profile;
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/unauthorized-domain') {
        showToast(
          'Domain ini belum diizinkan di Firebase Authentication. Tambahkan domain ke Authorized domains di Firebase Console.',
          'error',
        );
      } else if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        showToast('Gagal masuk dengan akun Google. Silakan coba lagi.', 'error');
      }
      return null;
    } finally {
      setSigningIn(false);
    }
  }, [syncProfile, showToast]);

  const handleSignOut = async () => {
    await logOut();
    setUser(null);
    setActiveReport(null);
    if (view === 'laporan') setView('beranda');
    showToast('Anda telah keluar dari akun.');
  };

  const navigate = (next: ActiveView) => {
    setMobileMenuOpen(false);
    if (next === 'isi' && !selectedRubric) {
      const active = rubrics.find((r) => r.isActive) || rubrics[0];
      if (active) setSelectedRubric(active);
    }
    setView(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openFillRubric = (rubric: Rubric) => {
    setSelectedRubric(rubric);
    setMobileMenuOpen(false);
    setView('isi');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmissionSaved = (submission: SubmissionDetail) => {
    setActiveReport(submission);
    setView('laporan');
    void loadRubricsAndStats();
    showToast(`Laporan ${submission.submissionCode} berhasil disimpan.`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDeleteSubmission = async (id: number) => {
    const res = await authFetch(`/api/submissions/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Gagal menghapus laporan.');
    }
    setActiveReport(null);
    setView('arsip');
    void loadRubricsAndStats();
    showToast('Laporan pengawasan berhasil dihapus.');
  };

  const activeRubrics = rubrics.filter((r) => r.isActive);
  const navItems: Array<{ id: ActiveView; label: string }> = [
    { id: 'beranda', label: 'Beranda' },
    { id: 'isi', label: 'Isi Rubrik' },
    { id: 'arsip', label: 'Arsip Laporan' },
    { id: 'kelola', label: 'Kelola Rubrik' },
  ];

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative flex min-h-screen flex-col bg-[#FAF7F5] text-[#1B1314] transition-colors duration-200 dark:bg-[#110D0E] dark:text-[#F5F1EE]">
        {/* Static geometric pattern background */}
        <div
          aria-hidden="true"
          className="no-print pointer-events-none fixed inset-0 z-0 overflow-hidden"
        >
          <div className="upi-pattern-layer absolute inset-0" />
        </div>

      {/* Clean 3-Zone Top Navigation Bar */}
      <header className="no-print sticky top-0 z-40 border-b border-[#E6DDD8] bg-white/90 backdrop-blur-md transition-colors duration-200 dark:border-[#31262A] dark:bg-[#161012]/90">
        {/* Subtle top crimson & gold heritage hairline */}
        <div
          aria-hidden="true"
          className="h-[2.5px] w-full bg-gradient-to-r from-[#8E1515] via-[#B91C1C] to-[#D4A017]"
        />
        <div className="mx-auto flex h-15 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => navigate('beranda')}
            className="font-display rounded text-lg font-extrabold tracking-tight text-[#B91C1C] transition-colors hover:text-[#8E1515] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8860B] whitespace-nowrap shrink-0 dark:text-[#F87171] dark:hover:text-[#FCA5A5]"
          >
            PantauRubrik
          </button>

          {/* Zone 2: Clean Single-Line Text Navigation */}
          <nav
            aria-label="Navigasi utama"
            className="hidden items-center gap-6 md:flex"
          >
            {navItems.map((item) => {
              const isActive =
                view === item.id || (view === 'laporan' && item.id === 'arsip');
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  className={`relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'text-[#B91C1C] dark:text-[#E5B53B]'
                      : 'text-[#625655] hover:text-[#1B1314] dark:text-[#B6A9A6] dark:hover:text-[#F5F1EE]'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <motion.span
                      layoutId="nav-active-underline"
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                      className="absolute inset-x-0 -bottom-[18px] h-0.5 bg-gradient-to-r from-[#B91C1C] to-[#D4A017]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Theme Toggle + 1 Primary Action / Account Control */}
          <div className="hidden items-center gap-2.5 md:flex shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
              title={isDark ? 'Mode Terang' : 'Mode Gelap'}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E6DDD8] bg-white text-[#625655] transition-colors hover:border-[#B8860B]/60 hover:text-[#B91C1C] dark:border-[#31262A] dark:bg-[#1E171A] dark:text-[#E5B53B] dark:hover:border-[#E5B53B]/60"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {!authReady ? (
              <div className="h-9 w-24 animate-pulse rounded-lg bg-[#EFE7E3] dark:bg-[#2A2023]" />
            ) : user ? (
              <div className="flex items-center gap-2.5">
                <span className="max-w-[140px] truncate text-sm font-medium text-[#1B1314] dark:text-[#F5F1EE]">
                  {user.displayName || user.email}
                </span>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  aria-label="Keluar dari akun"
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E6DDD8] bg-white px-3 py-1.5 text-xs font-medium text-[#625655] transition-colors hover:bg-[#FAF7F5] hover:text-[#B91C1C] whitespace-nowrap shrink-0 dark:border-[#31262A] dark:bg-[#1E171A] dark:text-[#B6A9A6] dark:hover:text-[#F5F1EE]"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Keluar
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={signingIn}
                onClick={() => void handleSignIn()}
                className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-[#B91C1C] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#8E1515] disabled:opacity-60 whitespace-nowrap shrink-0 dark:bg-[#DC2626] dark:hover:bg-[#B91C1C]"
              >
                <LogIn className="h-3.5 w-3.5" />
                {signingIn ? 'Memproses...' : 'Masuk'}
              </button>
            )}
          </div>

          {/* Mobile Controls */}
          <div className="flex items-center gap-2 md:hidden">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#E6DDD8] bg-white text-[#625655] dark:border-[#31262A] dark:bg-[#1E171A] dark:text-[#E5B53B]"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              aria-label={mobileMenuOpen ? 'Tutup menu' : 'Buka menu navigasi'}
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#E6DDD8] bg-white text-[#1B1314] dark:border-[#31262A] dark:bg-[#1E171A] dark:text-[#F5F1EE]"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Navigation */}
        {mobileMenuOpen && (
          <div className="border-t border-[#E6DDD8] bg-white px-4 py-3 dark:border-[#31262A] dark:bg-[#161012] md:hidden">
            <nav className="flex flex-col gap-1" aria-label="Navigasi seluler">
              {navItems.map((item) => {
                const isActive =
                  view === item.id || (view === 'laporan' && item.id === 'arsip');
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    className={`min-h-[44px] rounded-lg px-3.5 text-left text-sm font-medium ${
                      isActive
                        ? 'bg-[#FEF2F2] text-[#B91C1C] dark:bg-[#2D1416] dark:text-[#FCA5A5]'
                        : 'text-[#1B1314] hover:bg-[#FAF7F5] dark:text-[#F5F1EE] dark:hover:bg-[#1E171A]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>
            <div className="mt-3 border-t border-[#EFE7E3] pt-3 dark:border-[#31262A]">
              {user ? (
                <div className="flex items-center justify-between gap-2 px-1">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#1B1314] dark:text-[#F5F1EE]">
                      {user.displayName || user.email}
                    </p>
                    <p className="truncate text-xs text-[#625655] dark:text-[#B6A9A6]">
                      {user.email}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E6DDD8] px-3 py-1.5 text-xs font-medium text-[#625655] dark:border-[#31262A] dark:text-[#B6A9A6]"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Keluar
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => void handleSignIn()}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#B91C1C] px-4 py-2.5 text-sm font-semibold text-white"
                >
                  <LogIn className="h-4 w-4" />
                  {signingIn ? 'Memproses...' : 'Masuk dengan Google'}
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="relative z-10 mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        {loadError && view === 'beranda' && (
          <div className="mb-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-[#B91C1C] dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200">
            {loadError}
          </div>
        )}

        {/* BERANDA */}
        {view === 'beranda' && (
          <div className="space-y-12">
            {/* Editorial Split Hero Featuring Gedung Isola (UPI Bandung) */}
            <section className="grid gap-8 border-b border-[#E6DDD8] pb-10 dark:border-[#31262A] lg:grid-cols-12 lg:items-stretch">
              <div className="flex flex-col justify-between gap-6 lg:col-span-6">
                <div>
                  <motion.p
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
                    className="text-xs font-semibold tracking-wide text-[#B8860B] dark:text-[#E5B53B]"
                  >
                    Universitas Pendidikan Indonesia · Pengawasan Kepanitiaan
                  </motion.p>
                  <HeroWordReveal
                    text="Pengawasan kepanitiaan lebih rapi, terukur, dan otomatis."
                    className="mt-3 max-w-xl text-3xl font-extrabold leading-tight tracking-tight text-[#1B1314] [text-wrap:balance] dark:text-[#F5F1EE] sm:text-5xl"
                  />
                  <motion.p
                    initial={{ opacity: 0, y: 18 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.6, delay: 0.48, ease: [0.16, 1, 0.3, 1] }}
                    className="mt-4 max-w-xl text-base leading-relaxed text-[#625655] dark:text-[#B6A9A6]"
                  >
                    Isi rubrik pengawasan langsung dari laptop maupun handphone. Nilai akhir dihitung otomatis sesuai rumus tiap rubrik, lengkap dengan lampiran dokumentasi, catatan evaluasi, tanda tangan digital, dan ekspor PDF siap arsip.
                  </motion.p>
                  <motion.div
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.55, delay: 0.64, ease: [0.16, 1, 0.3, 1] }}
                    className="mt-7 flex flex-wrap items-center gap-3"
                  >
                    <MagneticButton disabled={activeRubrics.length === 0}>
                      <button
                        type="button"
                        disabled={activeRubrics.length === 0}
                        onClick={() => {
                          if (activeRubrics[0]) openFillRubric(activeRubrics[0]);
                        }}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#B91C1C] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#8E1515] disabled:opacity-50 dark:bg-[#DC2626] dark:hover:bg-[#B91C1C]"
                      >
                        Mulai Isi Rubrik
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    </MagneticButton>
                    <button
                      type="button"
                      onClick={() => navigate('arsip')}
                      className="inline-flex min-h-[44px] items-center rounded-lg border border-[#E6DDD8] bg-white px-5 py-2.5 text-sm font-medium text-[#1B1314] transition-colors hover:border-[#B8860B]/60 hover:bg-[#FBF6E9]/60 dark:border-[#31262A] dark:bg-[#1A1416] dark:text-[#F5F1EE] dark:hover:border-[#E5B53B]/50 dark:hover:bg-[#241B1E]"
                    >
                      Lihat Arsip Laporan
                    </button>
                  </motion.div>
                </div>

                {/* Clean Tabular Summary Strip */}
                <motion.div
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.55, delay: 0.78, ease: [0.16, 1, 0.3, 1] }}
                  className="grid grid-cols-3 gap-4 border-t border-[#E6DDD8] pt-6 dark:border-[#31262A]"
                >
                  <div>
                    <CountUpNumber
                      value={stats.totalRubrics}
                      className="font-mono text-2xl font-bold text-[#B91C1C] tabular-nums dark:text-[#F87171] sm:text-3xl"
                    />
                    <p className="mt-1 text-xs text-[#625655] dark:text-[#B6A9A6]">Rubrik aktif</p>
                  </div>
                  <div>
                    <CountUpNumber
                      value={stats.totalIndicators}
                      className="font-mono text-2xl font-bold text-[#B8860B] tabular-nums dark:text-[#E5B53B] sm:text-3xl"
                    />
                    <p className="mt-1 text-xs text-[#625655] dark:text-[#B6A9A6]">Butir indikator</p>
                  </div>
                  <div>
                    <CountUpNumber
                      value={stats.totalSubmissions}
                      className="font-mono text-2xl font-bold text-[#1B1314] tabular-nums dark:text-[#F5F1EE] sm:text-3xl"
                    />
                    <p className="mt-1 text-xs text-[#625655] dark:text-[#B6A9A6]">Laporan arsip</p>
                  </div>
                </motion.div>
              </div>

              {/* Cursor-Reactive Gedung Isola Showcase Frame */}
              <div className="lg:col-span-6">
                <GedungIsolaShowcase
                  src={GEDUNG_ISOLA_SRC}
                  alt="Gedung Bumi Siliwangi (Villa Isola), Universitas Pendidikan Indonesia Bandung"
                  title="Gedung Bumi Siliwangi (Villa Isola)"
                  subtitle="Ikon Rektorat UPI Bandung · Kampus Bumi Siliwangi"
                  imgFailed={heroImgFailed}
                  onImgError={() => setHeroImgFailed(true)}
                />
              </div>
            </section>

            {/* Available Rubrics Directory */}
            <section>
              <RevealBlock className="mb-6 flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
                <div>
                  <h2 className="text-xl font-bold tracking-tight text-[#1B1314] dark:text-[#F5F1EE] sm:text-2xl">
                    Pilih Rubrik Pengawasan
                  </h2>
                  <p className="mt-1 text-sm text-[#625655] dark:text-[#B6A9A6]">
                    Klik salah satu rubrik di bawah untuk langsung memulai pengisian dan perhitungan nilai otomatis.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('kelola')}
                  className="self-start text-sm font-semibold text-[#B91C1C] hover:underline whitespace-nowrap shrink-0 dark:text-[#E5B53B] sm:self-auto"
                >
                  Kelola daftar rubrik →
                </button>
              </RevealBlock>

              {loadingRubrics ? (
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {[1, 2, 3].map((n) => (
                    <div
                      key={n}
                      className="h-56 animate-pulse rounded-xl border border-[#E6DDD8] bg-white dark:border-[#31262A] dark:bg-[#1A1416]"
                    />
                  ))}
                </div>
              ) : activeRubrics.length === 0 ? (
                <div className="rounded-xl border border-[#E6DDD8] bg-white px-6 py-12 text-center dark:border-[#31262A] dark:bg-[#1A1416]">
                  <p className="text-base font-semibold text-[#1B1314] dark:text-[#F5F1EE]">
                    Belum ada rubrik aktif yang tersedia.
                  </p>
                  <p className="mt-1 text-sm text-[#625655] dark:text-[#B6A9A6]">
                    Tambahkan jenis rubrik pertama melalui menu Kelola Rubrik.
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate('kelola')}
                    className="mt-5 inline-flex min-h-[40px] items-center rounded-lg bg-[#B91C1C] px-5 py-2 text-sm font-semibold text-white"
                  >
                    Buka Kelola Rubrik
                  </button>
                </div>
              ) : (
                <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
                  {activeRubrics.map((r, index) => {
                    const totalItems = r.components.reduce(
                      (sum, c) => sum + c.items.length,
                      0,
                    );
                    return (
                      <RevealBlock key={r.id} delay={index * 0.08} y={28}>
                        <InteractiveCard
                          maxTilt={4}
                          className="rounded-xl border border-[#E6DDD8] bg-white hover:border-[#B8860B]/70 dark:border-[#31262A] dark:bg-[#1A1416] dark:hover:border-[#E5B53B]/60"
                        >
                          <div className="flex h-full flex-col justify-between p-6">
                            <div>
                              <p className="text-xs font-medium text-[#625655] dark:text-[#B6A9A6]">
                                <span className="font-mono font-semibold text-[#B91C1C] dark:text-[#E5B53B]">
                                  {r.code}
                                </span>
                                <span className="mx-2" aria-hidden="true">·</span>
                                {r.category}
                              </p>
                              <h3 className="mt-2 text-lg font-bold leading-snug text-[#1B1314] dark:text-[#F5F1EE]">
                                {r.title}
                              </h3>
                              <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-[#625655] dark:text-[#B6A9A6]">
                                {r.description || 'Rubrik pengawasan kepanitiaan siap diisi dengan perhitungan otomatis.'}
                              </p>
                            </div>

                            <div className="mt-6 border-t border-[#EFE7E3] pt-4 dark:border-[#31262A]">
                              <p className="text-xs font-medium text-[#1B1314] dark:text-[#F5F1EE]">
                                {r.components.length} komponen
                                <span className="mx-1.5 text-[#9B8C8A]" aria-hidden="true">·</span>
                                {totalItems} indikator
                                <span className="mx-1.5 text-[#9B8C8A]" aria-hidden="true">·</span>
                                Skala 0–{r.scaleMax}
                              </p>
                              <p className="mt-0.5 truncate text-xs text-[#625655] dark:text-[#B6A9A6]">
                                {FORMULA_LABELS[r.formulaType]?.name}
                              </p>
                              <button
                                type="button"
                                onClick={() => openFillRubric(r)}
                                className="mt-4 inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg border border-[#B91C1C] bg-transparent px-4 py-2 text-sm font-semibold text-[#B91C1C] transition-colors hover:bg-[#B91C1C] hover:text-white dark:border-[#E5B53B] dark:text-[#E5B53B] dark:hover:bg-[#E5B53B] dark:hover:text-[#110D0E]"
                              >
                                Buka & Isi Rubrik
                                <ArrowRight className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        </InteractiveCard>
                      </RevealBlock>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Concise 3-Step Workflow + Campus Heritage Band */}
            <section className="grid gap-8 border-t border-[#E6DDD8] pt-10 dark:border-[#31262A] lg:grid-cols-12 lg:items-stretch">
              <div className="flex flex-col justify-center gap-6 lg:col-span-7">
                <RevealBlock>
                  <h2 className="text-xl font-bold tracking-tight text-[#1B1314] dark:text-[#F5F1EE]">
                    Alur Pengawasan Terintegrasi
                  </h2>
                  <p className="mt-1 text-sm text-[#625655] dark:text-[#B6A9A6]">
                    Dirancang agar ringan digunakan langsung saat bertugas di lapangan maupun di meja evaluasi.
                  </p>
                </RevealBlock>
                <div className="grid gap-5 sm:grid-cols-3">
                  <RevealBlock delay={0.08}>
                    <p className="font-mono text-xs font-bold text-[#B8860B] dark:text-[#E5B53B]">
                      01
                    </p>
                    <h3 className="mt-1 text-sm font-bold text-[#1B1314] dark:text-[#F5F1EE]">
                      Nilai otomatis
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-[#625655] dark:text-[#B6A9A6]">
                      Masukkan identitas (Nama, NIM, Tanggal) dan skor tiap indikator. Hasil akhir langsung terhitung.
                    </p>
                  </RevealBlock>
                  <RevealBlock delay={0.18}>
                    <p className="font-mono text-xs font-bold text-[#B8860B] dark:text-[#E5B53B]">
                      02
                    </p>
                    <h3 className="mt-1 text-sm font-bold text-[#1B1314] dark:text-[#F5F1EE]">
                      Bukti & tanda tangan
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-[#625655] dark:text-[#B6A9A6]">
                      Unggah foto dokumentasi, tuliskan temuan, lalu bubuhkan tanda tangan digital di layar.
                    </p>
                  </RevealBlock>
                  <RevealBlock delay={0.28}>
                    <p className="font-mono text-xs font-bold text-[#B8860B] dark:text-[#E5B53B]">
                      03
                    </p>
                    <h3 className="mt-1 text-sm font-bold text-[#1B1314] dark:text-[#F5F1EE]">
                      Arsip & ekspor PDF
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-[#625655] dark:text-[#B6A9A6]">
                      Simpan rapi ke arsip yang mudah dicari dan unduh laporan PDF bernuansa resmi kapan saja.
                    </p>
                  </RevealBlock>
                </div>
              </div>

              <RevealBlock delay={0.14} className="lg:col-span-5">
                <CourtyardShowcase
                  src={CAMPUS_COURTYARD_SRC}
                  alt="Arsitektur pelataran kampus bernuansa merah, putih, dan emas"
                  title="Semangat Merah, Putih & Emas"
                  subtitle="Mendukung pengawasan kepanitiaan mahasiswa UPI"
                  imgFailed={courtyardImgFailed}
                  onImgError={() => setCourtyardImgFailed(true)}
                />
              </RevealBlock>
            </section>
          </div>
        )}

        {/* ISI RUBRIK */}
        {view === 'isi' && selectedRubric && (
          <RubricFiller
            rubric={selectedRubric}
            availableRubrics={activeRubrics.length > 0 ? activeRubrics : rubrics}
            user={user}
            onSelectRubric={(r) => setSelectedRubric(r)}
            onBack={() => navigate('beranda')}
            onRequireSignIn={handleSignIn}
            onSaved={handleSubmissionSaved}
          />
        )}

        {view === 'isi' && !selectedRubric && (
          <div className="rounded-xl border border-[#E6DDD8] bg-white px-6 py-12 text-center dark:border-[#31262A] dark:bg-[#1A1416]">
            <p className="text-base font-semibold text-[#1B1314] dark:text-[#F5F1EE]">
              Belum ada rubrik yang dapat diisi.
            </p>
            <button
              type="button"
              onClick={() => navigate('kelola')}
              className="mt-4 inline-flex min-h-[40px] items-center rounded-lg bg-[#B91C1C] px-5 py-2 text-sm font-semibold text-white"
            >
              Tambahkan Rubrik
            </button>
          </div>
        )}

        {/* ARSIP LAPORAN */}
        {view === 'arsip' && (
          <ArchiveList
            user={user}
            rubrics={rubrics}
            onSignIn={async () => {
              await handleSignIn();
            }}
            onOpenReport={(detail) => {
              setActiveReport(detail);
              setView('laporan');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onStartNew={() => {
              if (activeRubrics[0]) openFillRubric(activeRubrics[0]);
              else navigate('beranda');
            }}
          />
        )}

        {/* DETAIL LAPORAN / PREVIEW PDF */}
        {view === 'laporan' && activeReport && (
          <SubmissionReportView
            submission={activeReport}
            onBack={() => navigate('arsip')}
            canDelete={Boolean(user)}
            onDelete={handleDeleteSubmission}
          />
        )}

        {/* KELOLA RUBRIK */}
        {view === 'kelola' && (
          <RubricBuilder
            rubrics={rubrics}
            user={user}
            onSignIn={async () => {
              await handleSignIn();
            }}
            onRubricsChanged={loadRubricsAndStats}
            onFillRubric={openFillRubric}
          />
        )}
      </main>

      {/* Clean Minimal Footer */}
      <footer className="no-print relative z-10 border-t border-[#E6DDD8] bg-white/90 backdrop-blur-sm dark:border-[#31262A] dark:bg-[#161012]/90">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 text-xs text-[#625655] dark:text-[#B6A9A6] sm:flex-row sm:px-6 lg:px-8">
          <span>PantauRubrik · Platform Pengawasan Kepanitiaan Mahasiswa UPI</span>
          <span>Data rubrik & laporan tersimpan aman dengan arsip PDF otomatis.</span>
        </div>
      </footer>

      {/* Toast Feedback */}
      {toast && (
        <div
          role="status"
          className={`no-print fixed bottom-20 right-4 z-50 max-w-sm rounded-lg border px-4 py-3 text-sm font-medium shadow-md lg:bottom-6 ${
            toast.tone === 'error'
              ? 'border-red-200 bg-red-50 text-[#991B1B] dark:border-red-900 dark:bg-red-950 dark:text-red-200'
              : 'border-[#E6DDD8] bg-white text-[#1B1314] dark:border-[#31262A] dark:bg-[#1E171A] dark:text-[#F5F1EE]'
          }`}
        >
          {toast.message}
        </div>
      )}
      </div>
    </MotionConfig>
  );
}
