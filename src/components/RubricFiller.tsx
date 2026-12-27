import { useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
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
  Plus,
  Save,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  calculateEvaluatedPeopleSummary,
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
  type EvaluatedPersonInput,
  type Rubric,
  type RubricItem,
  type SubmissionAttachment,
  type SubmissionDetail,
} from '../lib/types.ts';
import { authFetch } from '../lib/firebase.ts';
import { adminFetch, getAdminToken } from '../lib/adminClient.ts';

interface RubricFillerProps {
  rubric: Rubric;
  availableRubrics: Rubric[];
  user: AuthUserProfile | null;
  isAdmin?: boolean;
  onSelectRubric: (rubric: Rubric) => void;
  onBack: () => void;
  onRequireSignIn: () => Promise<AuthUserProfile | null>;
  onSaved: (submission: SubmissionDetail) => void;
}

const GRADE_TONE_CLASSES: Record<string, string> = {
  emerald: 'text-teal-700 dark:text-teal-300',
  sky: 'text-[#287D8D] dark:text-[#7CD0DE]',
  amber: 'text-amber-700 dark:text-amber-300',
  rose: 'text-[#B84F80] dark:text-[#EC9BC1]',
};

const INPUT_BASE =
  'w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-[#15424E] placeholder:text-[#7FA2AD] transition-colors focus:border-[#63BAC9] focus:outline-none focus:ring-2 focus:ring-[#63BAC9]/25 dark:bg-[#0F2026] dark:text-[#EAF6F8] dark:placeholder:text-[#6B909B]';

export function RubricFiller({
  rubric,
  availableRubrics,
  user,
  isAdmin = false,
  onSelectRubric,
  onBack,
  onRequireSignIn,
  onSaved,
}: RubricFillerProps) {
  const todayStr = new Date().toISOString().slice(0, 10);
  const [assessorName, setAssessorName] = useState(user?.displayName || '');
  const [assessorNim, setAssessorNim] = useState('');
  const [assessmentDate, setAssessmentDate] = useState(todayStr);
  const [committeeName, setCommitteeName] = useState(rubric.category || '');
  const [singleScores, setSingleScores] = useState<Record<string, number>>({});
  const [singleItemNotes, setSingleItemNotes] = useState<Record<string, string>>({});
  const [people, setPeople] = useState<EvaluatedPersonInput[]>([]);
  const [activePersonId, setActivePersonId] = useState<string | null>(null);
  const [showAddPerson, setShowAddPerson] = useState(false);
  const [newPersonName, setNewPersonName] = useState('');
  const [newPersonRole, setNewPersonRole] = useState('');
  const [newEntryMode, setNewEntryMode] = useState<'rubric' | 'direct'>('rubric');
  const [newDirectScore, setNewDirectScore] = useState('');
  const [addPersonError, setAddPersonError] = useState('');
  const [openNoteKeys, setOpenNoteKeys] = useState<Record<string, boolean>>({});
  const [generalNotes, setGeneralNotes] = useState('');
  const [findings, setFindings] = useState('');
  const [recommendations, setRecommendations] = useState('');
  const [signatureDataUrl, setSignatureDataUrl] = useState('');
  const [activeSigId, setActiveSigId] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<SubmissionAttachment[]>([]);

  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [uploadError, setUploadError] = useState('');
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const newPersonInputRef = useRef<HTMLInputElement | null>(null);

  const isMultiPersonMode = people.length > 0;
  const activePerson = useMemo(() => {
    if (!isMultiPersonMode) return null;
    const picked = people.find((p) => p.id === activePersonId);
    if (picked && picked.entryMode !== 'direct') return picked;
    return people.find((p) => p.entryMode !== 'direct') ?? null;
  }, [isMultiPersonMode, people, activePersonId]);
  const activePersonIndex = activePerson ? people.findIndex((p) => p.id === activePerson.id) : -1;
  const activeSigPerson = useMemo(() => {
    if (!isMultiPersonMode) return null;
    return people.find((p) => p.id === activeSigId) ?? people[0];
  }, [isMultiPersonMode, people, activeSigId]);
  const activeSigIndex = activeSigPerson
    ? people.findIndex((p) => p.id === activeSigPerson.id)
    : -1;
  const scores = activePerson ? activePerson.scores : singleScores;
  const itemNotes = activePerson ? activePerson.itemNotes : singleItemNotes;

  const scoring = useMemo(
    () => calculateRubricScore(rubric, scores),
    [rubric, scores],
  );

  const peopleSummary = useMemo(
    () => (isMultiPersonMode ? calculateEvaluatedPeopleSummary(rubric, people) : null),
    [isMultiPersonMode, rubric, people],
  );

  const handleOpenAddPerson = () => {
    setShowAddPerson(true);
    setAddPersonError('');
    setNewEntryMode('rubric');
    setNewDirectScore('');
    setTimeout(() => newPersonInputRef.current?.focus(), 40);
  };

  const handleAddPerson = () => {
    const cleanName = newPersonName.trim();
    if (cleanName.length < 1) {
      setAddPersonError('Masukkan nama pengawas / penilai terlebih dahulu.');
      newPersonInputRef.current?.focus();
      return;
    }

    let parsedDirect: number | null = null;
    if (newEntryMode === 'direct') {
      const normalized = newDirectScore.trim().replace(',', '.');
      if (normalized === '') {
        setAddPersonError(`Masukkan nilai akhir (0–${formatScore(rubric.scaleMax)}) terlebih dahulu.`);
        return;
      }
      const num = Number(normalized);
      if (!Number.isFinite(num) || num < 0 || num > rubric.scaleMax) {
        setAddPersonError(`Nilai harus berupa angka antara 0 sampai ${formatScore(rubric.scaleMax)}.`);
        return;
      }
      parsedDirect = num;
    }

    const newId = `pengawas-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newEntry: EvaluatedPersonInput = {
      id: newId,
      name: cleanName,
      roleLabel: newPersonRole.trim(),
      entryMode: newEntryMode,
      directScore: newEntryMode === 'direct' ? parsedDirect : null,
      scores: {},
      itemNotes: {},
    };

    const primaryId = `pengawas-1-${Date.now()}`;
    const shouldSeedPrimary = people.length === 0;
    const primaryEntry: EvaluatedPersonInput = {
      id: primaryId,
      name: assessorName.trim() || 'Pengawas 1',
      roleLabel: assessorNim.trim(),
      entryMode: 'rubric',
      directScore: null,
      signatureDataUrl,
      scores: { ...singleScores },
      itemNotes: { ...singleItemNotes },
    };

    setPeople((prev) => {
      if (prev.length === 0) {
        return [primaryEntry, newEntry];
      }
      return [...prev, newEntry];
    });

    if (shouldSeedPrimary) {
      setActiveSigId(primaryId);
    }

    if (newEntryMode === 'direct') {
      // Keep focus on Pengawas 1 (or current rubric evaluator) while adding direct scores from Pengawas 2/3
      setActivePersonId((prevId) => (shouldSeedPrimary ? primaryId : prevId));
    } else {
      setActivePersonId(newId);
    }

    setNewPersonName('');
    setNewPersonRole('');
    setNewDirectScore('');
    setAddPersonError('');
    setShowAddPerson(false);
    setOpenNoteKeys({});
  };

  const handleUpdateDirectScore = (id: string, rawText: string) => {
    const normalized = rawText.trim().replace(',', '.');
    let nextVal: number | null = null;
    if (normalized !== '') {
      const parsed = Number(normalized);
      if (Number.isFinite(parsed)) {
        nextVal = Math.min(Math.max(parsed, 0), rubric.scaleMax);
      }
    }
    setPeople((prev) =>
      prev.map((p) => (p.id === id ? { ...p, directScore: nextVal } : p)),
    );
  };

  const handleUpdatePersonSignature = (id: string, dataUrl: string) => {
    setPeople((prev) => {
      const idx = prev.findIndex((p) => p.id === id);
      if (idx === 0) {
        setSignatureDataUrl(dataUrl);
      }
      return prev.map((p) => (p.id === id ? { ...p, signatureDataUrl: dataUrl } : p));
    });
  };

  const handleRemovePerson = (id: string) => {
    setPeople((prev) => {
      const next = prev.filter((p) => p.id !== id);
      // If down to 1 rubric-mode evaluator, smoothly restore back to single mode
      if (next.length === 1 && next[0].entryMode !== 'direct') {
        setSingleScores(next[0].scores);
        setSingleItemNotes(next[0].itemNotes);
        setSignatureDataUrl(next[0].signatureDataUrl || '');
        setActivePersonId(null);
        setActiveSigId(null);
        return [];
      }
      if (next.length === 0) {
        setActivePersonId(null);
        setActiveSigId(null);
      } else {
        if (activePersonId === id) {
          const nextRubric = next.find((p) => p.entryMode !== 'direct');
          setActivePersonId(nextRubric ? nextRubric.id : null);
        }
        if (activeSigId === id) {
          setActiveSigId(next[0].id);
        }
        // Keep top-level signatureDataUrl synced with whichever supervisor is now first
        setSignatureDataUrl(next[0].signatureDataUrl || '');
      }
      return next;
    });
    setOpenNoteKeys({});
  };

  const handleScoreChange = (item: RubricItem, rawVal: number | null) => {
    const key = getItemScoreKey(item);
    const applyUpdate = (prev: Record<string, number>) => {
      if (rawVal === null || !Number.isFinite(rawVal)) {
        const next = { ...prev };
        delete next[key];
        return next;
      }
      const clamped = Math.min(Math.max(rawVal, item.minScore), item.maxScore);
      return { ...prev, [key]: clamped };
    };

    if (activePerson) {
      setPeople((prev) =>
        prev.map((p) => (p.id === activePerson.id ? { ...p, scores: applyUpdate(p.scores) } : p)),
      );
    } else {
      setSingleScores(applyUpdate);
    }
  };

  const handleItemNoteChange = (key: string, note: string) => {
    if (activePerson) {
      setPeople((prev) =>
        prev.map((p) =>
          p.id === activePerson.id ? { ...p, itemNotes: { ...p.itemNotes, [key]: note } } : p,
        ),
      );
    } else {
      setSingleItemNotes((prev) => ({ ...prev, [key]: note }));
    }
  };

  const handleRubricSwitch = (newId: number) => {
    const target = availableRubrics.find((r) => r.id === newId);
    if (!target || target.id === rubric.id) return;
    setSingleScores({});
    setSingleItemNotes({});
    setPeople([]);
    setActivePersonId(null);
    setActiveSigId(null);
    setShowAddPerson(false);
    setNewPersonName('');
    setNewPersonRole('');
    setNewEntryMode('rubric');
    setNewDirectScore('');
    setOpenNoteKeys({});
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
    if (assessorName.trim().length < 2) errs.push('Nama lengkap pengawas wajib diisi.');
    if (assessorNim.trim().length < 3) errs.push('NIM wajib diisi.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(assessmentDate)) errs.push('Tanggal pengisian wajib dipilih.');

    if (isMultiPersonMode && peopleSummary) {
      if (peopleSummary.formulaError) {
        errs.push(`Rumus rubrik tidak valid: ${peopleSummary.formulaError}`);
      }
      if (peopleSummary.incompletePeople.length > 0) {
        const first = peopleSummary.incompletePeople[0];
        const firstRes = peopleSummary.peopleResults.find((p) => p.id === first.id);
        if (firstRes?.entryMode === 'direct') {
          errs.push(
            `Nilai akhir untuk pengawas "${first.name}" belum diisi (masukkan angka 0–${formatScore(rubric.scaleMax)}).`,
          );
        } else {
          setActivePersonId(first.id);
          errs.push(
            `Penilaian indikator untuk pengawas "${first.name}" belum lengkap (${first.missingCount} indikator wajib belum diisi: ${first.missingCodes.slice(0, 4).join(', ')}${first.missingCodes.length > 4 ? ', ...' : ''}).`,
          );
        }
      }
    } else {
      if (scoring.formulaError) errs.push(`Rumus rubrik tidak valid: ${scoring.formulaError}`);
      if (scoring.requiredMissing.length > 0) {
        errs.push(
          `Masih ada ${scoring.requiredMissing.length} indikator wajib yang belum diberi nilai (${scoring.requiredMissing.slice(0, 4).join(', ')}${scoring.requiredMissing.length > 4 ? ', ...' : ''}).`,
        );
      }
    }
    if (isMultiPersonMode && people.length > 0) {
      const primarySig = people[0].signatureDataUrl || signatureDataUrl;
      if (!primarySig) {
        setActiveSigId(people[0].id);
        errs.push(`Tanda tangan digital untuk Pengawas 1 (${people[0].name}) wajib dibubuhkan sebelum menyimpan.`);
      }
    } else if (!signatureDataUrl) {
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

    const useAdminSession = isAdmin && Boolean(getAdminToken());
    if (!useAdminSession) {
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
    }

    setSubmitting(true);
    try {
      const fetcher = useAdminSession ? adminFetch : authFetch;
      const response = await fetcher('/api/submissions', {
        method: 'POST',
        body: JSON.stringify({
          rubricId: rubric.id,
          assessorName: assessorName.trim(),
          assessorNim: assessorNim.trim(),
          assessmentDate,
          committeeName: committeeName.trim() || rubric.category || '',
          scores,
          itemNotes,
          ...(isMultiPersonMode ? { evaluatedPeople: people } : {}),
          generalNotes,
          findings,
          recommendations,
          signatureDataUrl: isMultiPersonMode ? (people[0]?.signatureDataUrl || signatureDataUrl) : signatureDataUrl,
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
    <form onSubmit={handleSubmit} className="pb-24 lg:pb-6">
      {/* Top Context Row */}
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <motion.button
            whileHover={{ x: -2 }}
            whileTap={{ scale: 0.97 }}
            type="button"
            onClick={onBack}
            className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-[#4C717B] transition-colors hover:text-[#15424E] dark:text-[#9FC2CC] dark:hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            Kembali ke Pilihan Jabatan ({rubric.category || 'Daftar'})
          </motion.button>
          <p className="text-xs font-medium text-[#4C717B] dark:text-[#9FC2CC]">
            <span className="font-mono font-semibold text-[#287D8D] dark:text-[#7CD0DE]">
              {rubric.code}
            </span>
            <span className="mx-2" aria-hidden="true">·</span>
            {rubric.category}
            <span className="mx-2" aria-hidden="true">·</span>
            {formulaInfo?.name}
          </p>
          <h1 className="mt-1 font-serif-display text-2xl font-bold tracking-tight text-[#15424E] dark:text-[#EAF6F8] sm:text-3xl">
            {rubric.title}
          </h1>
          {rubric.description && (
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-[#4C717B] dark:text-[#9FC2CC]">
              {rubric.description}
            </p>
          )}
        </div>

        {availableRubrics.length > 1 && (
          <div className="w-full shrink-0 sm:w-64">
            <label
              htmlFor="switch-rubric"
              className="mb-1 block text-xs font-semibold text-[#3C6470] dark:text-[#A8CCD6]"
            >
              Ganti Jabatan / Divisi
            </label>
            <select
              id="switch-rubric"
              value={rubric.id}
              onChange={(e) => handleRubricSwitch(Number(e.target.value))}
              className="w-full rounded-xl border border-[#CCE5EB] bg-white px-3 py-2 text-sm text-[#15424E] focus:border-[#63BAC9] focus:outline-none focus:ring-2 focus:ring-[#63BAC9]/25 dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#EAF6F8]"
            >
              {availableRubrics.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title} ({r.code})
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
          className="mb-6 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-200"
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
          {/* 1. Identitas Pengawas */}
          <section className="overflow-hidden rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] dark:border-[#274B58] dark:bg-[#18333D]">
            <div className="h-1 w-full bg-[#63BAC9]" aria-hidden="true" />
            <div className="p-5 sm:p-6">
              <h2 className="font-serif-display text-xl font-bold text-[#15424E] dark:text-[#EAF6F8]">
                1. Identitas Pengawas
              </h2>
              <p className="mt-0.5 text-sm text-[#4C717B] dark:text-[#9FC2CC]">
                Lengkapi data pengawas sebagai bagian resmi laporan pengawasan HMPGSD XIII.
              </p>
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="assessor-name"
                    className="mb-1.5 block text-sm font-medium text-[#15424E] dark:text-[#EAF6F8]"
                  >
                    Nama Lengkap Pengawas <span className="text-[#C46390]">*</span>
                  </label>
                  <input
                    id="assessor-name"
                    type="text"
                    value={assessorName}
                    onChange={(e) => setAssessorName(e.target.value)}
                    placeholder="Contoh: Nadia Rahmawati"
                    className={`${INPUT_BASE} ${
                      submitAttempted && assessorName.trim().length < 2
                        ? 'border-rose-400 dark:border-rose-500'
                        : 'border-[#CCE5EB] dark:border-[#274B58]'
                    }`}
                  />
                </div>
                <div>
                  <label
                    htmlFor="assessor-nim"
                    className="mb-1.5 block text-sm font-medium text-[#15424E] dark:text-[#EAF6F8]"
                  >
                    NIM <span className="text-[#C46390]">*</span>
                  </label>
                  <input
                    id="assessor-nim"
                    type="text"
                    value={assessorNim}
                    onChange={(e) => setAssessorNim(e.target.value)}
                    placeholder="Contoh: 2305112"
                    className={`${INPUT_BASE} font-mono placeholder:font-sans ${
                      submitAttempted && assessorNim.trim().length < 3
                        ? 'border-rose-400 dark:border-rose-500'
                        : 'border-[#CCE5EB] dark:border-[#274B58]'
                    }`}
                  />
                </div>
                <div>
                  <label
                    htmlFor="assessment-date"
                    className="mb-1.5 block text-sm font-medium text-[#15424E] dark:text-[#EAF6F8]"
                  >
                    Tanggal Pengisian <span className="text-[#C46390]">*</span>
                  </label>
                  <input
                    id="assessment-date"
                    type="date"
                    value={assessmentDate}
                    onChange={(e) => setAssessmentDate(e.target.value)}
                    className={`${INPUT_BASE} border-[#CCE5EB] dark:border-[#274B58]`}
                  />
                </div>
                <div>
                  <label
                    htmlFor="committee-name"
                    className="mb-1.5 block text-sm font-medium text-[#15424E] dark:text-[#EAF6F8]"
                  >
                    Nama Kegiatan / Kepanitiaan
                  </label>
                  <input
                    id="committee-name"
                    type="text"
                    value={committeeName}
                    onChange={(e) => setCommitteeName(e.target.value)}
                    placeholder="Contoh: Open Recruitment x Open House"
                    className={`${INPUT_BASE} border-[#CCE5EB] dark:border-[#274B58]`}
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Daftar Pengawas / Penilai (manual + button) */}
          <section className="overflow-hidden rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] dark:border-[#274B58] dark:bg-[#18333D]">
            <div className="h-1 w-full bg-[#D87EA7]" aria-hidden="true" />
            <div className="p-5 sm:p-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-nowrap sm:items-center sm:justify-between">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#63BAC9] text-white shadow-sm">
                    <Users className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-serif-display text-lg font-bold text-[#15424E] dark:text-[#EAF6F8]">
                      Pengawas / Penilai & Nilai Akhir
                    </h2>
                    <p className="text-xs text-[#4C717B] dark:text-[#9FC2CC]">
                      {isMultiPersonMode
                        ? `${people.length} pengawas tercatat · Nilai Akhir otomatis = Σ Nilai setiap pengawas ÷ Σ Pengawas.`
                        : 'Opsional: tambahkan pengawas ke-2, ke-3, dst. untuk ikut menilai indikator atau langsung memasukkan nilainya.'}
                    </p>
                  </div>
                </div>
                <motion.button
                  whileHover={{ scale: 1.03 }}
                  whileTap={{ scale: 0.95 }}
                  type="button"
                  onClick={handleOpenAddPerson}
                  data-testid="add-person-button"
                  aria-label="Tambah pengawas atau nilai penilai lain"
                  className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-[#D87EA7] px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#C46390] whitespace-nowrap"
                >
                  <Plus className="h-4 w-4 stroke-[2.5]" />
                  <span>Tambah Pengawas</span>
                </motion.button>
              </div>

              {showAddPerson && (
                <div className="mt-4 rounded-xl border border-[#CCE5EB] bg-white p-3.5 dark:border-[#274B58] dark:bg-[#0F2026]">
                  {/* Mode toggle: isi indikator vs input nilai langsung */}
                  <div className="mb-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setNewEntryMode('rubric');
                        setAddPersonError('');
                      }}
                      data-testid="mode-rubric-button"
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                        newEntryMode === 'rubric'
                          ? 'bg-[#63BAC9] text-white shadow-xs'
                          : 'border border-[#CCE5EB] bg-[#EFF9FB] text-[#3C6470] hover:bg-[#DFF2F6] dark:border-[#274B58] dark:bg-[#18333D] dark:text-[#A8CCD6]'
                      }`}
                    >
                      Isi Indikator Rubrik
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setNewEntryMode('direct');
                        setAddPersonError('');
                      }}
                      data-testid="mode-direct-button"
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                        newEntryMode === 'direct'
                          ? 'bg-[#D87EA7] text-white shadow-xs'
                          : 'border border-[#CCE5EB] bg-[#EFF9FB] text-[#3C6470] hover:bg-[#DFF2F6] dark:border-[#274B58] dark:bg-[#18333D] dark:text-[#A8CCD6]'
                      }`}
                    >
                      Input Nilai Langsung
                    </button>
                  </div>

                  <p className="mb-3 text-[11px] text-[#4C717B] dark:text-[#9FC2CC]">
                    {newEntryMode === 'rubric'
                      ? 'Pengawas baru dapat ikut mengisi skor setiap indikator pada rubrik ini secara terpisah.'
                      : `Langsung masukkan Nilai (N) antara 0–${formatScore(rubric.scaleMax)} dari pengawas ke-2/ke-3 agar Nilai Akhir langsung terhitung.`}
                  </p>

                  <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
                    <div className="flex-1">
                      <label
                        htmlFor="new-person-name"
                        className="mb-1 block text-xs font-semibold text-[#15424E] dark:text-[#EAF6F8]"
                      >
                        Nama Pengawas / Penilai <span className="text-[#C46390]">*</span>
                      </label>
                      <input
                        ref={newPersonInputRef}
                        id="new-person-name"
                        type="text"
                        value={newPersonName}
                        onChange={(e) => {
                          setNewPersonName(e.target.value);
                          if (addPersonError) setAddPersonError('');
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddPerson();
                          }
                        }}
                        placeholder="Contoh: Raka Pratama"
                        className={`${INPUT_BASE} border-[#CCE5EB] py-2 dark:border-[#274B58]`}
                      />
                    </div>
                    <div className="sm:w-40">
                      <label
                        htmlFor="new-person-role"
                        className="mb-1 block text-xs font-semibold text-[#15424E] dark:text-[#EAF6F8]"
                      >
                        NIM / Peran (Opsional)
                      </label>
                      <input
                        id="new-person-role"
                        type="text"
                        value={newPersonRole}
                        onChange={(e) => setNewPersonRole(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddPerson();
                          }
                        }}
                        placeholder="Mis. 2305118"
                        className={`${INPUT_BASE} border-[#CCE5EB] py-2 dark:border-[#274B58]`}
                      />
                    </div>
                    {newEntryMode === 'direct' && (
                      <div className="sm:w-32">
                        <label
                          htmlFor="new-person-direct-score"
                          className="mb-1 block text-xs font-semibold text-[#15424E] dark:text-[#EAF6F8]"
                        >
                          Nilai (0–{formatScore(rubric.scaleMax)}) <span className="text-[#C46390]">*</span>
                        </label>
                        <input
                          id="new-person-direct-score"
                          type="number"
                          min={0}
                          max={rubric.scaleMax}
                          step="any"
                          value={newDirectScore}
                          onChange={(e) => {
                            setNewDirectScore(e.target.value);
                            if (addPersonError) setAddPersonError('');
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddPerson();
                            }
                          }}
                          placeholder="Mis. 85"
                          className={`${INPUT_BASE} border-[#CCE5EB] py-2 font-mono tabular-nums dark:border-[#274B58]`}
                        />
                      </div>
                    )}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleAddPerson}
                        data-testid="confirm-add-person"
                        className="inline-flex min-h-[38px] items-center justify-center rounded-xl bg-[#63BAC9] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#49A5B6] whitespace-nowrap"
                      >
                        Tambahkan
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowAddPerson(false);
                          setNewPersonName('');
                          setNewPersonRole('');
                          setNewDirectScore('');
                          setAddPersonError('');
                        }}
                        aria-label="Batal tambah pengawas"
                        className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-xl border border-[#CCE5EB] text-[#4C717B] transition-colors hover:bg-[#EFF9FB] dark:border-[#274B58] dark:text-[#9FC2CC]"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  {addPersonError && (
                    <p className="mt-1.5 text-xs font-medium text-rose-700 dark:text-rose-300">
                      {addPersonError}
                    </p>
                  )}
                </div>
              )}

              {peopleSummary && peopleSummary.peopleResults.length > 0 && (
                <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
                  {peopleSummary.peopleResults.map((person, idx) => {
                    const isDirect = person.entryMode === 'direct';
                    const isSelected = !isDirect && activePerson?.id === person.id;
                    const badgeLabel = `P${idx + 1}`;
                    const isRose = idx % 2 === 1;
                    return (
                      <div
                        key={person.id}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 transition-all ${
                          isSelected
                            ? 'border-[#D87EA7] bg-white ring-2 ring-[#D87EA7]/25 dark:border-[#D87EA7] dark:bg-[#0F2026]'
                            : 'border-[#CCE5EB] bg-white/80 hover:border-[#63BAC9] dark:border-[#274B58] dark:bg-[#0F2026]/80'
                        }`}
                      >
                        {isDirect ? (
                          <div className="flex min-w-0 flex-1 items-center gap-2.5">
                            <span
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xs font-bold text-white ${
                                isRose ? 'bg-[#D87EA7]' : 'bg-[#63BAC9]'
                              }`}
                            >
                              {badgeLabel}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-bold text-[#15424E] dark:text-[#EAF6F8]">
                                {person.name}
                              </p>
                              <p className="truncate text-[11px] text-[#4C717B] dark:text-[#9FC2CC]">
                                {person.roleLabel ? `${person.roleLabel} · ` : ''}
                                Nilai langsung
                                {person.signatureDataUrl ? ' · TTD ✓' : ''}
                              </p>
                            </div>
                            <div className="flex shrink-0 flex-col items-end gap-0.5">
                              <input
                                type="number"
                                min={0}
                                max={rubric.scaleMax}
                                step="any"
                                aria-label={`Nilai langsung untuk ${person.name}`}
                                value={person.directScore ?? ''}
                                onChange={(e) => handleUpdateDirectScore(person.id, e.target.value)}
                                className="w-16 rounded-lg border border-[#CCE5EB] bg-[#F7FCFD] px-2 py-1 text-right font-mono text-sm font-bold text-[#15424E] tabular-nums focus:border-[#D87EA7] focus:outline-none dark:border-[#274B58] dark:bg-[#18333D] dark:text-[#EAF6F8]"
                              />
                              <span className="text-[10px] font-semibold text-[#C46390] dark:text-[#E69EC0]">
                                {person.answeredItems > 0 ? `Predikat ${person.gradeLetter}` : 'Belum diisi'}
                              </span>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setActivePersonId(person.id);
                              setOpenNoteKeys({});
                            }}
                            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                          >
                            <span
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xs font-bold text-white ${
                                isRose ? 'bg-[#D87EA7]' : 'bg-[#63BAC9]'
                              }`}
                            >
                              {badgeLabel}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-bold text-[#15424E] dark:text-[#EAF6F8]">
                                {person.name}
                              </span>
                              <span className="block truncate text-[11px] text-[#4C717B] tabular-nums dark:text-[#9FC2CC]">
                                {person.roleLabel ? `${person.roleLabel} · ` : ''}
                                {person.answeredItems}/{person.totalItems} indikator
                                {person.signatureDataUrl ? ' · TTD ✓' : ''}
                              </span>
                            </span>
                            <span className="shrink-0 text-right">
                              <span className="block font-mono text-base font-bold leading-none text-[#15424E] tabular-nums dark:text-[#EAF6F8]">
                                {person.answeredItems > 0 ? formatScore(person.finalScore) : '—'}
                              </span>
                              <span className="mt-0.5 block text-[11px] font-semibold text-[#C46390] dark:text-[#E69EC0]">
                                {person.answeredItems > 0 ? `Predikat ${person.gradeLetter}` : 'Belum dinilai'}
                              </span>
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemovePerson(person.id)}
                          aria-label={`Hapus ${person.name}`}
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#7FA2AD] transition-colors hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/40 dark:hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* 2. Komponen & Indikator Penilaian */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-serif-display text-xl font-bold text-[#15424E] dark:text-[#EAF6F8]">
                  2. Penilaian Indikator
                </h2>
                {activePerson && (
                  <span className="rounded-full bg-[#D87EA7]/15 px-3 py-0.5 text-xs font-semibold text-[#B84F80] dark:bg-[#D87EA7]/20 dark:text-[#EC9BC1]">
                    Pengawas {activePersonIndex + 1}: {activePerson.name}
                    {activePerson.roleLabel ? ` (${activePerson.roleLabel})` : ''}
                  </span>
                )}
              </div>
              <span className="font-mono text-xs font-medium text-[#4C717B] tabular-nums dark:text-[#9FC2CC]">
                {scoring.answeredItems} / {scoring.totalItems} terisi
              </span>
            </div>

            {rubric.components.map((comp, cIdx) => {
              const compResult = scoring.componentResults[cIdx];
              const isRose = cIdx % 2 === 1;
              return (
                <div
                  key={comp.id ?? `${comp.code}-${cIdx}`}
                  className="overflow-hidden rounded-2xl border border-[#CCE5EB] bg-white dark:border-[#274B58] dark:bg-[#132830]"
                >
                  <div
                    className={`h-1 w-full ${isRose ? 'bg-[#D87EA7]' : 'bg-[#63BAC9]'}`}
                    aria-hidden="true"
                  />
                  <div className="flex flex-col justify-between gap-2 border-b border-[#D9ECF0] bg-[#EFF9FB] px-5 py-4 dark:border-[#23434E] dark:bg-[#18333D] sm:flex-row sm:items-center sm:px-6">
                    <div>
                      <h3 className="text-base font-bold text-[#15424E] dark:text-[#EAF6F8]">
                        {comp.code}. {comp.title}
                      </h3>
                      {comp.description && (
                        <p className="mt-0.5 text-xs text-[#4C717B] dark:text-[#9FC2CC]">
                          {comp.description}
                        </p>
                      )}
                    </div>
                    <div className="shrink-0 font-mono text-xs text-[#4C717B] tabular-nums dark:text-[#9FC2CC] sm:text-right">
                      <span>
                        Skor {formatScore(compResult?.rawTotal ?? 0)}/{formatScore(compResult?.maxTotal ?? 0)}
                      </span>
                      <span className="mx-2" aria-hidden="true">·</span>
                      <span className="font-semibold text-[#B84F80] dark:text-[#EC9BC1]">
                        Nilai {formatScore(compResult?.normalizedScore ?? 0)}
                      </span>
                    </div>
                  </div>

                  <div className="divide-y divide-[#D9ECF0] dark:divide-[#23434E]">
                    {comp.items.map((item) => {
                      const key = getItemScoreKey(item);
                      const val = scores[key];
                      const isMissing = submitAttempted && item.isRequired && val === undefined;
                      const noteOpen = Boolean(openNoteKeys[key]) || Boolean(itemNotes[key]);

                      return (
                        <div key={key} className="px-5 py-4 transition-colors hover:bg-[#F7FCFD] dark:hover:bg-[#17303A] sm:px-6">
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                            <div className="min-w-0 flex-1">
                              <p className="whitespace-pre-line text-sm font-semibold leading-snug text-[#15424E] dark:text-[#EAF6F8]">
                                <span className="mr-2 font-mono text-xs font-bold text-[#287D8D] dark:text-[#7CD0DE]">
                                  {item.code}
                                </span>
                                {item.indicator}
                                {item.isRequired && (
                                  <span className="ml-1 text-[#C46390]" aria-hidden="true">
                                    *
                                  </span>
                                )}
                              </p>
                              {item.guidance && (
                                <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-[#4C717B] dark:text-[#9FC2CC]">
                                  {item.guidance}
                                </p>
                              )}
                              {val !== undefined && (
                                <p className="mt-1.5 font-mono text-[11px] font-semibold text-[#287D8D] tabular-nums dark:text-[#7CD0DE]">
                                  Skor dipilih: {formatScore(val)} / {formatScore(item.maxScore)}
                                </p>
                              )}
                              {isMissing && (
                                <p className="mt-1 text-xs font-medium text-rose-700 dark:text-rose-300">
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
                                      <motion.button
                                        key={n}
                                        whileHover={{ y: -2 }}
                                        whileTap={{ scale: 0.9 }}
                                        type="button"
                                        role="radio"
                                        aria-checked={selected}
                                        aria-label={`Skor ${n} untuk indikator ${item.code}`}
                                        onClick={() => handleScoreChange(item, n)}
                                        className={`flex h-10 w-10 items-center justify-center rounded-xl border font-mono text-sm font-bold tabular-nums transition-colors ${
                                          selected
                                            ? 'border-[#D87EA7] bg-[#D87EA7] text-white shadow-sm'
                                            : isMissing
                                              ? 'border-rose-400 bg-white text-[#15424E] hover:bg-rose-50 dark:border-rose-500 dark:bg-[#0F2026] dark:text-[#EAF6F8]'
                                              : 'border-[#CCE5EB] bg-[#EFF9FB] text-[#15424E] hover:border-[#63BAC9] hover:bg-[#DCF1F5] dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#EAF6F8] dark:hover:border-[#63BAC9] dark:hover:bg-[#1A3944]'
                                        }`}
                                      >
                                        {n}
                                      </motion.button>
                                    );
                                  })}
                                </div>
                              ) : item.inputType === 'checkbox' ? (
                                <motion.button
                                  whileTap={{ scale: 0.95 }}
                                  type="button"
                                  onClick={() =>
                                    handleScoreChange(
                                      item,
                                      val === item.maxScore ? item.minScore : item.maxScore,
                                    )
                                  }
                                  className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap ${
                                    val === item.maxScore
                                      ? 'border-[#63BAC9] bg-[#63BAC9] text-white'
                                      : 'border-[#CCE5EB] bg-[#EFF9FB] text-[#4C717B] hover:bg-[#DCF1F5] dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#9FC2CC]'
                                  }`}
                                >
                                  <CheckCircle2 className="h-4 w-4" />
                                  {val === item.maxScore ? 'Terpenuhi' : 'Belum'}
                                </motion.button>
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
                                    className={`w-24 rounded-xl border bg-white px-3 py-2 text-right font-mono text-sm text-[#15424E] tabular-nums focus:border-[#63BAC9] focus:outline-none focus:ring-2 focus:ring-[#63BAC9]/25 dark:bg-[#0F2026] dark:text-[#EAF6F8] ${
                                      isMissing
                                        ? 'border-rose-400 dark:border-rose-500'
                                        : 'border-[#CCE5EB] dark:border-[#274B58]'
                                    }`}
                                  />
                                  <span className="font-mono text-xs text-[#4C717B] tabular-nums dark:text-[#9FC2CC]">
                                    / {formatScore(item.maxScore)}
                                  </span>
                                </div>
                              )}
                              {rubric.formulaType === 'weighted_item' && (
                                <p className="mt-1 text-right font-mono text-[11px] text-[#4C717B] tabular-nums dark:text-[#9FC2CC]">
                                  Bobot butir: {formatScore(item.weight)}%
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="mt-2.5">
                            <button
                              type="button"
                              onClick={() =>
                                setOpenNoteKeys((prev) => ({ ...prev, [key]: !noteOpen }))
                              }
                              className="inline-flex items-center gap-1 text-xs font-medium text-[#4C717B] transition-colors hover:text-[#B84F80] dark:text-[#9FC2CC] dark:hover:text-[#EC9BC1]"
                            >
                              {noteOpen ? (
                                <ChevronUp className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5" />
                              )}
                              {itemNotes[key] ? 'Ubah keterangan butir' : 'Tambah keterangan singkat'}
                            </button>
                            {noteOpen && (
                              <input
                                type="text"
                                value={itemNotes[key] || ''}
                                onChange={(e) => handleItemNoteChange(key, e.target.value)}
                                placeholder="Contoh: Briefing dimulai terlambat 10 menit karena kendala audio."
                                className="mt-2 w-full rounded-xl border border-[#CCE5EB] bg-[#EFF9FB] px-3 py-2 text-xs text-[#15424E] placeholder:text-[#7FA2AD] focus:border-[#63BAC9] focus:bg-white focus:outline-none dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#EAF6F8]"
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
          <section className="overflow-hidden rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] dark:border-[#274B58] dark:bg-[#18333D]">
            <div className="h-1 w-full bg-[#D87EA7]" aria-hidden="true" />
            <div className="p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="font-serif-display text-xl font-bold text-[#15424E] dark:text-[#EAF6F8]">
                    3. Dokumentasi & Bukti Pendukung
                  </h2>
                  <p className="mt-0.5 text-sm text-[#4C717B] dark:text-[#9FC2CC]">
                    Unggah foto kegiatan (JPG, PNG, WebP) atau berkas PDF (maks. {MAX_ATTACHMENTS} file).
                  </p>
                </div>
                <span className="font-mono text-xs text-[#4C717B] tabular-nums dark:text-[#9FC2CC]">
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
                  className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed px-4 py-7 text-center transition-colors ${
                    attachments.length >= MAX_ATTACHMENTS
                      ? 'cursor-not-allowed border-[#CCE5EB] bg-white/60 opacity-60 dark:border-[#274B58] dark:bg-[#0F2026]'
                      : 'border-[#8AC1CD] bg-white hover:border-[#D87EA7] hover:bg-[#FDF5F9] dark:border-[#36606E] dark:bg-[#0F2026] dark:hover:border-[#D87EA7] dark:hover:bg-[#1B2C38]'
                  }`}
                >
                  {uploading ? (
                    <Loader2 className="h-6 w-6 animate-spin text-[#D87EA7]" />
                  ) : (
                    <ImagePlus className="h-6 w-6 text-[#D87EA7]" />
                  )}
                  <span className="mt-2 text-sm font-semibold text-[#15424E] dark:text-[#EAF6F8]">
                    {uploading ? 'Memproses file...' : 'Pilih foto bersama atau dokumen PDF'}
                  </span>
                  <span className="mt-0.5 text-xs text-[#4C717B] dark:text-[#9FC2CC]">
                    Foto otomatis dioptimalkan agar tampil rapi di lembar Foto Bersama pada PDF resmi.
                  </span>
                </label>

                {uploadError && (
                  <p className="mt-2 text-xs font-medium text-rose-700 dark:text-rose-300">
                    {uploadError}
                  </p>
                )}

                {attachments.length > 0 && (
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    {attachments.map((att, idx) => (
                      <div
                        key={`${att.fileName}-${idx}`}
                        className="overflow-hidden rounded-xl border border-[#CCE5EB] bg-white dark:border-[#274B58] dark:bg-[#0F2026]"
                      >
                        {att.mimeType.startsWith('image/') ? (
                          <img
                            src={att.dataBase64}
                            alt={att.fileName}
                            className="h-36 w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-36 items-center justify-center bg-[#EFF9FB] text-[#287D8D] dark:bg-[#18333D] dark:text-[#7CD0DE]">
                            <div className="flex flex-col items-center gap-1.5 px-3 text-center">
                              <FileText className="h-8 w-8" />
                              <span className="line-clamp-1 text-xs font-medium">{att.fileName}</span>
                            </div>
                          </div>
                        )}
                        <div className="space-y-2 p-3">
                          <div className="flex items-center justify-between gap-2 text-xs text-[#4C717B] dark:text-[#9FC2CC]">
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
                              className="min-w-0 flex-1 rounded-lg border border-[#CCE5EB] bg-white px-2.5 py-1.5 text-xs text-[#15424E] focus:border-[#63BAC9] focus:outline-none dark:border-[#274B58] dark:bg-[#132830] dark:text-[#EAF6F8]"
                            />
                            <button
                              type="button"
                              aria-label={`Hapus lampiran ${att.fileName}`}
                              onClick={() =>
                                setAttachments((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#CCE5EB] text-rose-700 hover:bg-rose-50 dark:border-[#274B58] dark:text-rose-300 dark:hover:bg-rose-950/40"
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
            </div>
          </section>

          {/* 4. Catatan & Evaluasi */}
          <section className="overflow-hidden rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] dark:border-[#274B58] dark:bg-[#18333D]">
            <div className="h-1 w-full bg-[#63BAC9]" aria-hidden="true" />
            <div className="p-5 sm:p-6">
              <h2 className="font-serif-display text-xl font-bold text-[#15424E] dark:text-[#EAF6F8]">
                4. Catatan & Evaluasi
              </h2>
              <p className="mt-0.5 text-sm text-[#4C717B] dark:text-[#9FC2CC]">
                Tuliskan temuan lapangan, masukan perbaikan, serta catatan penting pengawasan.
              </p>
              <div className="mt-4 space-y-4">
                <div>
                  <label
                    htmlFor="findings-input"
                    className="mb-1.5 block text-sm font-medium text-[#15424E] dark:text-[#EAF6F8]"
                  >
                    Temuan & Kendala Selama Pengawasan
                  </label>
                  <textarea
                    id="findings-input"
                    rows={3}
                    value={findings}
                    onChange={(e) => setFindings(e.target.value)}
                    placeholder="Catat hal penting atau kendala teknis yang ditemukan di lapangan..."
                    className={`${INPUT_BASE} border-[#CCE5EB] dark:border-[#274B58]`}
                  />
                </div>
                <div>
                  <label
                    htmlFor="recommendations-input"
                    className="mb-1.5 block text-sm font-medium text-[#15424E] dark:text-[#EAF6F8]"
                  >
                    Masukan & Rekomendasi Perbaikan
                  </label>
                  <textarea
                    id="recommendations-input"
                    rows={3}
                    value={recommendations}
                    onChange={(e) => setRecommendations(e.target.value)}
                    placeholder="Tuliskan saran konstruktif untuk tindak lanjut panitia..."
                    className={`${INPUT_BASE} border-[#CCE5EB] dark:border-[#274B58]`}
                  />
                </div>
                <div>
                  <label
                    htmlFor="general-notes-input"
                    className="mb-1.5 block text-sm font-medium text-[#15424E] dark:text-[#EAF6F8]"
                  >
                    Catatan Penting / Evaluasi Umum
                  </label>
                  <textarea
                    id="general-notes-input"
                    rows={3}
                    value={generalNotes}
                    onChange={(e) => setGeneralNotes(e.target.value)}
                    placeholder="Ringkasan keseluruhan jalannya kegiatan atau kinerja jabatan..."
                    className={`${INPUT_BASE} border-[#CCE5EB] dark:border-[#274B58]`}
                  />
                </div>
              </div>
            </div>
          </section>

          {/* 5. Tanda Tangan Digital */}
          <section className="overflow-hidden rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] dark:border-[#274B58] dark:bg-[#18333D]">
            <div className="h-1 w-full bg-[#D87EA7]" aria-hidden="true" />
            <div className="p-5 sm:p-6">
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-nowrap sm:items-start sm:justify-between sm:gap-4">
                <div className="min-w-0 flex-1">
                  <h2 className="font-serif-display text-xl font-bold text-[#15424E] dark:text-[#EAF6F8]">
                    {isMultiPersonMode
                      ? '5. Tanda Tangan Digital Pengawas'
                      : '5. Tanda Tangan Digital'}{' '}
                    <span className="text-[#C46390]">*</span>
                  </h2>
                  <p className="mt-0.5 text-sm text-[#4C717B] dark:text-[#9FC2CC]">
                    {isMultiPersonMode
                      ? 'Pilih masing-masing pengawas untuk membubuhkan tanda tangan digital sebagai validasi pada laporan dan PDF resmi.'
                      : 'Bubuhkan tanda tangan Anda sebagai validasi hasil penilaian pada laporan dan dokumen PDF resmi.'}
                  </p>
                </div>
                {isMultiPersonMode && (
                  <span className="shrink-0 self-start whitespace-nowrap rounded-lg border border-[#CCE5EB] bg-white px-2.5 py-1 font-mono text-xs font-semibold text-[#287D8D] tabular-nums dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#7CD0DE]">
                    {people.filter((p) => Boolean(p.signatureDataUrl)).length} / {people.length} TTD
                  </span>
                )}
              </div>

              {isMultiPersonMode && activeSigPerson ? (
                <div className="mt-4 space-y-3">
                  <div
                    role="tablist"
                    aria-label="Pilih pengawas untuk tanda tangan digital"
                    className="flex flex-wrap gap-2"
                  >
                    {people.map((person, idx) => {
                      const isActive = activeSigPerson.id === person.id;
                      const isSigned = Boolean(person.signatureDataUrl);
                      const isPrimary = idx === 0;
                      return (
                        <button
                          key={person.id}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          data-testid={`sig-tab-${idx + 1}`}
                          onClick={() => setActiveSigId(person.id)}
                          className={`inline-flex min-h-[38px] items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all ${
                            isActive
                              ? 'border-[#D87EA7] bg-white text-[#15424E] ring-2 ring-[#D87EA7]/25 dark:border-[#D87EA7] dark:bg-[#0F2026] dark:text-[#EAF6F8]'
                              : 'border-[#CCE5EB] bg-white/75 text-[#4C717B] hover:border-[#63BAC9] dark:border-[#274B58] dark:bg-[#0F2026]/60 dark:text-[#9FC2CC]'
                          }`}
                        >
                          <span
                            className={`flex h-5 w-5 items-center justify-center rounded-md text-[10px] font-bold text-white ${
                              idx % 2 === 1 ? 'bg-[#D87EA7]' : 'bg-[#63BAC9]'
                            }`}
                          >
                            P{idx + 1}
                          </span>
                          <span className="max-w-[140px] truncate">{person.name}</span>
                          {isSigned ? (
                            <CheckCircle2
                              className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                              aria-label="Sudah tanda tangan"
                            />
                          ) : isPrimary ? (
                            <span className="text-[10px] font-bold text-[#C46390]">Wajib</span>
                          ) : (
                            <span className="text-[10px] font-normal text-[#7FA2AD]">Opsional</span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <p className="text-xs font-semibold text-[#15424E] dark:text-[#EAF6F8]">
                    Tanda tangan Pengawas {activeSigIndex + 1}: {activeSigPerson.name}
                    {activeSigPerson.roleLabel ? ` (${activeSigPerson.roleLabel})` : ''}
                  </p>

                  <SignaturePad
                    key={activeSigPerson.id}
                    value={activeSigPerson.signatureDataUrl || ''}
                    onChange={(dataUrl) => handleUpdatePersonSignature(activeSigPerson.id, dataUrl)}
                    hasError={submitAttempted && activeSigIndex === 0 && !activeSigPerson.signatureDataUrl}
                    emptyHint={
                      activeSigIndex === 0
                        ? `Wajib diisi oleh Pengawas 1 (${activeSigPerson.name}) sebelum menyimpan laporan.`
                        : `Opsional — bubuhkan tanda tangan ${activeSigPerson.name} jika tersedia.`
                    }
                    savedHint={`Tanda tangan ${activeSigPerson.name} tersimpan dan akan tampil pada laporan & PDF.`}
                  />
                </div>
              ) : (
                <div className="mt-4">
                  <SignaturePad
                    value={signatureDataUrl}
                    onChange={setSignatureDataUrl}
                    hasError={submitAttempted && !signatureDataUrl}
                  />
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Sticky Live Scoring Sidebar (Desktop) */}
        <aside className="hidden lg:sticky lg:top-8 lg:block lg:col-span-4">
          <div className="overflow-hidden rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] shadow-[0_10px_28px_-16px_rgba(21,66,78,0.2)] dark:border-[#274B58] dark:bg-[#18333D]">
            <div
              aria-hidden="true"
              className="h-1.5 w-full bg-gradient-to-r from-[#63BAC9] via-[#9AD4DE] to-[#D87EA7]"
            />
            <div className="p-6">
              {peopleSummary && peopleSummary.personCount > 1 ? (
                <>
                  <p className="text-xs font-semibold text-[#4C717B] dark:text-[#9FC2CC]">
                    Nilai Akhir ({peopleSummary.scoredCount}/{peopleSummary.personCount} Pengawas)
                  </p>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span
                      data-testid="live-final-score"
                      className="font-mono text-5xl font-bold tracking-tight text-[#15424E] tabular-nums dark:text-[#EAF6F8]"
                    >
                      {formatScore(peopleSummary.averageScore)}
                    </span>
                    <span className="font-mono text-sm text-[#4C717B] tabular-nums dark:text-[#9FC2CC]">
                      / {formatScore(rubric.scaleMax)}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2 text-sm">
                    <span
                      data-testid="live-grade-label"
                      className={`font-semibold ${GRADE_TONE_CLASSES[peopleSummary.gradeTone] || 'text-[#15424E] dark:text-[#EAF6F8]'}`}
                    >
                      Predikat {peopleSummary.gradeLetter} · {peopleSummary.gradeLabel}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#4C717B] dark:text-[#9FC2CC]">
                    {peopleSummary.passed
                      ? `Memenuhi batas minimal (${formatScore(rubric.passingScore)})`
                      : `Di bawah batas minimal (${formatScore(rubric.passingScore)})`}
                  </p>

                  {/* Per-supervisor Live Recap */}
                  <div className="mt-4 space-y-1.5 border-t border-[#CCE5EB] pt-3 dark:border-[#274B58]">
                    <p className="text-xs font-semibold text-[#3C6470] dark:text-[#A8CCD6]">
                      Rincian Nilai Pengawas
                    </p>
                    {peopleSummary.peopleResults.map((p, idx) => {
                      const isDirect = p.entryMode === 'direct';
                      const isSel = !isDirect && activePerson?.id === p.id;
                      const label = (
                        <>
                          <span className="truncate">
                            P{idx + 1} · {p.name}
                            {isDirect ? ' (Langsung)' : ''}
                          </span>
                          <span className="shrink-0 font-mono font-bold tabular-nums">
                            {p.answeredItems > 0 ? `${formatScore(p.finalScore)} (${p.gradeLetter})` : '—'}
                          </span>
                        </>
                      );
                      if (isDirect) {
                        return (
                          <div
                            key={p.id}
                            className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-[#4C717B] dark:text-[#9FC2CC]"
                          >
                            {label}
                          </div>
                        );
                      }
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setActivePersonId(p.id);
                            setOpenNoteKeys({});
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors ${
                            isSel
                              ? 'bg-white font-semibold text-[#15424E] shadow-xs dark:bg-[#0F2026] dark:text-[#EAF6F8]'
                              : 'text-[#4C717B] hover:bg-white/60 dark:text-[#9FC2CC] dark:hover:bg-[#0F2026]/50'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>

                  {peopleSummary.formulaSummary && (
                    <p className="mt-4 rounded-xl border border-[#CCE5EB] bg-white px-3 py-2 font-mono text-[11px] leading-relaxed text-[#4C717B] tabular-nums dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#9FC2CC]">
                      {peopleSummary.formulaSummary}
                    </p>
                  )}
                  <p className="mt-2 text-center text-[10px] text-[#5C808B] dark:text-[#8FB4BF]">
                    Nilai Akhir = Σ Nilai setiap pengawas ÷ Σ Pengawas
                  </p>
                </>
              ) : (
                <>
                  <p className="text-xs font-semibold text-[#4C717B] dark:text-[#9FC2CC]">
                    {activePerson
                      ? `Nilai Otomatis · ${activePerson.name}`
                      : 'Hasil Perhitungan Otomatis'}
                  </p>

                  <div className="mt-2 flex items-baseline gap-2">
                    <span
                      data-testid="live-final-score"
                      className="font-mono text-5xl font-bold tracking-tight text-[#15424E] tabular-nums dark:text-[#EAF6F8]"
                    >
                      {formatScore(scoring.finalScore)}
                    </span>
                    <span className="font-mono text-sm text-[#4C717B] tabular-nums dark:text-[#9FC2CC]">
                      / {formatScore(rubric.scaleMax)}
                    </span>
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-2 text-sm">
                    <span
                      data-testid="live-grade-label"
                      className={`font-semibold ${GRADE_TONE_CLASSES[scoring.gradeTone] || 'text-[#15424E] dark:text-[#EAF6F8]'}`}
                    >
                      Predikat {scoring.gradeLetter} · {scoring.gradeLabel}
                    </span>
                  </div>

                  <p className="mt-1 text-xs text-[#4C717B] tabular-nums dark:text-[#9FC2CC]">
                    Total skor mentah:{' '}
                    <strong className="font-mono text-[#15424E] dark:text-[#EAF6F8]">
                      {formatScore(scoring.rawScore)}
                    </strong>{' '}
                    / {formatScore(scoring.maxPossibleScore)}
                  </p>
                  <p className="mt-0.5 text-xs text-[#4C717B] dark:text-[#9FC2CC]">
                    {scoring.passed
                      ? `Memenuhi batas minimal (${formatScore(rubric.passingScore)})`
                      : `Di bawah batas minimal (${formatScore(rubric.passingScore)})`}
                  </p>

                  {/* Completion Bar */}
                  <div className="mt-5">
                    <div className="flex justify-between text-xs text-[#4C717B] dark:text-[#9FC2CC]">
                      <span>Kelengkapan pengisian</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {scoring.answeredItems}/{scoring.totalItems} ({progressPct}%)
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#CCE5EB] dark:bg-[#0F2026]">
                      <motion.div
                        initial={false}
                        animate={{ width: `${progressPct}%` }}
                        transition={{ type: 'spring', stiffness: 260, damping: 28 }}
                        className="h-full rounded-full bg-gradient-to-r from-[#63BAC9] to-[#D87EA7]"
                      />
                    </div>
                  </div>

                  {/* Per-component Breakdown */}
                  <div className="mt-5 space-y-2.5 border-t border-[#CCE5EB] pt-4 dark:border-[#274B58]">
                    <p className="text-xs font-semibold text-[#3C6470] dark:text-[#A8CCD6]">
                      Rincian Nilai per Bagian
                    </p>
                    {scoring.componentResults.map((c) => (
                      <div key={c.componentCode} className="space-y-0.5">
                        <div className="flex items-baseline justify-between gap-2 text-xs">
                          <span className="truncate font-semibold text-[#15424E] dark:text-[#EAF6F8]">
                            {c.componentCode}. {c.componentTitle}
                          </span>
                          <span className="shrink-0 font-mono font-bold text-[#B84F80] tabular-nums dark:text-[#EC9BC1]">
                            {formatScore(c.normalizedScore)}
                          </span>
                        </div>
                        <div className="flex justify-between text-[11px] text-[#4C717B] dark:text-[#9FC2CC]">
                          <span>{c.answeredCount}/{c.totalCount} indikator</span>
                          <span className="font-mono tabular-nums">
                            {formatScore(c.rawTotal)}/{formatScore(c.maxTotal)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Per-indicator Live Tally */}
                  <div className="mt-4 max-h-44 space-y-1.5 overflow-y-auto border-t border-[#CCE5EB] pt-3 dark:border-[#274B58]">
                    <p className="text-[11px] font-semibold text-[#3C6470] dark:text-[#A8CCD6]">
                      Ringkasan per Indikator
                    </p>
                    {rubric.components.flatMap((comp) =>
                      comp.items.map((item) => {
                        const key = getItemScoreKey(item);
                        const val = scores[key];
                        return (
                          <div
                            key={key}
                            className="flex items-center justify-between gap-2 text-[11px]"
                          >
                            <span className="truncate text-[#4C717B] dark:text-[#9FC2CC]">
                              <strong className="font-mono text-[#15424E] dark:text-[#EAF6F8]">
                                {item.code}
                              </strong>{' '}
                              {item.indicator.split('\n')[0]}
                            </span>
                            <span
                              className={`shrink-0 font-mono font-semibold tabular-nums ${
                                val !== undefined
                                  ? 'text-[#287D8D] dark:text-[#7CD0DE]'
                                  : 'text-[#89A7B0] dark:text-[#5F838E]'
                              }`}
                            >
                              {val !== undefined ? `${formatScore(val)}/${formatScore(item.maxScore)}` : '—'}
                            </span>
                          </div>
                        );
                      }),
                    )}
                  </div>

                  <p className="mt-4 rounded-xl border border-[#CCE5EB] bg-white px-3 py-2 font-mono text-[11px] leading-relaxed text-[#4C717B] tabular-nums dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#9FC2CC]">
                    {scoring.formulaSummary}
                  </p>
                </>
              )}

              <motion.button
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.96 }}
                type="submit"
                disabled={submitting}
                className="mt-5 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#D87EA7] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#C46390] disabled:opacity-60"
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
              </motion.button>

              {!user && (
                <p className="mt-2.5 text-center text-xs text-[#4C717B] dark:text-[#9FC2CC]">
                  Saat menyimpan, Anda akan diminta masuk dengan akun Google agar arsip tersimpan aman.
                </p>
              )}
            </div>
          </div>
        </aside>
      </div>

      {/* Compact Mobile Bottom Action Strip */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#CCE5EB] bg-white/95 px-4 py-2.5 backdrop-blur-md dark:border-[#274B58] dark:bg-[#0F2026]/95 lg:hidden">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] text-[#4C717B] dark:text-[#9FC2CC]">
              {peopleSummary && peopleSummary.personCount > 1
                ? `Nilai Akhir · ${peopleSummary.scoredCount}/${peopleSummary.personCount} pengawas · ${peopleSummary.gradeLetter}`
                : `Nilai Akhir · ${scoring.gradeLetter} (${scoring.answeredItems}/${scoring.totalItems})`}
            </p>
            <p className="font-mono text-lg font-bold leading-tight text-[#15424E] tabular-nums dark:text-[#EAF6F8]">
              {formatScore(peopleSummary && peopleSummary.personCount > 1 ? peopleSummary.averageScore : scoring.finalScore)}{' '}
              <span className="text-xs font-normal text-[#4C717B] dark:text-[#9FC2CC]">
                / {formatScore(rubric.scaleMax)}
              </span>
            </p>
          </div>
          <motion.button
            whileTap={{ scale: 0.95 }}
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-[42px] shrink-0 items-center gap-2 rounded-xl bg-[#D87EA7] px-4 py-2 text-sm font-semibold text-white whitespace-nowrap shadow-sm hover:bg-[#C46390] disabled:opacity-60"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            Simpan Laporan
          </motion.button>
        </div>
      </div>
    </form>
  );
}
