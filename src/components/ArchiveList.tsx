import { useEffect, useState } from 'react';
import {
  Download,
  Eye,
  FileSearch,
  Loader2,
  Paperclip,
  Search,
  LogIn,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatDateId, formatScore } from '../lib/scoring.ts';
import { downloadSubmissionPdf } from '../lib/pdfExport.ts';
import type {
  AuthUserProfile,
  Rubric,
  SubmissionDetail,
  SubmissionSummary,
} from '../lib/types.ts';

interface ArchiveListProps {
  user: AuthUserProfile | null;
  rubrics: Rubric[];
  onSignIn: () => Promise<void>;
  onOpenReport: (submission: SubmissionDetail) => void;
  onStartNew: () => void;
}

export function ArchiveList({
  user,
  rubrics,
  onSignIn,
  onOpenReport,
  onStartNew,
}: ArchiveListProps) {
  const [items, setItems] = useState<SubmissionSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [rubricFilter, setRubricFilter] = useState<string>('all');
  const [openingId, setOpeningId] = useState<number | null>(null);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);

  useEffect(() => {
    if (!user) {
      setItems([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams();
        if (search.trim()) params.set('q', search.trim());
        if (rubricFilter !== 'all') params.set('rubricId', rubricFilter);
        const query = params.toString();
        const res = await authFetch(`/api/submissions${query ? `?${query}` : ''}`);
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Gagal memuat arsip laporan.');
        }
        if (!cancelled) {
          setItems(data.submissions || []);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Gagal memuat arsip laporan.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [user, search, rubricFilter]);

  const fetchDetail = async (id: number): Promise<SubmissionDetail> => {
    const res = await authFetch(`/api/submissions/${id}`);
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Gagal memuat detail laporan.');
    }
    return data.submission;
  };

  const handleOpen = async (id: number) => {
    setOpeningId(id);
    setError('');
    try {
      const detail = await fetchDetail(id);
      onOpenReport(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuka laporan.');
    } finally {
      setOpeningId(null);
    }
  };

  const handlePdf = async (id: number) => {
    setDownloadingId(id);
    setError('');
    try {
      const detail = await fetchDetail(id);
      await downloadSubmissionPdf(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunduh PDF.');
    } finally {
      setDownloadingId(null);
    }
  };

  if (!user) {
    return (
      <div className="mx-auto max-w-xl rounded-xl border border-[#E6DDD8] bg-white px-6 py-12 text-center dark:border-[#31262A] dark:bg-[#1A1416]">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#FEF2F2] text-[#B91C1C] dark:bg-[#2D1416] dark:text-[#F87171]">
          <FileSearch className="h-6 w-6" />
        </div>
        <h1 className="mt-4 text-xl font-bold text-[#1B1314] dark:text-[#F5F1EE]">
          Masuk untuk Melihat Arsip Laporan
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#625655] dark:text-[#B6A9A6]">
          Hasil pengawasan yang telah Anda isi dan tanda tangani disimpan dengan aman di database. Masuk dengan akun Google untuk mencari, membuka, atau mengunduh ulang PDF laporan.
        </p>
        <button
          type="button"
          onClick={() => void onSignIn()}
          className="mt-6 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#B91C1C] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#8E1515] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C]"
        >
          <LogIn className="h-4 w-4" />
          Masuk dengan Google
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#1B1314] dark:text-[#F5F1EE] sm:text-3xl">
            Arsip Hasil Pengawasan
          </h1>
          <p className="mt-1 text-sm text-[#625655] dark:text-[#B6A9A6]">
            {user.role === 'admin'
              ? 'Menampilkan seluruh hasil pengawasan dari semua pengawas.'
              : 'Menampilkan seluruh hasil pengawasan yang Anda kirimkan.'}
          </p>
        </div>
        <button
          type="button"
          onClick={onStartNew}
          className="inline-flex min-h-[40px] items-center justify-center rounded-lg bg-[#B91C1C] px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#8E1515] whitespace-nowrap shrink-0 dark:bg-[#DC2626] dark:hover:bg-[#B91C1C]"
        >
          Isi Rubrik Baru
        </button>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A7D7B] dark:text-[#9C8D8A]" />
          <label htmlFor="archive-search" className="sr-only">
            Cari arsip berdasarkan nama, NIM, kegiatan, atau kode laporan
          </label>
          <input
            id="archive-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama pengawas, NIM, kepanitiaan, atau kode laporan..."
            className="w-full rounded-lg border border-[#E6DDD8] bg-white py-2.5 pl-10 pr-4 text-sm text-[#1B1314] placeholder:text-[#9B8C8A] focus:border-[#B91C1C] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/15 dark:border-[#31262A] dark:bg-[#1A1416] dark:text-[#F5F1EE] dark:placeholder:text-[#7D6E6B] dark:focus:border-[#E5B53B] dark:focus:ring-[#E5B53B]/20"
          />
        </div>
        <div className="sm:w-64">
          <label htmlFor="archive-rubric-filter" className="sr-only">
            Filter jenis rubrik
          </label>
          <select
            id="archive-rubric-filter"
            value={rubricFilter}
            onChange={(e) => setRubricFilter(e.target.value)}
            className="w-full rounded-lg border border-[#E6DDD8] bg-white px-3.5 py-2.5 text-sm text-[#1B1314] focus:border-[#B91C1C] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/15 dark:border-[#31262A] dark:bg-[#1A1416] dark:text-[#F5F1EE] dark:focus:border-[#E5B53B]"
          >
            <option value="all">Semua Jenis Rubrik</option>
            {rubrics.map((r) => (
              <option key={r.id} value={String(r.id)}>
                {r.code} — {r.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-[#B91C1C] dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-3 rounded-xl border border-[#E6DDD8] bg-white p-5 dark:border-[#31262A] dark:bg-[#1A1416]">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-14 animate-pulse rounded-lg bg-[#EFE7E3] dark:bg-[#2A2023]" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-[#E6DDD8] bg-white px-6 py-12 text-center dark:border-[#31262A] dark:bg-[#1A1416]">
          <p className="text-base font-semibold text-[#1B1314] dark:text-[#F5F1EE]">
            {search.trim() || rubricFilter !== 'all'
              ? 'Tidak ada laporan yang sesuai dengan pencarian.'
              : 'Belum ada hasil pengawasan yang diarsipkan.'}
          </p>
          <p className="mt-1 text-sm text-[#625655] dark:text-[#B6A9A6]">
            {search.trim() || rubricFilter !== 'all'
              ? 'Coba ubah kata kunci atau pilih filter semua rubrik.'
              : 'Mulai dengan memilih rubrik dan mengisi penilaian pertama Anda.'}
          </p>
          {!search.trim() && rubricFilter === 'all' && (
            <button
              type="button"
              onClick={onStartNew}
              className="mt-5 inline-flex min-h-[40px] items-center rounded-lg bg-[#B91C1C] px-5 py-2 text-sm font-semibold text-white hover:bg-[#8E1515]"
            >
              Mulai Isi Rubrik
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-[#E6DDD8] bg-white dark:border-[#31262A] dark:bg-[#1A1416]">
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-[#E6DDD8] bg-[#FAF7F5] text-xs font-semibold text-[#625655] dark:border-[#31262A] dark:bg-[#140F11] dark:text-[#B6A9A6]">
                <tr>
                  <th className="px-5 py-3">Kode & Tanggal</th>
                  <th className="px-5 py-3">Pengawas</th>
                  <th className="px-5 py-3">Rubrik & Kepanitiaan</th>
                  <th className="px-5 py-3 text-right">Nilai Akhir</th>
                  <th className="px-5 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE7E3] dark:divide-[#2A2023]">
                {items.map((item) => (
                  <tr
                    key={item.id}
                    className="transition-colors hover:bg-[#FAF7F5] dark:hover:bg-[#221A1D]"
                  >
                    <td className="px-5 py-3.5">
                      <p className="font-mono text-xs font-semibold text-[#B91C1C] tabular-nums dark:text-[#E5B53B]">
                        {item.submissionCode}
                      </p>
                      <p className="mt-0.5 text-xs text-[#625655] dark:text-[#B6A9A6]">
                        {formatDateId(item.assessmentDate)}
                      </p>
                    </td>
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-[#1B1314] dark:text-[#F5F1EE]">
                        {item.assessorName}
                      </p>
                      <p className="mt-0.5 font-mono text-xs text-[#625655] tabular-nums dark:text-[#B6A9A6]">
                        {item.assessorNim}
                      </p>
                    </td>
                    <td className="px-5 py-3.5">
                      <p className="font-medium text-[#1B1314] dark:text-[#F5F1EE]">
                        {item.committeeName || '-'}
                      </p>
                      <p className="mt-0.5 text-xs text-[#625655] dark:text-[#B6A9A6]">
                        {item.rubricCode} · {item.attachmentCount > 0 && (
                          <span className="inline-flex items-center gap-0.5">
                            <Paperclip className="h-3 w-3" />
                            {item.attachmentCount} file ·{' '}
                          </span>
                        )}
                        {item.passed ? 'Memenuhi standar' : 'Perlu tindak lanjut'}
                      </p>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <p className="font-mono text-base font-bold text-[#1B1314] tabular-nums dark:text-[#F5F1EE]">
                        {formatScore(item.finalScore)}
                      </p>
                      <p className="text-xs text-[#625655] dark:text-[#B6A9A6]">
                        {item.gradeLetter} · {item.gradeLabel}
                      </p>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleOpen(item.id)}
                          disabled={openingId === item.id}
                          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[#E6DDD8] bg-white px-3 py-1.5 text-xs font-medium text-[#1B1314] hover:bg-[#FAF7F5] dark:border-[#31262A] dark:bg-[#1E171A] dark:text-[#F5F1EE] dark:hover:bg-[#2A2023]"
                        >
                          {openingId === item.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                          Lihat
                        </button>
                        <button
                          type="button"
                          onClick={() => void handlePdf(item.id)}
                          disabled={downloadingId === item.id}
                          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md bg-[#FEF2F2] px-3 py-1.5 text-xs font-semibold text-[#B91C1C] hover:bg-[#FEE2E2] dark:bg-[#2D1416] dark:text-[#E5B53B] dark:hover:bg-[#3A1B1E]"
                        >
                          {downloadingId === item.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Download className="h-3.5 w-3.5" />
                          )}
                          PDF
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Card List */}
          <div className="divide-y divide-[#EFE7E3] dark:divide-[#2A2023] md:hidden">
            {items.map((item) => (
              <div key={item.id} className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono text-xs font-semibold text-[#B91C1C] dark:text-[#E5B53B]">
                      {item.submissionCode}
                    </p>
                    <p className="mt-0.5 truncate text-sm font-bold text-[#1B1314] dark:text-[#F5F1EE]">
                      {item.committeeName || item.rubricTitle}
                    </p>
                    <p className="mt-0.5 text-xs text-[#625655] dark:text-[#B6A9A6]">
                      {item.assessorName} · {item.assessorNim}
                    </p>
                    <p className="mt-0.5 text-xs text-[#625655] dark:text-[#B6A9A6]">
                      {item.rubricCode} · {formatDateId(item.assessmentDate)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-mono text-lg font-bold text-[#1B1314] tabular-nums dark:text-[#F5F1EE]">
                      {formatScore(item.finalScore)}
                    </p>
                    <p className="text-xs text-[#625655] dark:text-[#B6A9A6]">
                      {item.gradeLetter}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleOpen(item.id)}
                    className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#E6DDD8] bg-white px-3 py-2 text-xs font-semibold text-[#1B1314] dark:border-[#31262A] dark:bg-[#1E171A] dark:text-[#F5F1EE]"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Lihat Laporan
                  </button>
                  <button
                    type="button"
                    onClick={() => void handlePdf(item.id)}
                    className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#B91C1C] px-3 py-2 text-xs font-semibold text-white dark:bg-[#DC2626]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Unduh PDF
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
