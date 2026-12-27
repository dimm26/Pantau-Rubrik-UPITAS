import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  Download,
  Eye,
  FileSearch,
  Loader2,
  LogIn,
  Paperclip,
  Search,
} from 'lucide-react';
import { adminFetch } from '../lib/adminClient.ts';
import { formatDateId, formatScore } from '../lib/scoring.ts';
import { downloadSubmissionPdf } from '../lib/pdfExport.ts';
import type {
  Rubric,
  SubmissionDetail,
  SubmissionSummary,
  SupervisorRecap,
} from '../lib/types.ts';

interface ArchiveListProps {
  isAdmin: boolean;
  rubrics: Rubric[];
  onRequireAdminLogin: () => void;
  onOpenReport: (submission: SubmissionDetail) => void;
  onStartNew: () => void;
}

export function ArchiveList({
  isAdmin,
  rubrics,
  onRequireAdminLogin,
  onOpenReport,
  onStartNew,
}: ArchiveListProps) {
  const [items, setItems] = useState<SubmissionSummary[]>([]);
  const [recaps, setRecaps] = useState<SupervisorRecap[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [rubricFilter, setRubricFilter] = useState<string>('all');
  const [openingId, setOpeningId] = useState<number | null>(null);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);

  useEffect(() => {
    if (!isAdmin) {
      setItems([]);
      setRecaps([]);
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

        const recapParams = new URLSearchParams();
        if (rubricFilter !== 'all') recapParams.set('rubricId', rubricFilter);
        const recapQuery = recapParams.toString();

        const [res, recapRes] = await Promise.all([
          adminFetch(`/api/submissions${query ? `?${query}` : ''}`),
          adminFetch(`/api/submissions/recap${recapQuery ? `?${recapQuery}` : ''}`),
        ]);
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Gagal memuat arsip laporan.');
        }
        const recapData = recapRes.ok ? await recapRes.json() : { recaps: [] };
        if (!cancelled) {
          setItems(data.submissions || []);
          setRecaps(Array.isArray(recapData.recaps) ? recapData.recaps : []);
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
  }, [isAdmin, search, rubricFilter]);

  const fetchDetail = async (id: number): Promise<SubmissionDetail> => {
    const res = await adminFetch(`/api/submissions/${id}`);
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

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] px-6 py-12 text-center dark:border-[#274B58] dark:bg-[#18333D]">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#63BAC9] text-white shadow-sm">
          <FileSearch className="h-6 w-6" />
        </div>
        <h1 className="mt-4 font-serif-display text-2xl font-bold text-[#15424E] dark:text-[#EAF6F8]">
          Login Admin Diperlukan
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#4C717B] dark:text-[#9FC2CC]">
          Arsip laporan dan pembuatan link kolaborasi hanya dapat diakses oleh admin menggunakan username dan password admin.
        </p>
        <motion.button
          whileHover={{ y: -1 }}
          whileTap={{ scale: 0.96 }}
          type="button"
          onClick={onRequireAdminLogin}
          className="mt-6 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#D87EA7] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#C46390]"
        >
          <LogIn className="h-4 w-4" />
          Login Admin
        </motion.button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-serif-display text-3xl font-bold tracking-tight text-[#15424E] dark:text-[#EAF6F8]">
            Arsip Hasil Pengawasan
          </h1>
          <p className="mt-1.5 text-sm text-[#4C717B] dark:text-[#9FC2CC]">
            Menampilkan seluruh hasil pengawasan dari semua pengawas HMPGSD XIII.
          </p>
        </div>
        <motion.button
          whileHover={{ y: -1 }}
          whileTap={{ scale: 0.96 }}
          type="button"
          onClick={onStartNew}
          className="inline-flex min-h-[42px] items-center justify-center rounded-xl bg-[#D87EA7] px-5 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#C46390] whitespace-nowrap shrink-0"
        >
          Isi Rubrik Baru
        </motion.button>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7FA2AD]" />
          <label htmlFor="archive-search" className="sr-only">
            Cari arsip berdasarkan nama, NIM, kegiatan, atau kode laporan
          </label>
          <input
            id="archive-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama pengawas, NIM, kegiatan, atau kode laporan..."
            className="w-full rounded-xl border border-[#CCE5EB] bg-white py-2.5 pl-11 pr-4 text-sm text-[#15424E] placeholder:text-[#7FA2AD] transition-colors focus:border-[#63BAC9] focus:outline-none focus:ring-2 focus:ring-[#63BAC9]/25 dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#EAF6F8] dark:placeholder:text-[#6B909B]"
          />
        </div>
        <div className="sm:w-72">
          <label htmlFor="archive-rubric-filter" className="sr-only">
            Filter jenis rubrik
          </label>
          <select
            id="archive-rubric-filter"
            value={rubricFilter}
            onChange={(e) => setRubricFilter(e.target.value)}
            className="w-full rounded-xl border border-[#CCE5EB] bg-white px-3.5 py-2.5 text-sm text-[#15424E] focus:border-[#63BAC9] focus:outline-none focus:ring-2 focus:ring-[#63BAC9]/25 dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#EAF6F8]"
          >
            <option value="all">Semua Kegiatan & Jabatan</option>
            {rubrics.map((r) => (
              <option key={r.id} value={String(r.id)}>
                {r.category} — {r.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-200">
          {error}
        </div>
      )}

      {!loading && recaps.length > 0 && (
        <section
          aria-labelledby="recap-heading"
          className="rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] p-5 dark:border-[#274B58] dark:bg-[#18333D]"
        >
          <div className="mb-4 flex flex-col justify-between gap-1 sm:flex-row sm:items-end">
            <div>
              <h2
                id="recap-heading"
                className="font-serif-display text-xl font-bold text-[#15424E] dark:text-[#EAF6F8]"
              >
                Rekap Nilai Akhir (Rata-Rata Pengawas)
              </h2>
              <p className="text-xs text-[#4C717B] dark:text-[#9FC2CC]">
                Dihitung otomatis dengan rumus PDF: Σ Nilai dari setiap pengawas ÷ Σ Pengawas. Klik kartu untuk memfilter arsip.
              </p>
            </div>
            {rubricFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setRubricFilter('all')}
                className="self-start text-xs font-semibold text-[#287D8D] underline underline-offset-2 hover:text-[#15424E] sm:self-auto dark:text-[#7CD0DE]"
              >
                Tampilkan semua jabatan
              </button>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {recaps.map((recap, idx) => {
              const isSelected = rubricFilter === String(recap.rubricId);
              const accentClass = idx % 2 === 0 ? 'bg-[#63BAC9]' : 'bg-[#D87EA7]';
              return (
                <button
                  key={`${recap.rubricId}-${recap.committeeName}`}
                  type="button"
                  onClick={() =>
                    setRubricFilter(isSelected ? 'all' : String(recap.rubricId))
                  }
                  className={`group overflow-hidden rounded-xl border text-left transition-all hover:-translate-y-0.5 hover:shadow-sm ${
                    isSelected
                      ? 'border-[#D87EA7] bg-white ring-2 ring-[#D87EA7]/25 dark:border-[#D87EA7] dark:bg-[#0F2026]'
                      : 'border-[#CCE5EB] bg-white dark:border-[#274B58] dark:bg-[#0F2026]'
                  }`}
                >
                  <div className={`h-1 w-full ${accentClass}`} aria-hidden="true" />
                  <div className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono text-[11px] font-semibold text-[#287D8D] dark:text-[#7CD0DE]">
                          {recap.rubricCode} · {recap.supervisorCount} pengawas
                        </p>
                        <h3 className="mt-0.5 truncate text-sm font-bold text-[#15424E] dark:text-[#EAF6F8]">
                          {recap.rubricTitle}
                        </h3>
                        <p className="truncate text-xs text-[#4C717B] dark:text-[#9FC2CC]">
                          {recap.committeeName}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-mono text-2xl font-bold leading-none text-[#15424E] tabular-nums dark:text-[#EAF6F8]">
                          {formatScore(recap.averageScore)}
                        </p>
                        <p className="mt-1 text-xs font-semibold text-[#C46390] dark:text-[#E69EC0]">
                          {recap.gradeLetter} · {recap.gradeLabel}
                        </p>
                      </div>
                    </div>
                    <p className="mt-3 rounded-lg bg-[#EFF9FB] px-2.5 py-1.5 font-mono text-[11px] text-[#4C717B] tabular-nums dark:bg-[#18333D] dark:text-[#9FC2CC]">
                      {recap.formulaText}
                    </p>
                    {recap.entries.length > 0 && (
                      <p className="mt-2 line-clamp-2 text-[11px] text-[#4C717B] dark:text-[#9FC2CC]">
                        {recap.entries
                          .map((e) => `${e.assessorName}: ${formatScore(e.finalScore)}`)
                          .join(' · ')}
                      </p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {loading ? (
        <div className="space-y-3 rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] p-5 dark:border-[#274B58] dark:bg-[#18333D]">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-14 animate-pulse rounded-xl bg-[#D9ECF0] dark:bg-[#0F2026]" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] px-6 py-12 text-center dark:border-[#274B58] dark:bg-[#18333D]">
          <p className="text-base font-semibold text-[#15424E] dark:text-[#EAF6F8]">
            {search.trim() || rubricFilter !== 'all'
              ? 'Tidak ada laporan yang sesuai dengan pencarian.'
              : 'Belum ada hasil pengawasan yang diarsipkan.'}
          </p>
          <p className="mt-1 text-sm text-[#4C717B] dark:text-[#9FC2CC]">
            {search.trim() || rubricFilter !== 'all'
              ? 'Coba ubah kata kunci atau pilih filter semua rubrik.'
              : 'Mulai dengan memilih kegiatan, jabatan panitia, lalu isi penilaian pertama Anda.'}
          </p>
          {!search.trim() && rubricFilter === 'all' && (
            <motion.button
              whileTap={{ scale: 0.96 }}
              type="button"
              onClick={onStartNew}
              className="mt-5 inline-flex min-h-[40px] items-center rounded-xl bg-[#D87EA7] px-5 py-2 text-sm font-semibold text-white hover:bg-[#C46390]"
            >
              Mulai Isi Rubrik
            </motion.button>
          )}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[#CCE5EB] bg-white dark:border-[#274B58] dark:bg-[#132830]">
          <div className="h-1 w-full bg-gradient-to-r from-[#63BAC9] to-[#D87EA7]" aria-hidden="true" />
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-[#D9ECF0] bg-[#EFF9FB] text-xs font-semibold text-[#4C717B] dark:border-[#23434E] dark:bg-[#18333D] dark:text-[#9FC2CC]">
                <tr>
                  <th className="px-5 py-3">Kode & Tanggal</th>
                  <th className="px-5 py-3">Pengawas</th>
                  <th className="px-5 py-3">Kegiatan & Jabatan</th>
                  <th className="px-5 py-3 text-right">Nilai Akhir</th>
                  <th className="px-5 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D9ECF0] dark:divide-[#23434E]">
                {items.map((item) => (
                  <tr
                    key={item.id}
                    className="transition-colors hover:bg-[#EFF9FB]/70 dark:hover:bg-[#18333D]/70"
                  >
                    <td className="px-5 py-3.5">
                      <p className="font-mono text-xs font-semibold text-[#287D8D] tabular-nums dark:text-[#7CD0DE]">
                        {item.submissionCode}
                      </p>
                      <p className="mt-0.5 text-xs text-[#4C717B] dark:text-[#9FC2CC]">
                        {formatDateId(item.assessmentDate)}
                      </p>
                    </td>
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-[#15424E] dark:text-[#EAF6F8]">
                        {item.assessorName}
                      </p>
                      <p className="mt-0.5 font-mono text-xs text-[#4C717B] tabular-nums dark:text-[#9FC2CC]">
                        {item.assessorNim}
                      </p>
                    </td>
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-[#15424E] dark:text-[#EAF6F8]">
                        {item.rubricTitle}
                      </p>
                      <p className="mt-0.5 text-xs text-[#4C717B] dark:text-[#9FC2CC]">
                        {item.committeeName || item.rubricCode}
                        {item.supervisorCount && item.supervisorCount > 1 && (
                          <span className="ml-1.5 font-semibold text-[#287D8D] dark:text-[#7CD0DE]">
                            · {item.supervisorCount} pengawas
                          </span>
                        )}
                        {item.attachmentCount > 0 && (
                          <span className="ml-1.5 inline-flex items-center gap-0.5">
                            · <Paperclip className="h-3 w-3" />
                            {item.attachmentCount} file
                          </span>
                        )}
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        {item.passed ? 'Memenuhi standar' : 'Perlu tindak lanjut'}
                      </p>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <p className="font-mono text-base font-bold text-[#15424E] tabular-nums dark:text-[#EAF6F8]">
                        {formatScore(item.finalScore)}
                      </p>
                      <p className="text-xs text-[#4C717B] dark:text-[#9FC2CC]">
                        {item.gradeLetter} · {item.gradeLabel}
                      </p>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <motion.button
                          whileTap={{ scale: 0.95 }}
                          type="button"
                          onClick={() => void handleOpen(item.id)}
                          disabled={openingId === item.id}
                          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-[#CCE5EB] bg-white px-3 py-1.5 text-xs font-medium text-[#15424E] hover:bg-[#EFF9FB] dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#EAF6F8] dark:hover:bg-[#18333D]"
                        >
                          {openingId === item.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                          Lihat
                        </motion.button>
                        <motion.button
                          whileTap={{ scale: 0.95 }}
                          type="button"
                          onClick={() => void handlePdf(item.id)}
                          disabled={downloadingId === item.id}
                          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl bg-[#D87EA7] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#C46390]"
                        >
                          {downloadingId === item.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Download className="h-3.5 w-3.5" />
                          )}
                          PDF
                        </motion.button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Card List */}
          <div className="divide-y divide-[#D9ECF0] dark:divide-[#23434E] md:hidden">
            {items.map((item) => (
              <div key={item.id} className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono text-xs font-semibold text-[#287D8D] dark:text-[#7CD0DE]">
                      {item.submissionCode}
                    </p>
                    <p className="mt-0.5 truncate text-sm font-bold text-[#15424E] dark:text-[#EAF6F8]">
                      {item.rubricTitle}
                    </p>
                    <p className="mt-0.5 text-xs text-[#4C717B] dark:text-[#9FC2CC]">
                      {item.committeeName || item.rubricCode} · {formatDateId(item.assessmentDate)}
                    </p>
                    <p className="mt-0.5 text-xs text-[#4C717B] dark:text-[#9FC2CC]">
                      {item.assessorName} · {item.assessorNim}
                      {item.supervisorCount && item.supervisorCount > 1 && (
                        <span className="ml-1.5 font-semibold text-[#287D8D] dark:text-[#7CD0DE]">
                          · {item.supervisorCount} pengawas
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-mono text-lg font-bold text-[#15424E] tabular-nums dark:text-[#EAF6F8]">
                      {formatScore(item.finalScore)}
                    </p>
                    <p className="text-xs text-[#4C717B] dark:text-[#9FC2CC]">
                      {item.gradeLetter}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleOpen(item.id)}
                    className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#CCE5EB] bg-white px-3 py-2 text-xs font-semibold text-[#15424E] dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#EAF6F8]"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Lihat Laporan
                  </button>
                  <button
                    type="button"
                    onClick={() => void handlePdf(item.id)}
                    className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#D87EA7] px-3 py-2 text-xs font-semibold text-white hover:bg-[#C46390]"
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
