import { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  FileText,
  Printer,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import { formatDateId, formatScore, getItemScoreValue } from '../lib/scoring.ts';
import { downloadSubmissionPdf } from '../lib/pdfExport.ts';
import { formatBytes } from '../lib/fileUtils.ts';
import { FORMULA_LABELS, type SubmissionDetail } from '../lib/types.ts';

interface SubmissionReportViewProps {
  submission: SubmissionDetail;
  onBack: () => void;
  onDelete?: (id: number) => Promise<void>;
  canDelete?: boolean;
}

export function SubmissionReportView({
  submission,
  onBack,
  onDelete,
  canDelete = false,
}: SubmissionReportViewProps) {
  const [exporting, setExporting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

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

  const formulaInfo = FORMULA_LABELS[submission.rubricSnapshot.formulaType];

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#E6DDD8] bg-white px-4 py-2 text-sm font-medium text-[#1B1314] transition-colors hover:bg-[#FAF7F5] whitespace-nowrap shrink-0 dark:border-[#31262A] dark:bg-[#1A1416] dark:text-[#F5F1EE] dark:hover:bg-[#241B1E]"
        >
          <ArrowLeft className="h-4 w-4" />
          Kembali ke Arsip
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {canDelete && onDelete && (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#E6DDD8] bg-white px-4 py-2 text-sm font-medium text-[#B91C1C] transition-colors hover:bg-red-50 whitespace-nowrap shrink-0 dark:border-[#31262A] dark:bg-[#1A1416] dark:text-[#F87171] dark:hover:bg-red-950/40"
            >
              <Trash2 className="h-4 w-4" />
              Hapus
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#E6DDD8] bg-white px-4 py-2 text-sm font-medium text-[#1B1314] transition-colors hover:bg-[#FAF7F5] whitespace-nowrap shrink-0 dark:border-[#31262A] dark:bg-[#1A1416] dark:text-[#F5F1EE] dark:hover:bg-[#241B1E]"
          >
            <Printer className="h-4 w-4" />
            Cetak
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={exporting}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#B91C1C] px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#8E1515] disabled:opacity-60 whitespace-nowrap shrink-0 dark:bg-[#DC2626] dark:hover:bg-[#B91C1C]"
          >
            <Download className="h-4 w-4" />
            {exporting ? 'Menyiapkan PDF...' : 'Unduh PDF'}
          </button>
        </div>
      </div>

      {error && (
        <div className="no-print rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-[#B91C1C]">
          {error}
        </div>
      )}

      {confirmDelete && (
        <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3">
          <p className="text-sm text-[#7F1D1D]">
            Hapus permanen laporan <strong className="font-mono">{submission.submissionCode}</strong>? Tindakan ini tidak dapat dibatalkan.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="rounded-md border border-[#E6DDD8] bg-white px-3 py-1.5 text-xs font-medium text-[#1B1314]"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleConfirmDelete}
              disabled={deleting}
              className="rounded-md bg-[#B91C1C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-60"
            >
              {deleting ? 'Menghapus...' : 'Ya, Hapus Laporan'}
            </button>
          </div>
        </div>
      )}

      {/* Printable Official Report Document (kept white like printed paper) */}
      <article className="print-document mx-auto max-w-4xl rounded-xl border border-[#E6DDD8] bg-white p-6 text-[#1B1314] shadow-sm dark:border-[#31262A] sm:p-10">
        {/* Top Crimson + Gold Heritage Rule */}
        <div className="h-1.5 w-full rounded-sm bg-gradient-to-r from-[#8E1515] via-[#B91C1C] to-[#D4A017]" />

        {/* Header */}
        <div className="mt-6 flex flex-col justify-between gap-4 border-b border-[#E6DDD8] pb-6 sm:flex-row sm:items-start">
          <div>
            <p className="text-xs font-medium text-[#625655]">
              Dokumen Hasil Pengawasan Kepanitiaan
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#1B1314]">
              {submission.rubricSnapshot.title}
            </h1>
            <p className="mt-1.5 text-sm text-[#625655]">
              {submission.rubricSnapshot.code}
              <span className="mx-2" aria-hidden="true">·</span>
              {submission.rubricSnapshot.category}
              <span className="mx-2" aria-hidden="true">·</span>
              {formulaInfo?.name || submission.rubricSnapshot.formulaType}
            </p>
          </div>
          <div className="shrink-0 sm:text-right">
            <p className="font-mono text-sm font-semibold text-[#B91C1C] tabular-nums">
              {submission.submissionCode}
            </p>
            <p className="mt-1 text-xs text-[#625655]">
              Diarsipkan {formatDateId(submission.createdAt)}
            </p>
          </div>
        </div>

        {/* Identity + Score Summary */}
        <div className="mt-6 grid gap-6 md:grid-cols-12">
          <dl className="grid grid-cols-1 gap-y-3 text-sm sm:grid-cols-2 sm:gap-x-6 md:col-span-8">
            <div>
              <dt className="text-xs text-[#625655]">Nama Lengkap Pengawas</dt>
              <dd className="mt-0.5 font-semibold text-[#1B1314]">{submission.assessorName}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#625655]">NIM</dt>
              <dd className="mt-0.5 font-mono font-semibold text-[#1B1314] tabular-nums">
                {submission.assessorNim}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#625655]">Tanggal Pengisian</dt>
              <dd className="mt-0.5 font-medium text-[#1B1314]">
                {formatDateId(submission.assessmentDate)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#625655]">Kepanitiaan / Kegiatan</dt>
              <dd className="mt-0.5 font-medium text-[#1B1314]">
                {submission.committeeName || '-'}
              </dd>
            </div>
          </dl>

          <div className="flex flex-col justify-center rounded-lg border border-[#E6DDD8] bg-[#FAF7F5] p-5 text-center md:col-span-4">
            <span className="text-xs font-medium text-[#625655]">Nilai Akhir</span>
            <div className="mt-1 flex items-baseline justify-center gap-1.5">
              <span className="font-mono text-4xl font-bold text-[#B91C1C] tabular-nums">
                {formatScore(submission.finalScore)}
              </span>
              <span className="font-mono text-sm text-[#625655] tabular-nums">
                / {formatScore(submission.rubricSnapshot.scaleMax)}
              </span>
            </div>
            <p className="mt-1.5 text-sm font-semibold text-[#1B1314]">
              Predikat {submission.gradeLetter} · {submission.gradeLabel}
            </p>
            <p
              className={`mt-1 inline-flex items-center justify-center gap-1 text-xs font-medium ${
                submission.passed ? 'text-[#0F766E]' : 'text-[#B91C1C]'
              }`}
            >
              {submission.passed ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Memenuhi Standar
                </>
              ) : (
                <>
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Perlu Tindak Lanjut
                </>
              )}
            </p>
          </div>
        </div>

        {/* Component Summary */}
        <section className="mt-8">
          <h2 className="text-base font-bold text-[#1B1314]">1. Ringkasan Nilai per Komponen</h2>
          <div className="mt-3 overflow-x-auto rounded-lg border border-[#E6DDD8]">
            <table className="w-full min-w-[540px] border-collapse text-left text-sm">
              <thead className="bg-[#FAF7F5] text-xs font-semibold text-[#625655]">
                <tr>
                  <th className="px-4 py-2.5">Kode</th>
                  <th className="px-4 py-2.5">Komponen</th>
                  <th className="px-4 py-2.5 text-right">Skor Mentah</th>
                  <th className="px-4 py-2.5 text-right">Nilai Skala</th>
                  <th className="px-4 py-2.5 text-right">Bobot</th>
                  <th className="px-4 py-2.5 text-right">Kontribusi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6DDD8]">
                {submission.componentResults.map((c) => (
                  <tr key={c.componentCode}>
                    <td className="px-4 py-2.5 font-mono text-xs font-semibold text-[#B91C1C]">
                      {c.componentCode}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-[#1B1314]">{c.componentTitle}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-xs text-[#625655] tabular-nums">
                      {formatScore(c.rawTotal)} / {formatScore(c.maxTotal)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-sm text-[#1B1314] tabular-nums">
                      {formatScore(c.normalizedScore)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-xs text-[#625655] tabular-nums">
                      {formatScore(c.weight)}%
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-sm font-semibold text-[#1B1314] tabular-nums">
                      {formatScore(c.weightedContribution)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Detailed Indicators */}
        <section className="mt-8">
          <h2 className="text-base font-bold text-[#1B1314]">2. Rincian Penilaian Indikator</h2>
          <div className="mt-3 divide-y divide-[#E6DDD8] rounded-lg border border-[#E6DDD8]">
            {submission.rubricSnapshot.components.map((comp) => (
              <div key={comp.code} className="p-4 sm:p-5">
                <div className="flex items-baseline justify-between gap-2 pb-3">
                  <h3 className="text-sm font-bold text-[#1B1314]">
                    {comp.code}. {comp.title}
                  </h3>
                  <span className="font-mono text-xs text-[#625655] tabular-nums">
                    Bobot {formatScore(comp.weight)}%
                  </span>
                </div>
                <div className="divide-y divide-[#EFE7E3]">
                  {comp.items.map((item) => {
                    const val = getItemScoreValue(item, submission.scores);
                    const note =
                      (item.id !== undefined ? submission.itemNotes[String(item.id)] : undefined) ??
                      submission.itemNotes[item.code] ??
                      '';
                    return (
                      <div
                        key={item.id ?? item.code}
                        className="flex flex-col justify-between gap-2 py-2.5 sm:flex-row sm:items-start"
                      >
                        <div className="min-w-0 flex-1 pr-4">
                          <p className="text-sm text-[#1B1314]">
                            <span className="mr-2 font-mono text-xs font-semibold text-[#625655]">
                              {item.code}
                            </span>
                            {item.indicator}
                          </p>
                          {note && (
                            <p className="mt-1 text-xs text-[#625655]">
                              Catatan pengamatan: {note}
                            </p>
                          )}
                        </div>
                        <div className="shrink-0 font-mono text-sm font-semibold text-[#1B1314] tabular-nums sm:text-right">
                          {val !== null ? `${formatScore(val)} / ${formatScore(item.maxScore)}` : '-'}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Notes & Evaluation */}
        <section className="mt-8">
          <h2 className="text-base font-bold text-[#1B1314]">3. Catatan, Temuan & Evaluasi</h2>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-[#E6DDD8] p-4">
              <h3 className="text-xs font-semibold text-[#625655]">Temuan / Kendala Lapangan</h3>
              <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-[#1B1314]">
                {submission.findings || 'Tidak ada temuan khusus yang dicatat.'}
              </p>
            </div>
            <div className="rounded-lg border border-[#E6DDD8] p-4">
              <h3 className="text-xs font-semibold text-[#625655]">Masukan / Rekomendasi</h3>
              <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-[#1B1314]">
                {submission.recommendations || 'Tidak ada rekomendasi tambahan.'}
              </p>
            </div>
          </div>
          {submission.generalNotes && (
            <div className="mt-4 rounded-lg border border-[#E6DDD8] p-4">
              <h3 className="text-xs font-semibold text-[#625655]">Catatan Evaluasi Umum</h3>
              <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-[#1B1314]">
                {submission.generalNotes}
              </p>
            </div>
          )}
        </section>

        {/* Documentation Attachments */}
        <section className="mt-8">
          <h2 className="text-base font-bold text-[#1B1314]">
            4. Dokumentasi Pendukung ({submission.attachments.length})
          </h2>
          {submission.attachments.length === 0 ? (
            <p className="mt-2 text-sm text-[#625655]">
              Tidak ada file atau foto dokumentasi yang dilampirkan.
            </p>
          ) : (
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              {submission.attachments.map((att, idx) =>
                att.mimeType.startsWith('image/') ? (
                  <figure
                    key={att.id ?? `${att.fileName}-${idx}`}
                    className="overflow-hidden rounded-lg border border-[#E6DDD8] bg-[#FAF7F5]"
                  >
                    <img
                      src={att.dataBase64}
                      alt={att.caption || att.fileName}
                      className="h-52 w-full object-cover"
                    />
                    <figcaption className="border-t border-[#E6DDD8] bg-white px-3.5 py-2.5 text-xs">
                      <p className="font-medium text-[#1B1314]">
                        {att.caption || att.fileName}
                      </p>
                      <p className="mt-0.5 text-[#625655]">
                        {att.fileName} · {formatBytes(att.fileSize)}
                      </p>
                    </figcaption>
                  </figure>
                ) : (
                  <div
                    key={att.id ?? `${att.fileName}-${idx}`}
                    className="flex items-center justify-between gap-3 rounded-lg border border-[#E6DDD8] bg-white p-4"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-[#FEF2F2] text-[#B91C1C]">
                        <FileText className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-[#1B1314]">
                          {att.caption || att.fileName}
                        </p>
                        <p className="truncate text-xs text-[#625655]">
                          {att.fileName} · {formatBytes(att.fileSize)}
                        </p>
                      </div>
                    </div>
                    <a
                      href={att.dataBase64}
                      download={att.fileName}
                      className="no-print shrink-0 rounded-md border border-[#E6DDD8] px-3 py-1.5 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2]"
                    >
                      Unduh
                    </a>
                  </div>
                ),
              )}
            </div>
          )}
        </section>

        {/* Signature Footer */}
        <section className="mt-10 border-t border-[#E6DDD8] pt-8">
          <div className="flex flex-col justify-between gap-8 sm:flex-row sm:items-end">
            <div className="max-w-sm text-xs leading-relaxed text-[#625655]">
              <p className="font-semibold text-[#1B1314]">Keabsahan Dokumen</p>
              <p className="mt-1">
                Laporan ini dibuat dan ditandatangani secara digital melalui sistem PantauRubrik. Seluruh skor dihitung otomatis dari rubrik yang berlaku pada saat pengisian.
              </p>
            </div>
            <div className="w-full max-w-[260px] text-center sm:ml-auto">
              <p className="text-xs text-[#625655]">
                {formatDateId(submission.assessmentDate)}
              </p>
              <p className="mt-0.5 text-xs font-medium text-[#1B1314]">
                Pengawas Kepanitiaan,
              </p>
              <div className="my-2 flex h-24 items-center justify-center">
                {submission.signatureDataUrl ? (
                  <img
                    src={submission.signatureDataUrl}
                    alt={`Tanda tangan ${submission.assessorName}`}
                    className="max-h-24 max-w-full object-contain"
                  />
                ) : (
                  <span className="text-xs text-[#8A7D7B]">Belum ditandatangani</span>
                )}
              </div>
              <div className="border-t border-[#1B1314] pt-2">
                <p className="text-sm font-bold text-[#1B1314]">{submission.assessorName}</p>
                <p className="font-mono text-xs text-[#625655] tabular-nums">
                  NIM. {submission.assessorNim}
                </p>
              </div>
            </div>
          </div>
        </section>
      </article>
    </div>
  );
}
