import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  LogIn,
  LogOut,
  Menu,
  Moon,
  Plus,
  Search,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import {
  auth,
  authFetch,
  logOut,
  signInWithGoogle,
} from './lib/firebase.ts';
import { adminFetch, clearAdminToken } from './lib/adminClient.ts';
import {
  getPositionMonogram,
  groupRubricsByEvent,
  isCoreCommitteePosition,
} from './lib/events.ts';
import { RubricFiller } from './components/RubricFiller.tsx';
import { ArchiveList } from './components/ArchiveList.tsx';
import { RubricBuilder } from './components/RubricBuilder.tsx';
import { SubmissionReportView } from './components/SubmissionReportView.tsx';
import { CollabFillView } from './components/CollabFillView.tsx';
import { AdminLoginView, type AdminUser } from './components/AdminLoginView.tsx';
import { InteractiveCard } from './components/InteractiveCard.tsx';
import {
  CountUpNumber,
  HmpgsdEmblemShowcase,
  RevealBlock,
} from './components/motion/MotionPrimitives.tsx';
import {
  type AuthUserProfile,
  type Rubric,
  type SubmissionDetail,
} from './lib/types.ts';

type ActiveView =
  | 'beranda'
  | 'jabatan'
  | 'isi'
  | 'arsip'
  | 'kelola'
  | 'laporan'
  | 'kolaborasi'
  | 'admin-login';

interface PublicStats {
  totalRubrics: number;
  totalSubmissions: number;
  totalIndicators: number;
}

const HMPGSD_LOGO_SRC = '/assets/hmpgsd-logo.png';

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
  const [adminUser, setAdminUser] = useState<AdminUser | null>(null);
  const [pendingAdminView, setPendingAdminView] = useState<'arsip' | 'kelola' | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Page 1 (Event) -> Page 2 (Position) -> Page 3 (Rubric Filler) state
  const [eventSearch, setEventSearch] = useState('');
  const [eventFilter, setEventFilter] = useState<'semua' | 'utama' | 'lainnya'>('semua');
  const [selectedEventName, setSelectedEventName] = useState<string>('');
  const [positionSearch, setPositionSearch] = useState('');
  const [positionFilter, setPositionFilter] = useState<'semua' | 'inti' | 'divisi'>('semua');

  const [selectedRubric, setSelectedRubric] = useState<Rubric | null>(null);
  const [builderInitialEvent, setBuilderInitialEvent] = useState<string | null>(null);
  const [activeReport, setActiveReport] = useState<SubmissionDetail | null>(null);
  const [collabToken, setCollabToken] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const tokenParam = params.get('kolaborasi')?.trim();
      if (tokenParam) {
        setCollabToken(tokenParam);
        setView('kolaborasi');
      }
    } catch {
      // Ignore malformed URL
    }
  }, []);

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
        if (!prev) return null;
        return list.find((r) => r.id === prev.id) || null;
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
    if (!adminUser) {
      setActiveReport(null);
      if (view === 'laporan') setView('beranda');
    }
    showToast('Anda telah keluar dari akun Google.');
  };

  const handleAdminLogout = async () => {
    clearAdminToken();
    setAdminUser(null);
    setPendingAdminView(null);
    setActiveReport(null);
    try {
      await fetch('/api/admin/logout', { method: 'POST' });
    } catch {
      // Ignore network errors on stateless logout
    }
    if (view === 'arsip' || view === 'kelola' || view === 'laporan') {
      setView('beranda');
    }
    showToast('Anda telah keluar dari sesi admin.');
  };

  const openAdminLogin = (target: 'arsip' | 'kelola' | null = null) => {
    setMobileMenuOpen(false);
    setPendingAdminView(target);
    setView('admin-login');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAdminLoginSuccess = (admin: AdminUser) => {
    setAdminUser(admin);
    const next = pendingAdminView || 'arsip';
    setPendingAdminView(null);
    setView(next);
    showToast(`Login admin berhasil (${admin.username}).`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const activeRubrics = useMemo(() => rubrics.filter((r) => r.isActive), [rubrics]);
  const eventGroups = useMemo(() => groupRubricsByEvent(activeRubrics), [activeRubrics]);
  const hasNonCoreEvents = useMemo(
    () => eventGroups.some((g) => !g.isCore),
    [eventGroups],
  );

  const filteredEventGroups = useMemo(() => {
    const q = eventSearch.trim().toLowerCase();
    return eventGroups.filter((g) => {
      if (eventFilter === 'utama' && !g.isCore) return false;
      if (eventFilter === 'lainnya' && g.isCore) return false;
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) ||
        g.displayName.toLowerCase().includes(q) ||
        g.description.toLowerCase().includes(q) ||
        g.rubrics.some((r) => r.title.toLowerCase().includes(q))
      );
    });
  }, [eventGroups, eventSearch, eventFilter]);

  const selectedEventGroup = useMemo(
    () => eventGroups.find((g) => g.name === selectedEventName) || null,
    [eventGroups, selectedEventName],
  );

  const filteredPositions = useMemo(() => {
    if (!selectedEventGroup) return [];
    const q = positionSearch.trim().toLowerCase();
    return selectedEventGroup.rubrics.filter((r) => {
      const isInti = isCoreCommitteePosition(r.title);
      if (positionFilter === 'inti' && !isInti) return false;
      if (positionFilter === 'divisi' && isInti) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.code.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q)
      );
    });
  }, [selectedEventGroup, positionSearch, positionFilter]);

  const navigate = (next: ActiveView) => {
    setMobileMenuOpen(false);
    if (next !== 'kolaborasi' && collabToken) {
      setCollabToken(null);
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('kolaborasi');
        window.history.replaceState({}, '', url.toString());
      } catch {
        // Ignore history API errors
      }
    }
    if ((next === 'arsip' || next === 'kelola') && !adminUser) {
      setPendingAdminView(next);
      setView('admin-login');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (next !== 'kelola') setBuilderInitialEvent(null);
    if (next === 'beranda') {
      setSelectedEventName('');
      setPositionSearch('');
      setPositionFilter('semua');
    }
    setView(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openEventPositions = (eventName: string) => {
    setSelectedEventName(eventName);
    setPositionSearch('');
    setPositionFilter('semua');
    setView('jabatan');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openFillRubric = (rubric: Rubric) => {
    setSelectedEventName(rubric.category || '');
    setSelectedRubric(rubric);
    setMobileMenuOpen(false);
    setView('isi');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openBuilderForEvent = (eventName: string | null) => {
    setBuilderInitialEvent(eventName);
    if (!adminUser) {
      setPendingAdminView('kelola');
      setView('admin-login');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setView('kelola');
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
    const res = await adminFetch(`/api/submissions/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Gagal menghapus laporan.');
    }
    setActiveReport(null);
    setView('arsip');
    void loadRubricsAndStats();
    showToast('Laporan pengawasan berhasil dihapus.');
  };

  const navItems: Array<{ id: ActiveView; label: string }> = [
    { id: 'beranda', label: 'Jenis Rubrik' },
    { id: 'arsip', label: 'Arsip Laporan' },
    { id: 'kelola', label: 'Kelola Rubrik' },
  ];

  const isHeroExpanded = view === 'beranda';

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative flex min-h-screen flex-col bg-[#EEF8FA] text-[#15424E] transition-colors duration-200 dark:bg-[#0D1E24] dark:text-[#EAF6F8]">
        {/* Top Cyan Hero Band (matches HMPGSD XIII Arcaniva portal reference) */}
        <div className="no-print hmpgsd-hero-band relative w-full text-white">
          {/* Clean 3-Zone Top Bar */}
          <header className="relative z-30">
            <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-4 sm:px-6 lg:px-8">
              {/* Zone 1: Official HMPGSD Logo + Brand */}
              <button
                type="button"
                onClick={() => navigate('beranda')}
                className="flex items-center gap-2.5 rounded-lg text-left transition-transform duration-150 hover:scale-[1.02] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 whitespace-nowrap shrink-0"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white p-1 shadow-sm">
                  <img
                    src={HMPGSD_LOGO_SRC}
                    alt="Logo HMPGSD UPI Kampus Tasikmalaya"
                    className="h-full w-full object-contain"
                  />
                </span>
                <span className="font-ui text-base font-bold tracking-tight text-white">
                  PantauRubrik
                </span>
              </button>

              {/* Zone 2: Clean Single-Line Nav Links */}
              <nav aria-label="Navigasi utama" className="hidden items-center gap-7 md:flex">
                {navItems.map((item) => {
                  const isActive =
                    view === item.id ||
                    (item.id === 'beranda' && (view === 'jabatan' || view === 'isi')) ||
                    (item.id === 'arsip' && view === 'laporan');
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigate(item.id)}
                      className={`relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                        isActive ? 'text-white' : 'text-white/85 hover:text-white'
                      }`}
                    >
                      {item.label}
                      {isActive && (
                        <motion.span
                          layoutId="nav-active-underline"
                          transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                          className="absolute inset-x-0 -bottom-0.5 h-[2px] rounded-full bg-white"
                        />
                      )}
                    </button>
                  );
                })}
              </nav>

              {/* Zone 3: Theme Toggle + Admin + Login / Account */}
              <div className="hidden items-center gap-2 md:flex shrink-0">
                <motion.button
                  whileTap={{ scale: 0.92 }}
                  type="button"
                  onClick={toggleTheme}
                  aria-label={isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
                  title={isDark ? 'Mode Terang' : 'Mode Gelap'}
                  className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/18 text-white backdrop-blur-sm transition-colors hover:bg-white/28"
                >
                  {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </motion.button>

                {adminUser ? (
                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    onClick={() => void handleAdminLogout()}
                    title={`Keluar dari admin (${adminUser.username})`}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#D87EA7] px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#C46390] whitespace-nowrap shrink-0"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Admin · Keluar
                  </motion.button>
                ) : (
                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    onClick={() => openAdminLogin('arsip')}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/45 bg-white/15 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-sm transition-colors hover:bg-white/28 whitespace-nowrap shrink-0"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Admin
                  </motion.button>
                )}

                {!authReady ? (
                  <div className="h-9 w-20 animate-pulse rounded-lg bg-white/25" />
                ) : user ? (
                  <div className="flex items-center gap-2">
                    <span className="max-w-[120px] truncate text-xs font-medium text-white">
                      {user.displayName || user.email}
                    </span>
                    <motion.button
                      whileTap={{ scale: 0.96 }}
                      type="button"
                      onClick={() => void handleSignOut()}
                      aria-label="Keluar dari akun Google"
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-white/20 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-sm transition-colors hover:bg-white/30 whitespace-nowrap shrink-0"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Keluar
                    </motion.button>
                  </div>
                ) : (
                  <motion.button
                    whileHover={{ y: -1 }}
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    disabled={signingIn}
                    onClick={() => void handleSignIn()}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-white px-3.5 py-1.5 text-xs font-semibold text-[#15424E] shadow-sm transition-colors hover:bg-[#F3FBFD] disabled:opacity-70 whitespace-nowrap shrink-0"
                  >
                    <LogIn className="h-3.5 w-3.5" />
                    {signingIn ? 'Memproses...' : 'Masuk'}
                  </motion.button>
                )}
              </div>

              {/* Mobile Controls */}
              <div className="flex items-center gap-2 md:hidden">
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label={isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
                  className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/18 text-white"
                >
                  {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  aria-label={mobileMenuOpen ? 'Tutup menu' : 'Buka menu navigasi'}
                  aria-expanded={mobileMenuOpen}
                  onClick={() => setMobileMenuOpen((v) => !v)}
                  className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/18 text-white"
                >
                  {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
                </button>
              </div>
            </div>

            {/* Mobile Dropdown Navigation */}
            <AnimatePresence>
              {mobileMenuOpen && (
                <motion.div
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.18 }}
                  className="border-t border-white/25 bg-[#66B8C6] px-4 py-3 dark:bg-[#11333B] md:hidden"
                >
                  <nav className="flex flex-col gap-1" aria-label="Navigasi seluler">
                    {navItems.map((item) => {
                      const isActive =
                        view === item.id ||
                        (item.id === 'beranda' && (view === 'jabatan' || view === 'isi')) ||
                        (item.id === 'arsip' && view === 'laporan');
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => navigate(item.id)}
                          className={`min-h-[44px] rounded-lg px-3.5 text-left text-sm font-semibold ${
                            isActive
                              ? 'bg-white text-[#15424E]'
                              : 'text-white hover:bg-white/15'
                          }`}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </nav>
                  <div className="mt-3 space-y-2 border-t border-white/25 pt-3">
                    {adminUser ? (
                      <button
                        type="button"
                        onClick={() => void handleAdminLogout()}
                        className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-[#D87EA7] px-4 py-2 text-sm font-semibold text-white"
                      >
                        <ShieldCheck className="h-4 w-4" />
                        Keluar Admin ({adminUser.username})
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openAdminLogin('arsip')}
                        className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-white/50 bg-white/15 px-4 py-2 text-sm font-semibold text-white"
                      >
                        <ShieldCheck className="h-4 w-4" />
                        Login Admin
                      </button>
                    )}

                    {user ? (
                      <div className="flex items-center justify-between gap-2 px-1">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-white">
                            {user.displayName || user.email}
                          </p>
                          <p className="truncate text-xs text-white/80">{user.email}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleSignOut()}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-[#15424E]"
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
                        className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-[#15424E]"
                      >
                        <LogIn className="h-4 w-4" />
                        {signingIn ? 'Memproses...' : 'Masuk dengan Google (Pengawas)'}
                      </button>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </header>

          {/* Hero Content on Beranda (matches Screenshot 2: wordmark left, HMPGSD logo right) */}
          {isHeroExpanded ? (
            <section className="mx-auto grid max-w-6xl items-center gap-8 px-4 pb-24 pt-8 sm:px-6 sm:pb-28 sm:pt-10 lg:grid-cols-12 lg:px-8">
              <motion.div
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
                className="text-center lg:col-span-7 lg:text-left"
              >
                <h1 className="font-serif-display text-4xl font-bold leading-none tracking-tight text-white drop-shadow-[0_2px_10px_rgba(15,62,74,0.14)] sm:text-6xl">
                  <span className="font-serif-display italic text-[#F8B7D5] pr-1">H</span>
                  <span>MPGSD XIII</span>
                </h1>
                <p className="mt-4 max-w-lg text-base font-medium leading-relaxed text-white sm:text-lg mx-auto lg:mx-0">
                  Portal Rubrik Pengawasan dan Penilaian Kegiatan Himpunan Mahasiswa PGSD XIII, Kampus Tasikmalaya.
                </p>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-3 lg:justify-start">
                  <motion.button
                    whileHover={{ y: -2 }}
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    onClick={() => {
                      const el = document.getElementById('daftar-rubrik');
                      el?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-[#15424E] shadow-sm transition-colors hover:bg-[#F3FBFD]"
                  >
                    Pilih Jenis Rubrik
                    <ArrowRight className="h-4 w-4 text-[#D87EA7]" />
                  </motion.button>
                  <motion.button
                    whileHover={{ y: -2 }}
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    onClick={() => navigate('arsip')}
                    className="inline-flex min-h-[42px] items-center rounded-xl border border-white/55 bg-white/15 px-5 py-2.5 text-sm font-semibold text-white backdrop-blur-sm transition-colors hover:bg-white/25"
                  >
                    Arsip Laporan
                  </motion.button>
                </div>
              </motion.div>

              <div className="lg:col-span-5">
                <HmpgsdEmblemShowcase
                  logoSrc={HMPGSD_LOGO_SRC}
                  alt="Logo Himpunan Mahasiswa PGSD Kampus Tasikmalaya"
                />
              </div>
            </section>
          ) : (
            <div className="h-14 sm:h-16" aria-hidden="true" />
          )}
        </div>

        {/* Overlapping Main White Rounded Container (exact visual motif from Screenshots 1 & 2) */}
        <main className="relative z-20 mx-auto -mt-12 w-full max-w-6xl flex-1 px-4 pb-12 sm:-mt-14 sm:px-6 lg:px-8">
          <div
            id="daftar-rubrik"
            className={`rounded-[28px] bg-white px-5 py-7 shadow-[0_14px_40px_-20px_rgba(21,66,78,0.18)] transition-colors dark:bg-[#132830] dark:shadow-[0_18px_46px_-22px_rgba(0,0,0,0.6)] sm:px-9 sm:py-9 ${
              view === 'laporan' ? 'print-document-wrapper' : ''
            }`}
          >
            {loadError && (view === 'beranda' || view === 'jabatan') && (
              <div className="no-print mb-6 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-200">
                {loadError}
              </div>
            )}

            <AnimatePresence mode="wait">
              {/* HALAMAN 1 — PILIHAN JENIS RUBRIK (KEGIATAN) */}
              {view === 'beranda' && (
                <motion.div
                  key="view-beranda"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-6"
                >
                  <div>
                    <h2 className="font-serif-display text-3xl font-bold tracking-tight text-[#15424E] dark:text-[#EAF6F8]">
                      Jenis Rubrik
                    </h2>
                    <p className="mt-1.5 text-sm text-[#4C717B] dark:text-[#9FC2CC]">
                      Klik salah satu kotak kegiatan untuk memilih jabatan atau divisi panitia yang akan dinilai.
                    </p>
                  </div>

                  {/* Search Bar + Dusty Rose Action Button (matching Screenshot 1) */}
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7FA2AD]" />
                      <label htmlFor="search-event" className="sr-only">
                        Cari jenis rubrik kegiatan
                      </label>
                      <input
                        id="search-event"
                        type="search"
                        value={eventSearch}
                        onChange={(e) => setEventSearch(e.target.value)}
                        placeholder="Cari jenis rubrik kegiatan (mis. Open Recruitment x Open House)"
                        className="w-full rounded-xl border border-[#CCE5EB] bg-white py-2.5 pl-11 pr-4 text-sm text-[#15424E] placeholder:text-[#7FA2AD] transition-colors focus:border-[#63BAC9] focus:outline-none focus:ring-2 focus:ring-[#63BAC9]/25 dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#EAF6F8] dark:placeholder:text-[#6B909B]"
                      />
                    </div>
                    <motion.button
                      whileHover={{ y: -1 }}
                      whileTap={{ scale: 0.96 }}
                      type="button"
                      onClick={() => openBuilderForEvent(null)}
                      className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[#D87EA7] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#C46390] whitespace-nowrap shrink-0"
                    >
                      <Plus className="h-4 w-4" />
                      Kelola rubrik
                    </motion.button>
                  </div>

                  {/* Interactive Filter Buttons (matching Screenshot 1 pills) */}
                  <div className="flex flex-wrap items-center gap-2">
                    {[
                      { id: 'semua' as const, label: 'Semua' },
                      { id: 'utama' as const, label: 'Kegiatan Utama' },
                      ...(hasNonCoreEvents
                        ? [{ id: 'lainnya' as const, label: 'Rubrik Lainnya' }]
                        : []),
                    ].map((tab) => {
                      const active = eventFilter === tab.id;
                      return (
                        <motion.button
                          key={tab.id}
                          whileTap={{ scale: 0.95 }}
                          type="button"
                          onClick={() => setEventFilter(tab.id)}
                          className={`min-h-[34px] rounded-full px-4 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                            active
                              ? 'bg-[#D87EA7] text-white shadow-sm'
                              : 'border border-[#CCE5EB] bg-white text-[#15424E] hover:border-[#63BAC9] hover:bg-[#EFF9FB] dark:border-[#274B58] dark:bg-[#132830] dark:text-[#CDE4EA] dark:hover:bg-[#18333D]'
                          }`}
                        >
                          {tab.label}
                        </motion.button>
                      );
                    })}
                  </div>

                  {/* Event Cards Grid */}
                  {loadingRubrics ? (
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {[1, 2, 3, 4].map((n) => (
                        <div
                          key={n}
                          className="h-44 animate-pulse rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] dark:border-[#274B58] dark:bg-[#18333D]"
                        />
                      ))}
                    </div>
                  ) : filteredEventGroups.length === 0 ? (
                    <div className="rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] px-6 py-12 text-center dark:border-[#274B58] dark:bg-[#18333D]">
                      <p className="text-base font-semibold text-[#15424E] dark:text-[#EAF6F8]">
                        {eventSearch.trim()
                          ? 'Jenis rubrik kegiatan tidak ditemukan.'
                          : 'Belum ada jenis rubrik yang tersedia.'}
                      </p>
                      <p className="mt-1 text-sm text-[#4C717B] dark:text-[#9FC2CC]">
                        {eventSearch.trim()
                          ? 'Coba kata kunci lain atau pilih filter Semua.'
                          : 'Tambahkan kegiatan dan rubrik pertama melalui tombol Kelola rubrik.'}
                      </p>
                      {!eventSearch.trim() && (
                        <button
                          type="button"
                          onClick={() => openBuilderForEvent(null)}
                          className="mt-4 inline-flex min-h-[40px] items-center rounded-xl bg-[#D87EA7] px-5 py-2 text-sm font-semibold text-white hover:bg-[#C46390]"
                        >
                          Tambah Rubrik Pertama
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {filteredEventGroups.map((group, idx) => {
                        const isRose = group.accent === 'rose';
                        return (
                          <RevealBlock key={group.name} delay={idx * 0.05} y={16}>
                            <InteractiveCard
                              accent={group.accent}
                              className="rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] dark:border-[#274B58] dark:bg-[#18333D]"
                            >
                              <button
                                type="button"
                                onClick={() => openEventPositions(group.name)}
                                className="group flex h-full w-full flex-col justify-between p-5 text-left"
                              >
                                <div>
                                  <div className="flex items-start justify-between gap-3">
                                    <span
                                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl font-serif-display text-lg font-bold text-white shadow-sm transition-transform duration-200 group-hover:scale-105 ${
                                        isRose ? 'bg-[#D87EA7]' : 'bg-[#63BAC9]'
                                      }`}
                                    >
                                      {group.monogram}
                                    </span>
                                    <span className="text-xs font-medium text-[#4C717B] tabular-nums dark:text-[#9FC2CC]">
                                      {group.rubrics.length} jabatan
                                    </span>
                                  </div>

                                  <h3 className="mt-4 text-base font-bold leading-snug text-[#15424E] dark:text-[#EAF6F8]">
                                    {group.displayName}
                                  </h3>
                                  <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[#4C717B] dark:text-[#9FC2CC]">
                                    {group.description}
                                  </p>
                                </div>

                                <div className="mt-5 flex items-center justify-between border-t border-[#CCE5EB]/80 pt-3 text-xs dark:border-[#274B58]">
                                  <span className="text-[#4C717B] tabular-nums dark:text-[#9FC2CC]">
                                    {group.totalIndicators} indikator
                                  </span>
                                  <span
                                    className={`inline-flex items-center gap-1 font-semibold transition-transform duration-200 group-hover:translate-x-1 ${
                                      isRose
                                        ? 'text-[#B84F80] dark:text-[#EC9BC1]'
                                        : 'text-[#287D8D] dark:text-[#7CD0DE]'
                                    }`}
                                  >
                                    Pilih jabatan
                                    <ArrowRight className="h-3.5 w-3.5" />
                                  </span>
                                </div>
                              </button>
                            </InteractiveCard>
                          </RevealBlock>
                        );
                      })}
                    </div>
                  )}

                  {/* Quiet Summary & 3-Step Flow Strip */}
                  <div className="mt-8 grid gap-6 border-t border-[#D9ECF0] pt-6 dark:border-[#23434E] md:grid-cols-12 md:items-center">
                    <div className="grid grid-cols-3 gap-4 md:col-span-5">
                      <div>
                        <CountUpNumber
                          value={eventGroups.length}
                          className="font-mono text-2xl font-bold text-[#15424E] tabular-nums dark:text-[#EAF6F8]"
                        />
                        <p className="mt-0.5 text-xs text-[#4C717B] dark:text-[#9FC2CC]">
                          Jenis kegiatan
                        </p>
                      </div>
                      <div>
                        <CountUpNumber
                          value={stats.totalRubrics}
                          className="font-mono text-2xl font-bold text-[#C46390] tabular-nums dark:text-[#EC9BC1]"
                        />
                        <p className="mt-0.5 text-xs text-[#4C717B] dark:text-[#9FC2CC]">
                          Rubrik jabatan
                        </p>
                      </div>
                      <div>
                        <CountUpNumber
                          value={stats.totalSubmissions}
                          className="font-mono text-2xl font-bold text-[#2E8B9B] tabular-nums dark:text-[#76C7D4]"
                        />
                        <p className="mt-0.5 text-xs text-[#4C717B] dark:text-[#9FC2CC]">
                          Laporan arsip
                        </p>
                      </div>
                    </div>

                    <div className="grid gap-3 text-xs text-[#4C717B] dark:text-[#9FC2CC] sm:grid-cols-3 md:col-span-7">
                      <p>
                        <strong className="font-semibold text-[#15424E] dark:text-[#EAF6F8]">
                          1. Pilih Kegiatan
                        </strong>{' '}
                        — Buka rubrik kegiatan yang tersedia atau tambahkan baru di Kelola Rubrik.
                      </p>
                      <p>
                        <strong className="font-semibold text-[#15424E] dark:text-[#EAF6F8]">
                          2. Pilih Jabatan
                        </strong>{' '}
                        — Tentukan inti atau divisi yang diawasi.
                      </p>
                      <p>
                        <strong className="font-semibold text-[#15424E] dark:text-[#EAF6F8]">
                          3. Nilai & Tanda Tangan
                        </strong>{' '}
                        — Hitung otomatis, tanda tangan digital, dan unduh PDF resmi.
                      </p>
                    </div>
                  </div>
                </motion.div>
              )}

              {/* HALAMAN 2 — PILIHAN JABATAN PANITIA */}
              {view === 'jabatan' && selectedEventGroup && (
                <motion.div
                  key={`view-jabatan-${selectedEventGroup.name}`}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-6"
                >
                  <div>
                    <motion.button
                      whileHover={{ x: -2 }}
                      whileTap={{ scale: 0.97 }}
                      type="button"
                      onClick={() => navigate('beranda')}
                      className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-[#4C717B] transition-colors hover:text-[#15424E] dark:text-[#9FC2CC] dark:hover:text-white"
                    >
                      <ArrowLeft className="h-4 w-4" />
                      Kembali ke Pilihan Jenis Rubrik
                    </motion.button>
                    <h2 className="font-serif-display text-3xl font-bold tracking-tight text-[#15424E] dark:text-[#EAF6F8]">
                      {selectedEventGroup.displayName}
                    </h2>
                    <p className="mt-1.5 text-sm text-[#4C717B] dark:text-[#9FC2CC]">
                      Pilih jabatan atau divisi panitia yang akan dinilai pada kegiatan {selectedEventGroup.name}.
                    </p>
                  </div>

                  {/* Search + Tambah Jabatan */}
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7FA2AD]" />
                      <label htmlFor="search-position" className="sr-only">
                        Cari jabatan atau divisi panitia
                      </label>
                      <input
                        id="search-position"
                        type="search"
                        value={positionSearch}
                        onChange={(e) => setPositionSearch(e.target.value)}
                        placeholder="Cari jabatan atau divisi (mis. Ketua, Acara, Logistik)"
                        className="w-full rounded-xl border border-[#CCE5EB] bg-white py-2.5 pl-11 pr-4 text-sm text-[#15424E] placeholder:text-[#7FA2AD] transition-colors focus:border-[#63BAC9] focus:outline-none focus:ring-2 focus:ring-[#63BAC9]/25 dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#EAF6F8] dark:placeholder:text-[#6B909B]"
                      />
                    </div>
                    <motion.button
                      whileHover={{ y: -1 }}
                      whileTap={{ scale: 0.96 }}
                      type="button"
                      onClick={() => openBuilderForEvent(selectedEventGroup.name)}
                      className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[#D87EA7] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#C46390] whitespace-nowrap shrink-0"
                    >
                      <Plus className="h-4 w-4" />
                      Kelola jabatan
                    </motion.button>
                  </div>

                  {/* Position Filter Tabs */}
                  <div className="flex flex-wrap items-center gap-2">
                    {[
                      { id: 'semua' as const, label: 'Semua' },
                      { id: 'inti' as const, label: 'Pengurus Inti & PJ' },
                      { id: 'divisi' as const, label: 'Divisi' },
                    ].map((tab) => {
                      const active = positionFilter === tab.id;
                      return (
                        <motion.button
                          key={tab.id}
                          whileTap={{ scale: 0.95 }}
                          type="button"
                          onClick={() => setPositionFilter(tab.id)}
                          className={`min-h-[34px] rounded-full px-4 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                            active
                              ? 'bg-[#D87EA7] text-white shadow-sm'
                              : 'border border-[#CCE5EB] bg-white text-[#15424E] hover:border-[#63BAC9] hover:bg-[#EFF9FB] dark:border-[#274B58] dark:bg-[#132830] dark:text-[#CDE4EA] dark:hover:bg-[#18333D]'
                          }`}
                        >
                          {tab.label}
                        </motion.button>
                      );
                    })}
                  </div>

                  {/* Positions Grid */}
                  {filteredPositions.length === 0 ? (
                    <div className="rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] px-6 py-12 text-center dark:border-[#274B58] dark:bg-[#18333D]">
                      <p className="text-base font-semibold text-[#15424E] dark:text-[#EAF6F8]">
                        Tidak ada jabatan atau divisi yang cocok.
                      </p>
                      <p className="mt-1 text-sm text-[#4C717B] dark:text-[#9FC2CC]">
                        Ubah kata kunci pencarian atau pilih filter Semua.
                      </p>
                    </div>
                  ) : (
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {filteredPositions.map((r, idx) => {
                        const accent = idx % 2 === 0 ? 'teal' : 'rose';
                        const isRose = accent === 'rose';
                        const indicatorCount = r.components.reduce(
                          (sum, c) => sum + c.items.length,
                          0,
                        );
                        return (
                          <RevealBlock key={r.id} delay={idx * 0.04} y={14}>
                            <InteractiveCard
                              accent={accent}
                              className="rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] dark:border-[#274B58] dark:bg-[#18333D]"
                            >
                              <button
                                type="button"
                                onClick={() => openFillRubric(r)}
                                className="group flex h-full w-full flex-col justify-between p-5 text-left"
                              >
                                <div>
                                  <div className="flex items-start justify-between gap-3">
                                    <span
                                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl font-serif-display text-lg font-bold text-white shadow-sm transition-transform duration-200 group-hover:scale-105 ${
                                        isRose ? 'bg-[#D87EA7]' : 'bg-[#63BAC9]'
                                      }`}
                                    >
                                      {getPositionMonogram(r.title)}
                                    </span>
                                    <span className="font-mono text-[11px] font-medium text-[#4C717B] dark:text-[#9FC2CC]">
                                      {r.code}
                                    </span>
                                  </div>

                                  <h3 className="mt-4 text-base font-bold leading-snug text-[#15424E] dark:text-[#EAF6F8]">
                                    {r.title}
                                  </h3>
                                  <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[#4C717B] dark:text-[#9FC2CC]">
                                    {r.description || `Rubrik pengawasan kinerja ${r.title}.`}
                                  </p>
                                </div>

                                <div className="mt-5 flex items-center justify-between border-t border-[#CCE5EB]/80 pt-3 text-xs dark:border-[#274B58]">
                                  <span className="text-[#4C717B] tabular-nums dark:text-[#9FC2CC]">
                                    {indicatorCount} indikator · Skala 0–{r.scaleMax}
                                  </span>
                                  <span
                                    className={`inline-flex items-center gap-1 font-semibold transition-transform duration-200 group-hover:translate-x-1 ${
                                      isRose
                                        ? 'text-[#B84F80] dark:text-[#EC9BC1]'
                                        : 'text-[#287D8D] dark:text-[#7CD0DE]'
                                    }`}
                                  >
                                    Mulai nilai
                                    <ArrowRight className="h-3.5 w-3.5" />
                                  </span>
                                </div>
                              </button>
                            </InteractiveCard>
                          </RevealBlock>
                        );
                      })}
                    </div>
                  )}
                </motion.div>
              )}

              {/* HALAMAN 3 — PENGISIAN RUBRIK */}
              {view === 'isi' && selectedRubric && (
                <motion.div
                  key={`view-isi-${selectedRubric.id}`}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                >
                  <RubricFiller
                    key={selectedRubric.id}
                    rubric={selectedRubric}
                    availableRubrics={
                      eventGroups.find((g) => g.name === selectedRubric.category)?.rubrics ??
                      (activeRubrics.length > 0 ? activeRubrics : rubrics)
                    }
                    user={user}
                    isAdmin={Boolean(adminUser)}
                    onSelectRubric={(r) => setSelectedRubric(r)}
                    onBack={() => {
                      if (selectedRubric.category && eventGroups.some((g) => g.name === selectedRubric.category)) {
                        openEventPositions(selectedRubric.category);
                      } else {
                        navigate('beranda');
                      }
                    }}
                    onRequireSignIn={handleSignIn}
                    onSaved={handleSubmissionSaved}
                  />
                </motion.div>
              )}

              {view === 'isi' && !selectedRubric && (
                <div className="py-12 text-center">
                  <p className="text-base font-semibold text-[#15424E] dark:text-[#EAF6F8]">
                    Pilih jenis kegiatan dan jabatan terlebih dahulu untuk mengisi rubrik.
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate('beranda')}
                    className="mt-4 inline-flex min-h-[40px] items-center rounded-xl bg-[#D87EA7] px-5 py-2 text-sm font-semibold text-white hover:bg-[#C46390]"
                  >
                    Kembali ke Jenis Rubrik
                  </button>
                </div>
              )}

              {/* LOGIN ADMIN */}
              {view === 'admin-login' && (
                <motion.div
                  key="view-admin-login"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                >
                  <AdminLoginView
                    reason={
                      pendingAdminView === 'kelola'
                        ? 'Masuk dengan username dan password admin untuk membuka Kelola Rubrik.'
                        : pendingAdminView === 'arsip'
                          ? 'Masuk dengan username dan password admin untuk membuka Arsip Laporan dan membuat Link Kolaborasi.'
                          : undefined
                    }
                    onSuccess={(admin) => handleAdminLoginSuccess(admin)}
                    onCancel={() => {
                      setPendingAdminView(null);
                      navigate('beranda');
                    }}
                  />
                </motion.div>
              )}

              {/* ARSIP LAPORAN */}
              {view === 'arsip' && (
                <motion.div
                  key="view-arsip"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                >
                  <ArchiveList
                    isAdmin={Boolean(adminUser)}
                    rubrics={rubrics}
                    onRequireAdminLogin={() => openAdminLogin('arsip')}
                    onOpenReport={(detail) => {
                      setActiveReport(detail);
                      setView('laporan');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    onStartNew={() => navigate('beranda')}
                  />
                </motion.div>
              )}

              {/* DETAIL LAPORAN / PREVIEW PDF */}
              {view === 'laporan' && activeReport && (
                <motion.div
                  key={`view-laporan-${activeReport.id}`}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                >
                  <SubmissionReportView
                    submission={activeReport}
                    onBack={() => navigate(adminUser ? 'arsip' : 'beranda')}
                    backLabel={adminUser ? 'Kembali ke Arsip' : 'Kembali ke Beranda'}
                    isAdmin={Boolean(adminUser)}
                    canDelete={Boolean(adminUser)}
                    onDelete={handleDeleteSubmission}
                    onUpdated={(next) => {
                      setActiveReport(next);
                      showToast('Laporan diperbarui.');
                    }}
                  />
                </motion.div>
              )}

              {/* KOLABORASI PENGAWAS TAMBAHAN */}
              {view === 'kolaborasi' && collabToken && (
                <motion.div
                  key={`view-kolaborasi-${collabToken}`}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                >
                  <CollabFillView
                    token={collabToken}
                    user={user}
                    authReady={authReady}
                    onRequireSignIn={handleSignIn}
                    onGoHome={() => navigate('beranda')}
                  />
                </motion.div>
              )}

              {/* KELOLA RUBRIK */}
              {view === 'kelola' && (
                <motion.div
                  key="view-kelola"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                >
                  <RubricBuilder
                    rubrics={rubrics}
                    initialEventName={builderInitialEvent}
                    isAdmin={Boolean(adminUser)}
                    onRequireAdminLogin={() => openAdminLogin('kelola')}
                    onRubricsChanged={loadRubricsAndStats}
                    onFillRubric={openFillRubric}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </main>

        {/* Clean Minimal Footer */}
        <footer className="no-print relative z-10 border-t border-[#D3E9EE] bg-white/75 backdrop-blur-sm dark:border-[#1E3B45] dark:bg-[#0B191E]/85">
          <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-5 text-xs text-[#4C717B] dark:text-[#8FB4BF] sm:flex-row sm:px-6 lg:px-8">
            <span>HMPGSD XIII Kampus Tasikmalaya · PantauRubrik</span>
            <span>Penilaian otomatis, tanda tangan digital, dan arsip PDF resmi.</span>
          </div>
        </footer>

        {/* Toast Feedback */}
        <AnimatePresence>
          {toast && (
            <motion.div
              role="status"
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.96 }}
              transition={{ duration: 0.2 }}
              className={`no-print fixed bottom-20 right-4 z-50 max-w-sm rounded-xl border px-4 py-3 text-sm font-medium shadow-lg lg:bottom-6 ${
                toast.tone === 'error'
                  ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200'
                  : 'border-[#CCE5EB] bg-white text-[#15424E] dark:border-[#274B58] dark:bg-[#18333D] dark:text-[#EAF6F8]'
              }`}
            >
              {toast.message}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
