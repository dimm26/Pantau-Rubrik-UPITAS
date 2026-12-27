import { useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Link2,
  Printer,
  RefreshCw,
  ShieldOff,
  Trash2,
} from 'lucide-react';
import { adminFetch } from '../lib/adminClient.ts';
import { formatDateId, formatScore, getItemScoreValue } from '../lib/scoring.ts';
import {
  downloadSubmissionPdf,
  formatDayDateId,
  formatGradeLegendLines,
} from '../lib/pdfExport.ts';
import { formatBytes } from '../lib/fileUtils.ts';
import type { CollabStatus, RubricItem, SubmissionDetail } from '../lib/types.ts';

interface SubmissionReportViewProps {
  submission: SubmissionDetail;
  onBack: () => void;
  backLabel?: string;
  isAdmin?: boolean;
  onDelete?: (id: number) => Promise<void>;
  onUpdated?: (submission: SubmissionDetail) => void;
  canDelete?: boolean;
}

function detectScaleCols(items: RubricItem[]): number[] | null {
  if (items.length === 0) return [1, 2, 3, 4];
  if (
    items.every(
      (it) => it.inputType === 'scale_1_4' || (it.minScore >= 0 && it.minScore <= 1 && it.maxScore === 4),
    )
  ) {
    return [1, 2, 3, 4];
  }
  if (
    items.every(
      (it) => it.inputType === 'scale_1_5' || (it.minScore >= 0 && it.minScore <= 1 && it.maxScore === 5),
    )
  ) {
    return [1, 2, 3, 4, 5];
  }
  return null;
}

export function SubmissionReportView({
  submission,
  onBack,
  backLabel,
  isAdmin = false,
  onDelete,
  onUpdated,
  canDelete = false,
}: SubmissionReportViewProps) {
  const [exporting, setExporting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  const [collabOpen, setCollabOpen] = useState(false);
  const [collabBusy, setCollabBusy] = useState(false);
  const [collabLink, setCollabLink] = useState('');
  const [collabStatus, setCollabStatus] = useState<CollabStatus | null>(
    submission.collabStatus ?? null,
  );
  const [copied, setCopied] = useState(false);
  const [removingEntryId, setRemovingEntryId] = useState<string | null>(null);

  const canManage = isAdmin && Boolean(submission.canManage);

  const handleRefresh = async () => {
    setError('');
    setRefreshing(true);
    try {
      const res = await adminFetch(`/api/submissions/${submission.id}`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal memuat ulang laporan.');
      }
      const next: SubmissionDetail = data.submission;
      setCollabStatus(next.collabStatus ?? null);
      onUpdated?.(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat ulang laporan.');
    } finally {
      setRefreshing(false);
    }
  };

  const handleGenerateCollabLink = async () => {
    setError('');
    setCollabBusy(true);
    setCopied(false);
    try {
      const res = await adminFetch(`/api/submissions/${submission.id}/collab`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal membuat link kolaborasi.');
      }
      const url = `${window.location.origin}/?kolaborasi=${encodeURIComponent(data.token)}`;
      setCollabLink(url);
      setCollabStatus(data.collabStatus);
      setCollabOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat link kolaborasi.');
    } finally {
      setCollabBusy(false);
    }
  };

  const handleDisableCollab = async () => {
    setError('');
    setCollabBusy(true);
    try {
      const res = await adminFetch(`/api/submissions/${submission.id}/collab`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menonaktifkan link kolaborasi.');
      }
      setCollabLink('');
      setCollabStatus(data.collabStatus);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menonaktifkan link kolaborasi.');
    } finally {
      setCollabBusy(false);
    }
  };

  const handleCopyLink = async () => {
    if (!collabLink) return;
    try {
      await navigator.clipboard.writeText(collabLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setError('Gagal menyalin otomatis. Silakan pilih dan salin tautan secara manual.');
    }
  };

  const handleRemoveEntry = async (entryId: string) => {
    setError('');
    setRemovingEntryId(entryId);
    try {
      const res = await adminFetch(
        `/api/submissions/${submission.id}/collab/entries/${encodeURIComponent(entryId)}`,
        { method: 'DELETE' },
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menghapus nilai pengawas tambahan.');
      }
      const next: SubmissionDetail = data.submission;
      setCollabStatus(next.collabStatus ?? null);
      onUpdated?.(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus nilai pengawas tambahan.');
    } finally {
      setRemovingEntryId(null);
    }
  };

  const handleDownloadPdf = async () => {
    setError('');
    setExporting(true);
    try {
      await downloadSubmissionPdf(submission);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat file PDF.');
    } finally {
      setExporting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!onDelete) return;
    setDeleting(true);
    setError('');
    try {
      await onDelete(submission.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus laporan.');
      setDeleting(false);
    }
  };

  const rubric = submission.rubricSnapshot;
  const components = rubric.components ?? [];
  const allItems = components.flatMap((c) => c.items ?? []);
  const scaleCols = detectScaleCols(allItems);
  const showCompHeaders = components.length > 1;
  const rawMax = allItems.reduce((acc, it) => acc + (it.maxScore > 0 ? it.maxScore : 1), 0);
  const legendLines = formatGradeLegendLines(rubric.gradeThresholds, rubric.scaleMax);
  const committeeClean = submission.committeeName.trim().toUpperCase();
  const activityLine = committeeClean
    ? committeeClean.startsWith('KEPENGAWASAN')
      ? committeeClean
      : `KEPENGAWASAN ${committeeClean}`
    : 'KEPENGAWASAN KEGIATAN KEPANITIAAN';

  const imageAtts = submission.attachments.filter((a) => a.mimeType.startsWith('image/'));
  const otherAtts = submission.attachments.filter((a) => !a.mimeType.startsWith('image/'));
  const totalCols = scaleCols ? 2 + scaleCols.length + 2 : 5;

  let runningNumber = 0;

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#CCE5EB] bg-white px-4 py-2 text-sm font-medium text-[#15424E] transition-colors hover:bg-[#EFF9FB] whitespace-nowrap shrink-0 dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#EAF6F8] dark:hover:bg-[#18333D]"
        >
          <ArrowLeft className="h-4 w-4" />
          {backLabel || (isAdmin ? 'Kembali ke Arsip' : 'Kembali ke Beranda')}
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {canManage && (
            <>
              <button
                type="button"
                onClick={() => void handleRefresh()}
                disabled={refreshing}
                title="Muat ulang jika pengawas tambahan baru saja mengirim penilaian"
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#CCE5EB] bg-white px-3.5 py-2 text-sm font-medium text-[#15424E] transition-colors hover:bg-[#EFF9FB] disabled:opacity-60 whitespace-nowrap shrink-0 dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#EAF6F8] dark:hover:bg-[#18333D]"
              >
                <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
                Muat Ulang
              </button>
              <button
                type="button"
                onClick={() => setCollabOpen((v) => !v)}
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  collabStatus?.enabled
                    ? 'border-[#63BAC9] bg-[#EFF9FB] text-[#287D8D] dark:border-[#63BAC9] dark:bg-[#18333D] dark:text-[#7CD0DE]'
                    : 'border-[#CCE5EB] bg-white text-[#15424E] hover:bg-[#EFF9FB] dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#EAF6F8] dark:hover:bg-[#18333D]'
                }`}
              >
                <Link2 className="h-4 w-4" />
                {collabStatus?.enabled ? 'Link Kolaborasi Aktif' : 'Bagikan Link'}
              </button>
            </>
          )}
          {canDelete && onDelete && (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#CCE5EB] bg-white px-4 py-2 text-sm font-medium text-rose-700 transition-colors hover:bg-rose-50 whitespace-nowrap shrink-0 dark:border-[#274B58] dark:bg-[#0F2026] dark:text-rose-300 dark:hover:bg-rose-950/40"
            >
              <Trash2 className="h-4 w-4" />
              Hapus
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#CCE5EB] bg-white px-4 py-2 text-sm font-medium text-[#15424E] transition-colors hover:bg-[#EFF9FB] whitespace-nowrap shrink-0 dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#EAF6F8] dark:hover:bg-[#18333D]"
          >
            <Printer className="h-4 w-4" />
            Cetak
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={exporting}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#D87EA7] px-5 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#C46390] disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            {exporting ? 'Menyiapkan PDF...' : 'Unduh PDF'}
          </button>
        </div>
      </div>

      {/* Collaboration Share Panel (owner/admin only, hidden in print) */}
      {canManage && collabOpen && (
        <section
          aria-label="Pengaturan link kolaborasi pengawas"
          className="no-print overflow-hidden rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] dark:border-[#274B58] dark:bg-[#18333D]"
        >
          <div className="h-1 w-full bg-gradient-to-r from-[#63BAC9] to-[#D87EA7]" aria-hidden="true" />
          <div className="space-y-4 p-5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 flex-1">
                <h2 className="font-serif-display text-lg font-bold text-[#15424E] dark:text-[#EAF6F8]">
                  Link Kolaborasi Pengawas Tambahan
                </h2>
                <p className="mt-0.5 text-sm text-[#4C717B] dark:text-[#9FC2CC]">
                  Bagikan link ini agar pengawas ke-2, ke-3, dst. bisa langsung mengisi indikator dan tanda tangan digital dari laptop masing-masing ke dalam satu laporan & PDF gabungan ini.
                </p>
              </div>
              <span
                className={`shrink-0 self-start whitespace-nowrap rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                  collabStatus?.enabled
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'border-[#CCE5EB] bg-white text-[#4C717B] dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#9FC2CC]'
                }`}
              >
                {collabStatus?.enabled
                  ? `Aktif · ${collabStatus.entryCount} pengawas tambahan`
                  : collabStatus?.expired
                    ? 'Kedaluwarsa'
                    : 'Belum aktif'}
              </span>
            </div>

            {collabLink ? (
              <div className="space-y-2">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    readOnly
                    value={collabLink}
                    aria-label="Tautan kolaborasi pengawas"
                    onFocus={(e) => e.currentTarget.select()}
                    className="min-w-0 flex-1 rounded-xl border border-[#CCE5EB] bg-white px-3.5 py-2.5 font-mono text-xs text-[#15424E] focus:border-[#63BAC9] focus:outline-none dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#EAF6F8]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopyLink()}
                    className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#D87EA7] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C46390] whitespace-nowrap"
                  >
                    {copied ? (
                      <>
                        <CheckCircle2 className="h-4 w-4" />
                        Tersalin
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" />
                        Salin Link
                      </>
                    )}
                  </button>
                </div>
                <p className="text-xs text-[#4C717B] dark:text-[#9FC2CC]">
                  Salin dan kirim link ini sekarang (demi keamanan, link penuh hanya ditampilkan saat baru dibuat). Berlaku 14 hari sejak dibuat.
                </p>
              </div>
            ) : collabStatus?.enabled ? (
              <p className="rounded-xl border border-[#CCE5EB] bg-white/80 px-3.5 py-2.5 text-xs text-[#4C717B] dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#9FC2CC]">
                Link kolaborasi saat ini sedang aktif sampai{' '}
                <strong>{formatDateId(collabStatus.expiresAt.slice(0, 10))}</strong>. Demi keamanan, tautan lama tidak ditampilkan ulang. Klik <strong>Buat Link Baru</strong> jika Anda perlu menyalin link baru (link lama akan otomatis nonaktif).
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={collabBusy}
                onClick={() => void handleGenerateCollabLink()}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#287D8D] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1F6572] disabled:opacity-60"
              >
                <Link2 className="h-3.5 w-3.5" />
                {collabBusy
                  ? 'Memproses...'
                  : collabStatus?.enabled
                    ? 'Buat Link Baru'
                    : 'Buat Link Kolaborasi'}
              </button>
              {collabStatus?.enabled && (
                <button
                  type="button"
                  disabled={collabBusy}
                  onClick={() => void handleDisableCollab()}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-rose-200 bg-white px-4 py-2 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-50 disabled:opacity-60 dark:border-rose-900/60 dark:bg-[#0F2026] dark:text-rose-300"
                >
                  <ShieldOff className="h-3.5 w-3.5" />
                  Nonaktifkan Link
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {error && (
        <div className="no-print rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-200">
          {error}
        </div>
      )}

      {confirmDelete && (
        <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 dark:border-rose-900/60 dark:bg-rose-950/50">
          <p className="text-sm text-rose-800 dark:text-rose-200">
            Hapus permanen laporan <strong className="font-mono">{submission.submissionCode}</strong>? Tindakan ini tidak dapat dibatalkan.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="rounded-lg border border-[#CCE5EB] bg-white px-3 py-1.5 text-xs font-medium text-[#15424E]"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleConfirmDelete}
              disabled={deleting}
              className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
            >
              {deleting ? 'Menghapus...' : 'Ya, Hapus Laporan'}
            </button>
          </div>
        </div>
      )}

      {/* Official HMPGSD Landscape Paper Preview */}
      <article
        className="print-document mx-auto max-w-6xl rounded-xl border border-[#CCE5EB] bg-white px-6 py-8 text-black shadow-sm dark:border-[#274B58] sm:px-12 sm:py-10"
        style={{ fontFamily: '"Times New Roman", Times, Georgia, serif' }}
      >
        {/* Kop Surat Header */}
        <header className="relative flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
          <img
            src="/assets/hmpgsd-logo.png"
            alt="Logo HMPGSD UPI Kampus Tasikmalaya"
            className="h-24 w-24 shrink-0 object-contain sm:absolute sm:left-4 sm:top-1/2 sm:-translate-y-1/2"
          />
          <div className="text-center leading-snug sm:px-28">
            <p className="text-sm font-bold tracking-wide sm:text-[15px]">{activityLine}</p>
            <p className="text-sm font-bold tracking-wide sm:text-[15px]">
              HIMPUNAN MAHASISWA PENDIDIKAN GURU SEKOLAH DASAR
            </p>
            <p className="text-sm font-bold tracking-wide sm:text-[15px]">
              DEWAN LEGISLATIF HMPGSD XIII
            </p>
            <p className="text-sm font-bold tracking-wide sm:text-[15px]">
              UNIVERSITAS PENDIDIKAN INDONESIA
            </p>
            <p className="text-sm font-bold tracking-wide sm:text-[15px]">
              KAMPUS TASIKMALAYA
            </p>
            <p className="mt-0.5 text-xs sm:text-[13px]">
              Sekretariat: Gedung PKM Jalan Dadaha 18 Kota Tasikmalaya
            </p>
          </div>
        </header>

        {/* Double horizontal kop rule */}
        <div className="mt-3 border-t-[3.5px] border-b border-black pb-[3px]" />

        {/* Document Title */}
        <div className="mt-5 text-center leading-snug">
          <h1
            className="text-sm font-bold uppercase tracking-wide sm:text-[15px]"
            style={{ fontFamily: '"Times New Roman", Times, Georgia, serif' }}
          >
            RUBRIK PENGAWASAN
          </h1>
          <p className="text-sm font-bold uppercase tracking-wide sm:text-[15px]">
            {rubric.title}
          </p>
        </div>

        {/* Metadata Block */}
        <div className="mt-4 space-y-1 text-sm sm:text-[15px]">
          <div className="flex items-baseline gap-2">
            <span className="w-32 shrink-0">Nama Pengawas</span>
            <span>:</span>
            <span>{submission.assessorName || '-'}</span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="w-32 shrink-0">Hari, Tanggal</span>
            <span>:</span>
            <span>{formatDayDateId(submission.assessmentDate)}</span>
          </div>
        </div>

        {/* Main Official Table */}
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse border border-black text-xs sm:text-[13px]">
            <thead>
              {scaleCols ? (
                <>
                  <tr>
                    <th
                      rowSpan={2}
                      className="w-11 border border-black px-2 py-2 text-center font-bold align-middle"
                    >
                      No
                    </th>
                    <th
                      rowSpan={2}
                      className="w-[24%] border border-black px-3 py-2 text-center font-bold align-middle"
                    >
                      Indikator
                    </th>
                    <th
                      colSpan={scaleCols.length}
                      className="border border-black px-2 py-1.5 text-center font-bold align-middle"
                    >
                      Nilai
                    </th>
                    <th
                      rowSpan={2}
                      className="w-[34%] border border-black px-3 py-2 text-center font-bold align-middle"
                    >
                      Deskripsi
                    </th>
                    <th
                      rowSpan={2}
                      className="w-[21%] border border-black px-3 py-2 text-center font-bold align-middle"
                    >
                      Keterangan
                    </th>
                  </tr>
                  <tr>
                    {scaleCols.map((num) => (
                      <th
                        key={num}
                        className="w-8 border border-black px-1 py-1 text-center font-bold align-middle"
                      >
                        {num}
                      </th>
                    ))}
                  </tr>
                </>
              ) : (
                <tr>
                  <th className="w-11 border border-black px-2 py-2 text-center font-bold">No</th>
                  <th className="w-[27%] border border-black px-3 py-2 text-center font-bold">
                    Indikator
                  </th>
                  <th className="w-24 border border-black px-2 py-2 text-center font-bold">Skor</th>
                  <th className="w-[35%] border border-black px-3 py-2 text-center font-bold">
                    Deskripsi
                  </th>
                  <th className="w-[21%] border border-black px-3 py-2 text-center font-bold">
                    Keterangan
                  </th>
                </tr>
              )}
            </thead>
            <tbody>
              {components.map((comp) => (
                <FragmentRows
                  key={comp.code}
                  comp={comp}
                  showCompHeader={showCompHeaders}
                  totalCols={totalCols}
                  scaleCols={scaleCols}
                  scores={submission.scores}
                  itemNotes={submission.itemNotes}
                  nextNumber={() => {
                    runningNumber += 1;
                    return runningNumber;
                  }}
                />
              ))}

              {/* Summary Formula Row */}
              <tr>
                <td colSpan={2} className="border border-black px-3 py-3 align-middle">
                  {rubric.formulaType === 'sum_max' && scaleCols ? (
                    <div className="text-[13px] italic leading-tight">
                      <p className="mb-1">Nilai (N)</p>
                      <div className="flex items-center gap-1.5">
                        <span>= (</span>
                        <span className="inline-flex flex-col items-center text-center">
                          <span className="border-b border-black px-1.5 pb-0.5">Total skor</span>
                          <span className="pt-0.5">
                            Jumlah indikator x {scaleCols[scaleCols.length - 1]}
                          </span>
                        </span>
                        <span>) x {formatScore(rubric.scaleMax)}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="text-[13px] leading-snug">
                      <p className="italic">Nilai (N)</p>
                      <p className="mt-0.5 text-xs">
                        {rubric.formulaType === 'weighted_component'
                          ? 'Jumlah (Nilai Komponen x Bobot%)'
                          : rubric.formulaType === 'weighted_item'
                            ? 'Jumlah ((Skor / Skor Maks) x Bobot Butir)'
                            : rubric.formulaType === 'custom_expression'
                              ? rubric.customFormula || 'Rumus Kustom'
                              : `Rata-rata ${allItems.length} indikator (skala ${formatScore(rubric.scaleMax)})`}
                      </p>
                    </div>
                  )}
                </td>
                <td
                  colSpan={scaleCols ? scaleCols.length : 1}
                  className="border border-black px-2 py-3 text-center text-base font-bold align-middle tabular-nums"
                >
                  {formatScore(submission.finalScore)}
                </td>
                <td className="border border-black px-3 py-3 align-middle text-xs leading-relaxed">
                  <p>
                    Total skor mentah: <strong>{formatScore(submission.rawScore)}</strong> /{' '}
                    {formatScore(rawMax)}
                  </p>
                  <p>Jumlah indikator: {allItems.length} butir</p>
                </td>
                <td className="border border-black px-3 py-3 align-top text-xs leading-snug sm:text-[13px]">
                  <p className="font-bold">Huruf Mata Kegiatan</p>
                  <p className="mt-1 pl-2">
                    Kriteria: <strong>{submission.gradeLetter}</strong> ({submission.gradeLabel})
                  </p>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Final Score + Grade Criteria Legend Box */}
        {(() => {
          const inlinePeople =
            submission.evaluatedPeople && submission.evaluatedPeople.length > 1
              ? submission.evaluatedPeople
              : null;
          const recap = submission.supervisorRecap;
          const avgScore = inlinePeople ? submission.finalScore : recap ? recap.averageScore : submission.finalScore;
          const avgLetter = inlinePeople ? submission.gradeLetter : recap ? recap.gradeLetter : submission.gradeLetter;
          const avgPassed = inlinePeople ? submission.passed : recap ? recap.passed : submission.passed;
          const sumDisplay = inlinePeople
            ? inlinePeople.reduce((s, p) => s + p.finalScore, 0)
            : recap
              ? recap.sumScores
              : submission.finalScore;
          const countDisplay = inlinePeople ? inlinePeople.length : recap ? recap.supervisorCount : 1;
          const hasMultiSummary = Boolean(inlinePeople) || Boolean(recap && recap.supervisorCount > 1);
          const detailNames = inlinePeople
            ? inlinePeople.map((p) => `${p.name} (${formatScore(p.finalScore)})`).join(', ')
            : recap
              ? recap.entries.map((e) => `${e.assessorName} (${formatScore(e.finalScore)})`).join(', ')
              : '';
          return (
            <div className="mt-5 grid grid-cols-1 border border-black md:grid-cols-12">
              <div className="flex flex-col justify-center border-b border-black p-3 md:col-span-4 md:border-b-0 md:border-r">
                <p className="text-[13px] italic">Nilai Akhir</p>
                <div className="mt-1 flex items-center gap-2 text-xs italic">
                  <span>=</span>
                  <span className="inline-flex flex-col items-center text-center">
                    <span className="border-b border-black px-1.5 pb-0.5">
                      Σ Nilai dari setiap pengawas
                    </span>
                    <span className="pt-0.5">Σ Pengawas</span>
                  </span>
                </div>
                <p className="mt-2 text-right text-sm font-bold tabular-nums">
                  {hasMultiSummary
                    ? `= ${formatScore(sumDisplay)} / ${countDisplay} = ${formatScore(avgScore)} (${avgLetter})`
                    : `= ${formatScore(avgScore)} (${avgLetter})`}
                </p>
                {hasMultiSummary && detailNames && (
                  <p className="mt-1 text-right text-[11px] text-neutral-700 tabular-nums">
                    Rincian: {detailNames}
                  </p>
                )}
              </div>
              <div className="hidden border-r border-black md:col-span-1 md:grid md:grid-cols-4">
                <div className="border-r border-black" />
                <div className="border-r border-black" />
                <div className="border-r border-black" />
                <div />
              </div>
              <div className="flex flex-col justify-between gap-3 p-3 sm:flex-row sm:items-start md:col-span-7">
                <div className="text-xs leading-relaxed">
                  <p className="font-bold">
                    Status: {avgPassed ? 'Memenuhi Standar' : 'Perlu Tindak Lanjut'}
                  </p>
                  <p>
                    {hasMultiSummary
                      ? `Rekap: ${countDisplay} pengawas · Batas lulus: ${formatScore(rubric.passingScore)}`
                      : `Batas lulus: ${formatScore(rubric.passingScore)}`}
                  </p>
                  {submission.committeeName && <p>Kegiatan: {submission.committeeName}</p>}
                </div>
                <div className="text-xs leading-snug sm:min-w-[215px]">
                  {legendLines.map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                </div>
              </div>
            </div>
          );
        })()}

        {/* Multi-Supervisor Evaluation Recap (when added manually via + Tambah Pengawas) */}
        {submission.evaluatedPeople && submission.evaluatedPeople.length > 0 && (
          <section className="mt-5">
            <h2
              className="mb-2 text-sm font-bold"
              style={{ fontFamily: '"Times New Roman", Times, Georgia, serif' }}
            >
              Rekap Nilai Pengawas ({submission.evaluatedPeople.length} Pengawas)
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] border-collapse border border-black text-xs sm:text-[13px]">
                <thead>
                  <tr>
                    <th className="w-10 border border-black px-2 py-2 text-center font-bold">No</th>
                    <th className="border border-black px-3 py-2 text-left font-bold">Nama Pengawas</th>
                    <th className="border border-black px-3 py-2 text-left font-bold">NIM / Peran</th>
                    <th className="border border-black px-3 py-2 text-center font-bold">Metode</th>
                    <th className="border border-black px-3 py-2 text-center font-bold">Nilai (N)</th>
                    <th className="border border-black px-3 py-2 text-center font-bold">Predikat</th>
                    {canManage && submission.evaluatedPeople.length > 1 && (
                      <th className="no-print w-16 border border-black px-2 py-2 text-center font-bold">
                        Aksi
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {submission.evaluatedPeople.map((p, idx) => (
                    <tr key={p.id}>
                      <td className="border border-black px-2 py-2 text-center tabular-nums">
                        {idx + 1}.
                      </td>
                      <td className="border border-black px-3 py-2 font-semibold">{p.name}</td>
                      <td className="border border-black px-3 py-2">{p.roleLabel || '-'}</td>
                      <td className="border border-black px-3 py-2 text-center tabular-nums">
                        {p.entryMode === 'direct'
                          ? 'Nilai Langsung'
                          : `Indikator (${formatScore(p.rawScore)}/${formatScore(p.maxPossibleScore)})`}
                      </td>
                      <td className="border border-black px-3 py-2 text-center font-bold tabular-nums">
                        {formatScore(p.finalScore)}
                      </td>
                      <td className="border border-black px-3 py-2 text-center">
                        {p.gradeLetter} ({p.gradeLabel})
                      </td>
                      {canManage && submission.evaluatedPeople!.length > 1 && (
                        <td className="no-print border border-black px-2 py-2 text-center">
                          {idx === 0 ? (
                            <span className="text-[11px] text-neutral-500">Utama</span>
                          ) : (
                            <button
                              type="button"
                              disabled={removingEntryId === p.id}
                              onClick={() => void handleRemoveEntry(p.id)}
                              className="text-xs font-sans font-medium text-rose-700 underline underline-offset-2 hover:text-rose-900 disabled:opacity-50"
                            >
                              {removingEntryId === p.id ? '...' : 'Hapus'}
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                  {submission.evaluatedPeople.length > 1 && (
                    <tr>
                      <td colSpan={4} className="border border-black px-3 py-2 text-right font-bold italic">
                        Nilai Akhir (Σ Nilai ÷ Σ Pengawas)
                      </td>
                      <td className="border border-black px-3 py-2 text-center font-bold tabular-nums">
                        {formatScore(submission.finalScore)}
                      </td>
                      <td className="border border-black px-3 py-2 text-center font-bold">
                        {submission.gradeLetter} ({submission.gradeLabel})
                      </td>
                      {canManage && <td className="no-print border border-black" />}
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Foto Bersama Box */}
        <section className="mt-5 border border-black p-3">
          <h2
            className="text-sm font-normal"
            style={{ fontFamily: '"Times New Roman", Times, Georgia, serif' }}
          >
            Foto Bersama :
          </h2>
          {imageAtts.length === 0 ? (
            <div className="h-20" />
          ) : (
            <div
              className={`mt-3 grid gap-4 ${
                imageAtts.length === 1 ? 'grid-cols-1' : 'sm:grid-cols-2'
              }`}
            >
              {imageAtts.map((att, idx) => (
                <figure key={att.id ?? `${att.fileName}-${idx}`} className="text-center">
                  <div className="flex items-center justify-center bg-white">
                    <img
                      src={att.dataBase64}
                      alt={att.caption || att.fileName}
                      className="max-h-64 w-auto max-w-full object-contain"
                    />
                  </div>
                  <figcaption className="mt-1.5 text-xs">
                    {att.caption ? `${att.caption} (${att.fileName})` : att.fileName}
                  </figcaption>
                </figure>
              ))}
            </div>
          )}
        </section>

        {/* Non-image Attachments */}
        {otherAtts.length > 0 && (
          <section className="mt-4">
            <h2
              className="text-xs font-bold"
              style={{ fontFamily: '"Times New Roman", Times, Georgia, serif' }}
            >
              Lampiran Dokumen Pendukung:
            </h2>
            <div className="mt-2 space-y-2">
              {otherAtts.map((att, idx) => (
                <div
                  key={att.id ?? `${att.fileName}-${idx}`}
                  className="flex items-center justify-between gap-3 border border-black px-3 py-2 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <FileText className="h-4 w-4 shrink-0" />
                    <span className="truncate">
                      {att.fileName}
                      {att.caption ? ` — ${att.caption}` : ''} ({formatBytes(att.fileSize)})
                    </span>
                  </div>
                  <a
                    href={att.dataBase64}
                    download={att.fileName}
                    className="no-print shrink-0 underline"
                  >
                    Unduh
                  </a>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Catatan Penting Box */}
        <section className="mt-5 border border-black p-3">
          <h2
            className="text-sm font-normal"
            style={{ fontFamily: '"Times New Roman", Times, Georgia, serif' }}
          >
            Catatan Penting :
          </h2>
          {submission.generalNotes || submission.findings || submission.recommendations ? (
            <div className="mt-2 space-y-2 whitespace-pre-wrap text-[13px] leading-relaxed">
              {submission.generalNotes && <p>{submission.generalNotes}</p>}
              {submission.findings && (
                <div>
                  <p className="font-bold">Temuan / Kendala:</p>
                  <p>{submission.findings}</p>
                </div>
              )}
              {submission.recommendations && (
                <div>
                  <p className="font-bold">Masukan / Rekomendasi:</p>
                  <p>{submission.recommendations}</p>
                </div>
              )}
            </div>
          ) : (
            <div className="h-14" />
          )}
        </section>

        {/* Signature Block */}
        {submission.evaluatedPeople && submission.evaluatedPeople.length > 1 ? (
          <footer className="mt-8">
            <p className="mb-4 text-right text-sm">
              Tasikmalaya, {formatDateId(submission.assessmentDate)}
            </p>
            <div
              className={`grid gap-6 ${
                submission.evaluatedPeople.length === 2
                  ? 'grid-cols-1 sm:grid-cols-2'
                  : 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3'
              }`}
            >
              {submission.evaluatedPeople.map((person, idx) => {
                const sigImg =
                  person.signatureDataUrl || (idx === 0 ? submission.signatureDataUrl : '');
                return (
                  <div key={person.id} className="text-center text-sm leading-snug">
                    <p className="mt-1">Pengawas {idx + 1}</p>
                    <div className="my-2 flex h-20 items-center justify-center">
                      {sigImg ? (
                        <img
                          src={sigImg}
                          alt={`Tanda tangan ${person.name}`}
                          className="max-h-20 max-w-full object-contain"
                        />
                      ) : (
                        <span className="text-xs italic text-neutral-500">Ttd</span>
                      )}
                    </div>
                    <p className="font-normal">{person.name || `Pengawas ${idx + 1}`}</p>
                    <p className="text-xs text-neutral-700">
                      {person.roleLabel || (idx === 0 && submission.assessorNim ? `NIM. ${submission.assessorNim}` : '-')}
                    </p>
                  </div>
                );
              })}
            </div>
          </footer>
        ) : (
          <footer className="mt-8 flex justify-end">
            <div className="w-64 text-center text-sm leading-snug">
              <p>Tasikmalaya, {formatDateId(submission.assessmentDate)}</p>
              <p className="mt-1">Pengawas Penanggung Jawab</p>
              <div className="my-2 flex h-20 items-center justify-center">
                {submission.signatureDataUrl ? (
                  <img
                    src={submission.signatureDataUrl}
                    alt={`Tanda tangan ${submission.assessorName}`}
                    className="max-h-20 max-w-full object-contain"
                  />
                ) : (
                  <span className="italic">Ttd</span>
                )}
              </div>
              <p className="font-normal">{submission.assessorName || 'Nama Lengkap'}</p>
              <p>{submission.assessorNim ? `NIM. ${submission.assessorNim}` : 'NIM'}</p>
            </div>
          </footer>
        )}

        <p className="mt-6 text-[11px] text-neutral-500">
          Kode Arsip: {submission.submissionCode}
        </p>
      </article>
    </div>
  );
}

function FragmentRows({
  comp,
  showCompHeader,
  totalCols,
  scaleCols,
  scores,
  itemNotes,
  nextNumber,
}: {
  comp: SubmissionDetail['rubricSnapshot']['components'][number];
  showCompHeader: boolean;
  totalCols: number;
  scaleCols: number[] | null;
  scores: Record<string, number>;
  itemNotes: Record<string, string>;
  nextNumber: () => number;
}) {
  return (
    <>
      {showCompHeader && (
        <tr className="bg-neutral-100">
          <td colSpan={totalCols} className="border border-black px-3 py-1.5 font-bold">
            {comp.code}. {comp.title}
            {comp.weight > 0 ? ` (Bobot ${formatScore(comp.weight)}%)` : ''}
          </td>
        </tr>
      )}
      {comp.items.map((item) => {
        const num = nextNumber();
        const score = getItemScoreValue(item, scores);
        const rounded = score !== null ? Math.round(score) : null;
        const note =
          (item.id !== undefined ? itemNotes[String(item.id)] : undefined) ??
          itemNotes[item.code] ??
          '';
        const showDecimalNote = scaleCols && score !== null && !Number.isInteger(score);

        return (
          <tr key={item.id ?? item.code}>
            <td className="border border-black px-2 py-2 text-center align-top">{num}.</td>
            <td className="whitespace-pre-line border border-black px-3 py-2 align-top leading-snug">
              {item.indicator}
            </td>
            {scaleCols ? (
              scaleCols.map((col) => (
                <td
                  key={col}
                  className="border border-black px-1 py-2 text-center align-middle"
                >
                  {rounded === col && (
                    <Check className="mx-auto h-4 w-4 stroke-[2.6]" aria-label={`Dipilih ${col}`} />
                  )}
                </td>
              ))
            ) : (
              <td className="border border-black px-2 py-2 text-center align-top font-semibold tabular-nums">
                {score !== null ? `${formatScore(score)} / ${formatScore(item.maxScore)}` : '-'}
              </td>
            )}
            <td className="whitespace-pre-line border border-black px-3 py-2 align-top leading-snug">
              {item.guidance || '-'}
            </td>
            <td className="whitespace-pre-line border border-black px-3 py-2 align-top leading-snug">
              {showDecimalNote ? `Skor: ${formatScore(score)}\n` : ''}
              {note}
            </td>
          </tr>
        );
      })}
    </>
  );
}

