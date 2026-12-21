import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  ImagePlus,
  Loader2,
  Paperclip,
  Save,
  Trash2,
} from 'lucide-react';
import {
  calculateRubricScore,
  formatScore,
  getItemScoreKey,
} from '../lib/scoring.ts';
import {
  ACCEPTED_UPLOAD_MIMES,
  MAX_ATTACHMENTS,
  formatBytes,
  prepareAttachment,
} from '../lib/fileUtils.ts';
import { SignaturePad } from './SignaturePad.tsx';
import {
  FORMULA_LABELS,
  type AuthUserProfile,
  type Rubric,
  type RubricItem,
  type SubmissionAttachment,
  type SubmissionDetail,
} from '../lib/types.ts';
import { authFetch } from '../lib/firebase.ts';

interface RubricFillerProps {
  rubric: Rubric;
  availableRubrics: Rubric[];
  user: AuthUserProfile | null;
  onSelectRubric: (rubric: Rubric) => void;
  onBack: () => void;
  onRequireSignIn: () => Promise<AuthUserProfile | null>;
  onSaved: (submission: SubmissionDetail) => void;
}

const GRADE_TONE_CLASSES: Record<string, string> = {
  emerald: 'text-[#0F766E] dark:text-emerald-400',
  sky: 'text-[#B8860B] dark:text-[#E5B53B]',
  amber: 'text-[#B45309] dark:text-amber-400',
  rose: 'text-[#B91C1C] dark:text-red-400',
};

export function RubricFiller({
  rubric,
  availableRubrics,
  user,
  onSelectRubric,
  onBack,
  onRequireSignIn,
  onSaved,
}: RubricFillerProps) {
  const todayStr = new Date().toISOString().slice(0, 10);
  const [assessorName, setAssessorName] = useState(user?.displayName || '');
  const [assessorNim, setAssessorNim] = useState('');
  const [assessmentDate, setAssessmentDate] = useState(todayStr);
  const [committeeName, setCommitteeName] = useState('');
  const [scores, setScores] = useState<Record<string, number>>({});
  const [itemNotes, setItemNotes] = useState<Record<string, string>>({});
  const [openNoteKeys, setOpenNoteKeys] = useState<Record<string, boolean>>({});
  const [generalNotes, setGeneralNotes] = useState('');
  const [findings, setFindings] = useState('');
  const [recommendations, setRecommendations] = useState('');
  const [signatureDataUrl, setSignatureDataUrl] = useState('');
  const [attachments, setAttachments] = useState<SubmissionAttachment[]>([]);

  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [uploadError, setUploadError] = useState('');
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const scoring = useMemo(
    () => calculateRubricScore(rubric, scores),
    [rubric, scores],
  );

  const handleScoreChange = (item: RubricItem, rawVal: number | null) => {
    const key = getItemScoreKey(item);
    setScores((prev) => {
      if (rawVal === null || !Number.isFinite(rawVal)) {
        const next = { ...prev };
        delete next[key];
        return next;
      }
      const clamped = Math.min(Math.max(rawVal, item.minScore), item.maxScore);
      return { ...prev, [key]: clamped };
    });
  };

  const handleRubricSwitch = (newId: number) => {
    const target = availableRubrics.find((r) => r.id === newId);
    if (!target || target.id === rubric.id) return;
    setScores({});
    setItemNotes({});
    setFormErrors([]);
    setSubmitAttempted(false);
    onSelectRubric(target);
  };

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploadError('');
    const remainingSlots = MAX_ATTACHMENTS - attachments.length;
    if (remainingSlots <= 0) {
      setUploadError(`Maksimal ${MAX_ATTACHMENTS} file dokumentasi per laporan.`);
      return;
    }

    const toProcess = Array.from(fileList).slice(0, remainingSlots);
    setUploading(true);
    try {
      const prepared: SubmissionAttachment[] = [];
      for (const file of toProcess) {
        prepared.push(await prepareAttachment(file));
      }
      setAttachments((prev) => [...prev, ...prepared]);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Gagal memproses file unggahan.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const validateClientForm = (): string[] => {
    const errs: string[] = [];
    if (assessorName.trim().length < 2) errs.push('Nama lengkap pengisi wajib diisi.');
    if (assessorNim.trim().length < 3) errs.push('NIM wajib diisi.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(assessmentDate)) errs.push('Tanggal pengisian wajib dipilih.');
    if (scoring.formulaError) errs.push(`Rumus rubrik tidak valid: ${scoring.formulaError}`);
    if (scoring.requiredMissing.length > 0) {
      errs.push(
        `Masih ada ${scoring.requiredMissing.length} indikator wajib yang belum diberi nilai (${scoring.requiredMissing.slice(0, 4).join(', ')}${scoring.requiredMissing.length > 4 ? ', ...' : ''}).`,
      );
    }
    if (!signatureDataUrl) {
      errs.push('Tanda tangan digital wajib digambar sebelum menyimpan.');
    }
    return errs;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitAttempted(true);
    const errs = validateClientForm();
    if (errs.length > 0) {
      setFormErrors(errs);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setFormErrors([]);

    let activeUser = user;
    if (!activeUser) {
      activeUser = await onRequireSignIn();
      if (!activeUser) {
        setFormErrors([
          'Silakan masuk dengan akun Google terlebih dahulu untuk menyimpan laporan ke arsip.',
        ]);
        return;
      }
    }

    setSubmitting(true);
    try {
      const response = await authFetch('/api/submissions', {
        method: 'POST',
        body: JSON.stringify({
          rubricId: rubric.id,
          assessorName: assessorName.trim(),
          assessorNim: assessorNim.trim(),
          assessmentDate,
          committeeName: committeeName.trim(),
          scores,
          itemNotes,
          generalNotes,
          findings,
          recommendations,
          signatureDataUrl,
          attachments,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setFormErrors([data.error || 'Gagal menyimpan laporan pengawasan.']);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      onSaved(data.submission);
    } catch (err) {
      setFormErrors([
        err instanceof Error ? err.message : 'Terjadi kesalahan saat menyimpan laporan.',
      ]);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSubmitting(false);
    }
  };

  const formulaInfo = FORMULA_LABELS[rubric.formulaType];
  const progressPct =
    scoring.totalItems > 0
      ? Math.round((scoring.answeredItems / scoring.totalItems) * 100)
      : 0;

  return (
    <form onSubmit={handleSubmit} className="pb-24 lg:pb-8">
      {/* Top Context Row */}
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <button
            type="button"
            onClick={onBack}
            className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-[#625655] transition-colors hover:text-[#B91C1C] dark:text-[#B6A9A6] dark:hover:text-[#E5B53B]"
          >
            <ArrowLeft className="h-4 w-4" />
            Kembali ke Daftar Rubrik
          </button>
          <p className="text-xs font-medium text-[#625655] dark:text-[#B6A9A6]">
            <span className="font-mono font-semibold text-[#B91C1C] dark:text-[#E5B53B]">
              {rubric.code}
            </span>
            <span className="mx-2" aria-hidden="true">·</span>
            {rubric.category}
            <span className="mx-2" aria-hidden="true">·</span>
            {formulaInfo?.name}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#1B1314] dark:text-[#F5F1EE] sm:text-3xl">
            {rubric.title}
          </h1>
          {rubric.description && (
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-[#625655] dark:text-[#B6A9A6]">
              {rubric.description}
            </p>
          )}
        </div>

        {availableRubrics.length > 1 && (
          <div className="w-full shrink-0 sm:w-64">
            <label
              htmlFor="switch-rubric"
              className="mb-1 block text-xs font-medium text-[#625655] dark:text-[#B6A9A6]"
            >
              Ganti Jenis Rubrik
            </label>
            <select
              id="switch-rubric"
              value={rubric.id}
              onChange={(e) => handleRubricSwitch(Number(e.target.value))}
              className="w-full rounded-lg border border-[#E6DDD8] bg-white px-3 py-2 text-sm text-[#1B1314] focus:border-[#B91C1C] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/15 dark:border-[#31262A] dark:bg-[#1A1416] dark:text-[#F5F1EE] dark:focus:border-[#E5B53B]"
            >
              {availableRubrics.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.code} — {r.title}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Validation Summary Banner */}
      {formErrors.length > 0 && (
        <div
          role="alert"
          className="mb-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-[#991B1B] dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">Mohon lengkapi bagian berikut sebelum menyimpan:</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4">
                {formErrors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        {/* Main Form Column */}
        <div className="space-y-6 lg:col-span-8">
          {/* 1. Identitas Pengisi */}
          <section className="rounded-xl border border-[#E6DDD8] bg-white p-5 dark:border-[#31262A] dark:bg-[#1A1416] sm:p-6">
            <h2 className="text-lg font-bold text-[#1B1314] dark:text-[#F5F1EE]">
              1. Identitas Pengisi
            </h2>
            <p className="mt-0.5 text-sm text-[#625655] dark:text-[#B6A9A6]">
              Lengkapi data pengawas sebagai bagian resmi laporan hasil pengawasan.
            </p>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="assessor-name"
                  className="mb-1.5 block text-sm font-medium text-[#1B1314] dark:text-[#F5F1EE]"
                >
                  Nama Lengkap Pengisi <span className="text-[#B91C1C]">*</span>
                </label>
                <input
                  id="assessor-name"
                  type="text"
                  value={assessorName}
                  onChange={(e) => setAssessorName(e.target.value)}
                  placeholder="Contoh: Budi Santoso"
                  className={`w-full rounded-lg border bg-white px-3.5 py-2.5 text-sm text-[#1B1314] placeholder:text-[#9B8C8A] focus:border-[#B91C1C] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/15 dark:bg-[#140F11] dark:text-[#F5F1EE] dark:placeholder:text-[#7D6E6B] dark:focus:border-[#E5B53B] dark:focus:ring-[#E5B53B]/20 ${
                    submitAttempted && assessorName.trim().length < 2
                      ? 'border-red-400 dark:border-red-500'
                      : 'border-[#E6DDD8] dark:border-[#31262A]'
                  }`}
                />
              </div>
              <div>
                <label
                  htmlFor="assessor-nim"
                  className="mb-1.5 block text-sm font-medium text-[#1B1314] dark:text-[#F5F1EE]"
                >
                  NIM <span className="text-[#B91C1C]">*</span>
                </label>
                <input
                  id="assessor-nim"
                  type="text"
                  value={assessorNim}
                  onChange={(e) => setAssessorNim(e.target.value)}
                  placeholder="Contoh: 2310511042"
                  className={`w-full rounded-lg border bg-white px-3.5 py-2.5 font-mono text-sm text-[#1B1314] placeholder:font-sans placeholder:text-[#9B8C8A] focus:border-[#B91C1C] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/15 dark:bg-[#140F11] dark:text-[#F5F1EE] dark:placeholder:text-[#7D6E6B] dark:focus:border-[#E5B53B] dark:focus:ring-[#E5B53B]/20 ${
                    submitAttempted && assessorNim.trim().length < 3
                      ? 'border-red-400 dark:border-red-500'
                      : 'border-[#E6DDD8] dark:border-[#31262A]'
                  }`}
                />
              </div>
              <div>
                <label
                  htmlFor="assessment-date"
                  className="mb-1.5 block text-sm font-medium text-[#1B1314] dark:text-[#F5F1EE]"
                >
                  Tanggal Pengisian <span className="text-[#B91C1C]">*</span>
                </label>
                <input
                  id="assessment-date"
                  type="date"
                  value={assessmentDate}
                  onChange={(e) => setAssessmentDate(e.target.value)}
                  className="w-full rounded-lg border border-[#E6DDD8] bg-white px-3.5 py-2.5 text-sm text-[#1B1314] focus:border-[#B91C1C] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/15 dark:border-[#31262A] dark:bg-[#140F11] dark:text-[#F5F1EE] dark:focus:border-[#E5B53B]"
                />
              </div>
              <div>
                <label
                  htmlFor="committee-name"
                  className="mb-1.5 block text-sm font-medium text-[#1B1314] dark:text-[#F5F1EE]"
                >
                  Nama Kepanitiaan / Kegiatan
                </label>
                <input
                  id="committee-name"
                  type="text"
                  value={committeeName}
                  onChange={(e) => setCommitteeName(e.target.value)}
                  placeholder="Contoh: Panitia MOKA-KU UPI 2026"
                  className="w-full rounded-lg border border-[#E6DDD8] bg-white px-3.5 py-2.5 text-sm text-[#1B1314] placeholder:text-[#9B8C8A] focus:border-[#B91C1C] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/15 dark:border-[#31262A] dark:bg-[#140F11] dark:text-[#F5F1EE] dark:placeholder:text-[#7D6E6B] dark:focus:border-[#E5B53B]"
                />
              </div>
            </div>
          </section>

          {/* 2. Komponen & Indikator Penilaian */}
          <section className="space-y-4">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-lg font-bold text-[#1B1314] dark:text-[#F5F1EE]">
                2. Penilaian Indikator
              </h2>
              <span className="font-mono text-xs text-[#625655] tabular-nums dark:text-[#B6A9A6]">
                {scoring.answeredItems} / {scoring.totalItems} terisi
              </span>
            </div>

            {rubric.components.map((comp, cIdx) => {
              const compResult = scoring.componentResults[cIdx];
              return (
                <div
                  key={comp.id ?? `${comp.code}-${cIdx}`}
                  className="rounded-xl border border-[#E6DDD8] bg-white dark:border-[#31262A] dark:bg-[#1A1416]"
                >
                  <div className="flex flex-col justify-between gap-2 border-b border-[#E6DDD8] px-5 py-4 dark:border-[#31262A] sm:flex-row sm:items-center sm:px-6">
                    <div>
                      <h3 className="text-base font-bold text-[#1B1314] dark:text-[#F5F1EE]">
                        {comp.code}. {comp.title}
                      </h3>
                      {comp.description && (
                        <p className="mt-0.5 text-xs text-[#625655] dark:text-[#B6A9A6]">
                          {comp.description}
                        </p>
                      )}
                    </div>
                    <div className="shrink-0 font-mono text-xs text-[#625655] tabular-nums dark:text-[#B6A9A6] sm:text-right">
                      {rubric.formulaType === 'weighted_component' && (
                        <span className="mr-3">Bobot {formatScore(comp.weight)}%</span>
                      )}
                      <span className="font-semibold text-[#B91C1C] dark:text-[#E5B53B]">
                        Nilai {formatScore(compResult?.normalizedScore ?? 0)}
                      </span>
                    </div>
                  </div>

                  <div className="divide-y divide-[#EFE7E3] dark:divide-[#2A2023]">
                    {comp.items.map((item) => {
                      const key = getItemScoreKey(item);
                      const val = scores[key];
                      const isMissing = submitAttempted && item.isRequired && val === undefined;
                      const noteOpen = Boolean(openNoteKeys[key]) || Boolean(itemNotes[key]);

                      return (
                        <div key={key} className="px-5 py-4 sm:px-6">
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium leading-snug text-[#1B1314] dark:text-[#F5F1EE]">
                                <span className="mr-2 font-mono text-xs font-semibold text-[#B8860B] dark:text-[#E5B53B]">
                                  {item.code}
                                </span>
                                {item.indicator}
                                {item.isRequired && (
                                  <span className="ml-1 text-[#B91C1C]" aria-hidden="true">
                                    *
                                  </span>
                                )}
                              </p>
                              {item.guidance && (
                                <p className="mt-1 text-xs leading-relaxed text-[#625655] dark:text-[#B6A9A6]">
                                  {item.guidance}
                                </p>
                              )}
                              {isMissing && (
                                <p className="mt-1 text-xs font-medium text-[#B91C1C] dark:text-red-400">
                                  Nilai indikator ini wajib diisi.
                                </p>
                              )}
                            </div>

                            <div className="shrink-0">
                              {item.inputType === 'scale_1_4' || item.inputType === 'scale_1_5' ? (
                                <div
                                  className="flex items-center gap-1.5"
                                  role="radiogroup"
                                  aria-label={`Nilai untuk ${item.code} ${item.indicator}`}
                                >
                                  {(item.inputType === 'scale_1_4'
                                    ? [1, 2, 3, 4]
                                    : [1, 2, 3, 4, 5]
                                  ).map((n) => {
                                    const selected = val === n;
                                    return (
                                      <button
                                        key={n}
                                        type="button"
                                        role="radio"
                                        aria-checked={selected}
                                        aria-label={`Skor ${n} untuk indikator ${item.code}`}
                                        onClick={() => handleScoreChange(item, n)}
                                        className={`flex h-10 w-10 items-center justify-center rounded-lg border font-mono text-sm font-semibold tabular-nums transition-all hover:-translate-y-0.5 ${
                                          selected
                                            ? 'border-[#B91C1C] bg-[#B91C1C] text-white dark:border-[#E5B53B] dark:bg-[#E5B53B] dark:text-[#110D0E]'
                                            : isMissing
                                              ? 'border-red-300 bg-white text-[#1B1314] hover:bg-red-50 dark:border-red-600 dark:bg-[#140F11] dark:text-[#F5F1EE]'
                                              : 'border-[#E6DDD8] bg-white text-[#1B1314] hover:border-[#B8860B]/70 hover:bg-[#FBF6E9] dark:border-[#31262A] dark:bg-[#140F11] dark:text-[#F5F1EE] dark:hover:border-[#E5B53B]/70 dark:hover:bg-[#241C16]'
                                        }`}
                                      >
                                        {n}
                                      </button>
                                    );
                                  })}
                                </div>
                              ) : item.inputType === 'checkbox' ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleScoreChange(
                                      item,
                                      val === item.maxScore ? item.minScore : item.maxScore,
                                    )
                                  }
                                  className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                                    val === item.maxScore
                                      ? 'border-[#0F766E] bg-[#ECFDF5] text-[#0F766E] dark:border-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-300'
                                      : 'border-[#E6DDD8] bg-white text-[#625655] hover:bg-[#FAF7F5] dark:border-[#31262A] dark:bg-[#140F11] dark:text-[#B6A9A6]'
                                  }`}
                                >
                                  <CheckCircle2 className="h-4 w-4" />
                                  {val === item.maxScore ? 'Terpenuhi' : 'Belum'}
                                </button>
                              ) : (
                                <div className="flex items-center gap-2">
                                  <label className="sr-only" htmlFor={`score-${key}`}>
                                    Skor untuk {item.code}
                                  </label>
                                  <input
                                    id={`score-${key}`}
                                    type="number"
                                    step="any"
                                    min={item.minScore}
                                    max={item.maxScore}
                                    value={val === undefined ? '' : val}
                                    onChange={(e) =>
                                      handleScoreChange(
                                        item,
                                        e.target.value === '' ? null : Number(e.target.value),
                                      )
                                    }
                                    placeholder={`${item.minScore}–${item.maxScore}`}
                                    className={`w-24 rounded-lg border bg-white px-3 py-2 text-right font-mono text-sm text-[#1B1314] tabular-nums focus:border-[#B91C1C] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/15 dark:bg-[#140F11] dark:text-[#F5F1EE] dark:focus:border-[#E5B53B] ${
                                      isMissing
                                        ? 'border-red-400 dark:border-red-500'
                                        : 'border-[#E6DDD8] dark:border-[#31262A]'
                                    }`}
                                  />
                                  <span className="font-mono text-xs text-[#625655] tabular-nums dark:text-[#B6A9A6]">
                                    / {formatScore(item.maxScore)}
                                  </span>
                                </div>
                              )}
                              {rubric.formulaType === 'weighted_item' && (
                                <p className="mt-1 text-right font-mono text-[11px] text-[#625655] tabular-nums dark:text-[#B6A9A6]">
                                  Bobot butir: {formatScore(item.weight)}%
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="mt-2">
                            <button
                              type="button"
                              onClick={() =>
                                setOpenNoteKeys((prev) => ({ ...prev, [key]: !noteOpen }))
                              }
                              className="inline-flex items-center gap-1 text-xs font-medium text-[#625655] hover:text-[#B91C1C] dark:text-[#B6A9A6] dark:hover:text-[#E5B53B]"
                            >
                              {noteOpen ? (
                                <ChevronUp className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5" />
                              )}
                              {itemNotes[key] ? 'Ubah catatan butir' : 'Tambah catatan singkat'}
                            </button>
                            {noteOpen && (
                              <input
                                type="text"
                                value={itemNotes[key] || ''}
                                onChange={(e) =>
                                  setItemNotes((prev) => ({ ...prev, [key]: e.target.value }))
                                }
                                placeholder="Contoh: Briefing dimulai terlambat 10 menit karena kendala audio."
                                className="mt-2 w-full rounded-lg border border-[#E6DDD8] bg-[#FAF7F5] px-3 py-2 text-xs text-[#1B1314] placeholder:text-[#9B8C8A] focus:border-[#B91C1C] focus:bg-white focus:outline-none dark:border-[#31262A] dark:bg-[#140F11] dark:text-[#F5F1EE] dark:focus:border-[#E5B53B]"
                              />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </section>

          {/* 3. Dokumentasi Pendukung */}
          <section className="rounded-xl border border-[#E6DDD8] bg-white p-5 dark:border-[#31262A] dark:bg-[#1A1416] sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-[#1B1314] dark:text-[#F5F1EE]">
                  3. Dokumentasi & Bukti Pendukung
                </h2>
                <p className="mt-0.5 text-sm text-[#625655] dark:text-[#B6A9A6]">
                  Unggah foto lapangan (JPG, PNG, WebP) atau berkas PDF (maks. {MAX_ATTACHMENTS} file).
                </p>
              </div>
              <span className="font-mono text-xs text-[#625655] tabular-nums dark:text-[#B6A9A6]">
                {attachments.length} / {MAX_ATTACHMENTS} file
              </span>
            </div>

            <div className="mt-4">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={ACCEPTED_UPLOAD_MIMES.join(',')}
                onChange={(e) => handleFilesSelected(e.target.files)}
                className="sr-only"
                id="attachment-upload"
              />
              <label
                htmlFor="attachment-upload"
                className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed px-4 py-7 text-center transition-colors ${
                  attachments.length >= MAX_ATTACHMENTS
                    ? 'cursor-not-allowed border-[#E6DDD8] bg-[#FAF7F5] opacity-60 dark:border-[#31262A] dark:bg-[#140F11]'
                    : 'border-[#C9B7B0] bg-[#FAF7F5] hover:border-[#B91C1C] hover:bg-[#FEF2F2]/60 dark:border-[#4B3A40] dark:bg-[#140F11] dark:hover:border-[#E5B53B] dark:hover:bg-[#241C16]'
                }`}
              >
                {uploading ? (
                  <Loader2 className="h-6 w-6 animate-spin text-[#B91C1C] dark:text-[#E5B53B]" />
                ) : (
                  <ImagePlus className="h-6 w-6 text-[#B91C1C] dark:text-[#E5B53B]" />
                )}
                <span className="mt-2 text-sm font-semibold text-[#1B1314] dark:text-[#F5F1EE]">
                  {uploading ? 'Memproses file...' : 'Pilih foto atau dokumen PDF'}
                </span>
                <span className="mt-0.5 text-xs text-[#625655] dark:text-[#B6A9A6]">
                  Foto otomatis dioptimalkan agar unggahan cepat dan rapi di laporan PDF.
                </span>
              </label>

              {uploadError && (
                <p className="mt-2 text-xs font-medium text-[#B91C1C] dark:text-red-400">
                  {uploadError}
                </p>
              )}

              {attachments.length > 0 && (
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {attachments.map((att, idx) => (
                    <div
                      key={`${att.fileName}-${idx}`}
                      className="overflow-hidden rounded-lg border border-[#E6DDD8] bg-white dark:border-[#31262A] dark:bg-[#140F11]"
                    >
                      {att.mimeType.startsWith('image/') ? (
                        <img
                          src={att.dataBase64}
                          alt={att.fileName}
                          className="h-36 w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-36 items-center justify-center bg-[#FAF7F5] text-[#B91C1C] dark:bg-[#1E171A] dark:text-[#E5B53B]">
                          <div className="flex flex-col items-center gap-1.5 px-3 text-center">
                            <FileText className="h-8 w-8" />
                            <span className="line-clamp-1 text-xs font-medium">{att.fileName}</span>
                          </div>
                        </div>
                      )}
                      <div className="space-y-2 p-3">
                        <div className="flex items-center justify-between gap-2 text-xs text-[#625655] dark:text-[#B6A9A6]">
                          <span className="flex min-w-0 items-center gap-1 truncate">
                            <Paperclip className="h-3 w-3 shrink-0" />
                            <span className="truncate">{att.fileName}</span>
                          </span>
                          <span className="shrink-0 font-mono tabular-nums">
                            {formatBytes(att.fileSize)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={att.caption}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              setAttachments((prev) =>
                                prev.map((a, i) => (i === idx ? { ...a, caption: nextVal } : a)),
                              );
                            }}
                            placeholder="Keterangan foto/file (opsional)"
                            className="min-w-0 flex-1 rounded-md border border-[#E6DDD8] bg-white px-2.5 py-1.5 text-xs text-[#1B1314] focus:border-[#B91C1C] focus:outline-none dark:border-[#31262A] dark:bg-[#1A1416] dark:text-[#F5F1EE]"
                          />
                          <button
                            type="button"
                            aria-label={`Hapus lampiran ${att.fileName}`}
                            onClick={() =>
                              setAttachments((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#E6DDD8] text-[#B91C1C] hover:bg-red-50 dark:border-[#31262A] dark:text-red-400 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* 4. Catatan & Evaluasi */}
          <section className="rounded-xl border border-[#E6DDD8] bg-white p-5 dark:border-[#31262A] dark:bg-[#1A1416] sm:p-6">
            <h2 className="text-lg font-bold text-[#1B1314] dark:text-[#F5F1EE]">
              4. Catatan & Evaluasi
            </h2>
            <p className="mt-0.5 text-sm text-[#625655] dark:text-[#B6A9A6]">
              Tuliskan temuan lapangan, kendala yang muncul, masukan perbaikan, serta evaluasi menyeluruh.
            </p>
            <div className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="findings-input"
                  className="mb-1.5 block text-sm font-medium text-[#1B1314] dark:text-[#F5F1EE]"
                >
                  Temuan & Kendala Selama Pengawasan
                </label>
                <textarea
                  id="findings-input"
                  rows={3}
                  value={findings}
                  onChange={(e) => setFindings(e.target.value)}
                  placeholder="Catat hal penting atau kendala teknis yang ditemukan di lapangan..."
                  className="w-full rounded-lg border border-[#E6DDD8] bg-white px-3.5 py-2.5 text-sm text-[#1B1314] placeholder:text-[#9B8C8A] focus:border-[#B91C1C] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/15 dark:border-[#31262A] dark:bg-[#140F11] dark:text-[#F5F1EE] dark:placeholder:text-[#7D6E6B] dark:focus:border-[#E5B53B]"
                />
              </div>
              <div>
                <label
                  htmlFor="recommendations-input"
                  className="mb-1.5 block text-sm font-medium text-[#1B1314] dark:text-[#F5F1EE]"
                >
                  Masukan & Rekomendasi Perbaikan
                </label>
                <textarea
                  id="recommendations-input"
                  rows={3}
                  value={recommendations}
                  onChange={(e) => setRecommendations(e.target.value)}
                  placeholder="Tuliskan saran konstruktif untuk tindak lanjut panitia..."
                  className="w-full rounded-lg border border-[#E6DDD8] bg-white px-3.5 py-2.5 text-sm text-[#1B1314] placeholder:text-[#9B8C8A] focus:border-[#B91C1C] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/15 dark:border-[#31262A] dark:bg-[#140F11] dark:text-[#F5F1EE] dark:placeholder:text-[#7D6E6B] dark:focus:border-[#E5B53B]"
                />
              </div>
              <div>
                <label
                  htmlFor="general-notes-input"
                  className="mb-1.5 block text-sm font-medium text-[#1B1314] dark:text-[#F5F1EE]"
                >
                  Catatan Evaluasi Umum
                </label>
                <textarea
                  id="general-notes-input"
                  rows={3}
                  value={generalNotes}
                  onChange={(e) => setGeneralNotes(e.target.value)}
                  placeholder="Ringkasan keseluruhan jalannya kegiatan atau kepanitiaan..."
                  className="w-full rounded-lg border border-[#E6DDD8] bg-white px-3.5 py-2.5 text-sm text-[#1B1314] placeholder:text-[#9B8C8A] focus:border-[#B91C1C] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/15 dark:border-[#31262A] dark:bg-[#140F11] dark:text-[#F5F1EE] dark:placeholder:text-[#7D6E6B] dark:focus:border-[#E5B53B]"
                />
              </div>
            </div>
          </section>

          {/* 5. Tanda Tangan Digital */}
          <section className="rounded-xl border border-[#E6DDD8] bg-white p-5 dark:border-[#31262A] dark:bg-[#1A1416] sm:p-6">
            <h2 className="text-lg font-bold text-[#1B1314] dark:text-[#F5F1EE]">
              5. Tanda Tangan Digital <span className="text-[#B91C1C]">*</span>
            </h2>
            <p className="mt-0.5 text-sm text-[#625655] dark:text-[#B6A9A6]">
              Tanda tangan Anda akan tercantum langsung pada arsip laporan dan dokumen PDF.
            </p>
            <div className="mt-4">
              <SignaturePad
                value={signatureDataUrl}
                onChange={setSignatureDataUrl}
                hasError={submitAttempted && !signatureDataUrl}
              />
            </div>
          </section>
        </div>

        {/* Sticky Live Scoring Sidebar (Desktop) */}
        <aside className="hidden lg:sticky lg:top-20 lg:block lg:col-span-4">
          <div className="overflow-hidden rounded-xl border border-[#E6DDD8] bg-white dark:border-[#31262A] dark:bg-[#1A1416]">
            <div
              aria-hidden="true"
              className="h-1 w-full bg-gradient-to-r from-[#8E1515] via-[#B91C1C] to-[#D4A017]"
            />
            <div className="p-6">
              <p className="text-xs font-medium text-[#625655] dark:text-[#B6A9A6]">
                Hasil Perhitungan Otomatis
              </p>

              <div className="mt-2 flex items-baseline gap-2">
                <span
                  data-testid="live-final-score"
                  className="font-mono text-5xl font-bold tracking-tight text-[#B91C1C] tabular-nums dark:text-[#E5B53B]"
                >
                  {formatScore(scoring.finalScore)}
                </span>
                <span className="font-mono text-sm text-[#625655] tabular-nums dark:text-[#B6A9A6]">
                  / {formatScore(rubric.scaleMax)}
                </span>
              </div>

              <div className="mt-2 flex items-center justify-between gap-2 text-sm">
                <span
                  data-testid="live-grade-label"
                  className={`font-semibold ${GRADE_TONE_CLASSES[scoring.gradeTone] || 'text-[#1B1314] dark:text-[#F5F1EE]'}`}
                >
                  Predikat {scoring.gradeLetter} · {scoring.gradeLabel}
                </span>
              </div>

              <p className="mt-1 text-xs text-[#625655] dark:text-[#B6A9A6]">
                {scoring.passed
                  ? `Memenuhi batas minimal (${formatScore(rubric.passingScore)})`
                  : `Di bawah batas minimal (${formatScore(rubric.passingScore)})`}
              </p>

              {/* Completion Bar */}
              <div className="mt-5">
                <div className="flex justify-between text-xs text-[#625655] dark:text-[#B6A9A6]">
                  <span>Kelengkapan pengisian</span>
                  <span className="font-mono font-medium tabular-nums">
                    {scoring.answeredItems}/{scoring.totalItems} ({progressPct}%)
                  </span>
                </div>
                <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#EFE7E3] dark:bg-[#2A2023]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#B91C1C] to-[#D4A017] transition-all duration-200"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>

              {/* Per-component Breakdown */}
              <div className="mt-6 space-y-2.5 border-t border-[#E6DDD8] pt-4 dark:border-[#31262A]">
                <p className="text-xs font-semibold text-[#625655] dark:text-[#B6A9A6]">
                  Rincian Komponen
                </p>
                {scoring.componentResults.map((c) => (
                  <div key={c.componentCode} className="space-y-1">
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="truncate font-medium text-[#1B1314] dark:text-[#F5F1EE]">
                        {c.componentCode}. {c.componentTitle}
                      </span>
                      <span className="shrink-0 font-mono font-semibold text-[#1B1314] tabular-nums dark:text-[#F5F1EE]">
                        {formatScore(c.normalizedScore)}
                      </span>
                    </div>
                    <div className="flex justify-between text-[11px] text-[#7D6E6B] dark:text-[#9C8D8A]">
                      <span>
                        {c.answeredCount}/{c.totalCount} butir
                        {rubric.formulaType === 'weighted_component' && ` · bobot ${formatScore(c.weight)}%`}
                      </span>
                      <span className="font-mono tabular-nums">
                        {rubric.formulaType === 'weighted_component'
                          ? `+${formatScore(c.weightedContribution)}`
                          : `${formatScore(c.rawTotal)}/${formatScore(c.maxTotal)}`}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <p className="mt-4 rounded-lg bg-[#FAF7F5] px-3 py-2 font-mono text-[11px] leading-relaxed text-[#625655] tabular-nums dark:bg-[#140F11] dark:text-[#B6A9A6]">
                {scoring.formulaSummary}
              </p>

              <button
                type="submit"
                disabled={submitting}
                className="mt-5 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#B91C1C] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#8E1515] disabled:opacity-60 dark:bg-[#DC2626] dark:hover:bg-[#B91C1C]"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Menyimpan...
                  </>
                ) : (
                  <>
                    <Save className="h-4 w-4" />
                    Simpan & Buat Laporan
                  </>
                )}
              </button>

              {!user && (
                <p className="mt-2.5 text-center text-xs text-[#625655] dark:text-[#B6A9A6]">
                  Saat menyimpan, Anda akan diminta masuk dengan akun Google agar arsip tersimpan aman.
                </p>
              )}
            </div>
          </div>
        </aside>
      </div>

      {/* Compact Mobile Bottom Action Strip (<= 64px height) */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E6DDD8] bg-white/95 px-4 py-2.5 backdrop-blur-md dark:border-[#31262A] dark:bg-[#161012]/95 lg:hidden">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] text-[#625655] dark:text-[#B6A9A6]">
              Nilai Akhir · {scoring.gradeLetter}
            </p>
            <p className="font-mono text-lg font-bold leading-tight text-[#B91C1C] tabular-nums dark:text-[#E5B53B]">
              {formatScore(scoring.finalScore)}{' '}
              <span className="text-xs font-normal text-[#625655] dark:text-[#B6A9A6]">
                / {formatScore(rubric.scaleMax)}
              </span>
            </p>
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-[42px] shrink-0 items-center gap-2 rounded-lg bg-[#B91C1C] px-4 py-2 text-sm font-semibold text-white whitespace-nowrap hover:bg-[#8E1515] disabled:opacity-60 dark:bg-[#DC2626]"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            Simpan Laporan
          </button>
        </div>
      </div>
    </form>
  );
}
