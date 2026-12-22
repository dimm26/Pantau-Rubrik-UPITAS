import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  Copy,
  Loader2,
  Lock,
  LogIn,
  Pencil,
  Plus,
  Save,
  Search,
  Trash2,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  CORE_EVENT_ORDER,
  getPositionMonogram,
  groupRubricsByEvent,
} from '../lib/events.ts';
import {
  calculateRubricScore,
  formatScore,
  validateRubricDraft,
} from '../lib/scoring.ts';
import {
  DEFAULT_GRADE_THRESHOLDS,
  FORMULA_LABELS,
  type AuthUserProfile,
  type FormulaType,
  type GradeTone,
  type ItemInputType,
  type Rubric,
  type RubricComponent,
  type RubricDraft,
  type RubricItem,
} from '../lib/types.ts';

interface RubricBuilderProps {
  rubrics: Rubric[];
  initialEventName?: string | null;
  user: AuthUserProfile | null;
  onSignIn: () => Promise<void>;
  onRubricsChanged: () => Promise<void>;
  onFillRubric: (rubric: Rubric) => void;
}

const HMPGSD_DEFAULT_TIERS = [
  { letter: 'A', label: 'Sangat Baik', minScore: 80, tone: 'emerald' as GradeTone },
  { letter: 'B', label: 'Baik', minScore: 70, tone: 'sky' as GradeTone },
  { letter: 'C', label: 'Cukup', minScore: 60, tone: 'amber' as GradeTone },
  { letter: 'D', label: 'Kurang', minScore: 50, tone: 'rose' as GradeTone },
  { letter: 'E', label: 'Sangat Kurang', minScore: 0, tone: 'rose' as GradeTone },
];

function makeEventPrefix(eventName: string): string {
  const cleaned = eventName
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, '')
    .trim();
  if (!cleaned) return 'RUB';
  if (cleaned.includes('OPEN RECRUITMENT') || cleaned.includes('OPREC')) return 'OPREC';
  const firstWord = cleaned.split(/\s+/)[0] || 'RUB';
  return firstWord.slice(0, 6);
}

function makeEmptyItem(compIndex: number, itemIndex: number): RubricItem {
  return {
    clientKey: `i-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    code: `${compIndex + 1}.${itemIndex + 1}`,
    indicator: '',
    guidance: '',
    inputType: 'scale_1_4',
    minScore: 1,
    maxScore: 4,
    weight: 1,
    isRequired: true,
    sortOrder: itemIndex,
  };
}

function makeEmptyComponent(index: number): RubricComponent {
  return {
    clientKey: `c-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    code: `K${index + 1}`,
    title: 'Indikator Penilaian',
    description: '',
    weight: index === 0 ? 100 : 0,
    sortOrder: index,
    items: [makeEmptyItem(index, 0)],
  };
}

function makeEmptyDraft(nextIndex: number, presetEventName?: string): RubricDraft {
  const category = presetEventName?.trim() || '';
  const prefix = category ? makeEventPrefix(category) : 'KEG';
  const suffix = String(nextIndex + 1).padStart(2, '0');
  return {
    code: `${prefix}-${suffix}`,
    title: '',
    description: '',
    category,
    formulaType: 'sum_max',
    customFormula: '',
    scaleMax: 100,
    passingScore: 70,
    gradeThresholds: HMPGSD_DEFAULT_TIERS.length
      ? HMPGSD_DEFAULT_TIERS.map((t) => ({ ...t }))
      : DEFAULT_GRADE_THRESHOLDS.map((t) => ({ ...t })),
    isActive: true,
    components: [makeEmptyComponent(0)],
  };
}

function rubricToDraft(r: Rubric, duplicate = false): RubricDraft {
  return {
    code: duplicate ? `${r.code}-COPY` : r.code,
    title: duplicate ? `${r.title} (Salinan)` : r.title,
    description: r.description,
    category: r.category,
    formulaType: r.formulaType,
    customFormula: r.customFormula || '',
    scaleMax: r.scaleMax,
    passingScore: r.passingScore,
    gradeThresholds: r.gradeThresholds.map((t) => ({ ...t })),
    isActive: r.isActive,
    components: r.components.map((c, ci) => ({
      ...c,
      clientKey: `c-${ci}-${c.id ?? ci}`,
      items: c.items.map((item, ii) => ({
        ...item,
        clientKey: `i-${ci}-${ii}-${item.id ?? ii}`,
      })),
    })),
  };
}

const INPUT_CLASS =
  'w-full rounded-xl border border-[#CCE5EB] bg-white px-3 py-2 text-sm text-[#15424E] placeholder:text-[#7FA2AD] transition-colors focus:border-[#63BAC9] focus:outline-none focus:ring-2 focus:ring-[#63BAC9]/25 dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#EAF6F8] dark:placeholder:text-[#6B909B]';

const LABEL_CLASS =
  'mb-1.5 block text-xs font-semibold text-[#3C6470] dark:text-[#A8CCD6]';

export function RubricBuilder({
  rubrics,
  initialEventName,
  user,
  onSignIn,
  onRubricsChanged,
  onFillRubric,
}: RubricBuilderProps) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draft, setDraft] = useState<RubricDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [eventFilter, setEventFilter] = useState<string>(initialEventName || 'semua');

  const isAdmin = user?.role === 'admin';

  useEffect(() => {
    if (initialEventName) {
      setEventFilter(initialEventName);
    }
  }, [initialEventName]);

  const allGroups = useMemo(() => groupRubricsByEvent(rubrics), [rubrics]);
  const eventSuggestions = useMemo(() => {
    const seen = new Set<string>(CORE_EVENT_ORDER);
    for (const g of allGroups) {
      if (g.name.trim()) seen.add(g.name.trim());
    }
    return [...seen];
  }, [allGroups]);

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allGroups
      .filter((g) => eventFilter === 'semua' || g.name === eventFilter)
      .map((g) => {
        if (!q) return g;
        const matchesEvent =
          g.name.toLowerCase().includes(q) || g.displayName.toLowerCase().includes(q);
        const matchingRubrics = matchesEvent
          ? g.rubrics
          : g.rubrics.filter(
              (r) =>
                r.title.toLowerCase().includes(q) ||
                r.code.toLowerCase().includes(q) ||
                r.description.toLowerCase().includes(q),
            );
        return { ...g, rubrics: matchingRubrics };
      })
      .filter((g) => g.rubrics.length > 0);
  }, [allGroups, eventFilter, search]);

  const startCreate = (presetEventName?: string) => {
    setError('');
    setNotice('');
    setEditingId(null);
    setDraft(makeEmptyDraft(rubrics.length, presetEventName));
  };

  const startEdit = (r: Rubric) => {
    setError('');
    setNotice('');
    setEditingId(r.id);
    setDraft(rubricToDraft(r, false));
  };

  const startDuplicate = (r: Rubric) => {
    setError('');
    setNotice('');
    setEditingId(null);
    setDraft(rubricToDraft(r, true));
  };

  const handleDelete = async (id: number) => {
    setDeletingId(id);
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/rubrics/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menghapus rubrik.');
      }
      setConfirmDeleteId(null);
      setNotice('Rubrik berhasil dihapus.');
      await onRubricsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus rubrik.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    const errs = validateRubricDraft(draft);
    if (errs.length > 0) {
      setError(errs[0]);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    setSaving(true);
    setError('');
    setNotice('');
    try {
      const payload = {
        ...draft,
        category: draft.category.trim() || 'Lainnya',
        components: draft.components.map((c, ci) => ({
          code: c.code.trim() || `K${ci + 1}`,
          title: c.title.trim(),
          description: c.description.trim(),
          weight: Number(c.weight) || 0,
          sortOrder: ci,
          items: c.items.map((item, ii) => ({
            code: item.code.trim() || `${ci + 1}.${ii + 1}`,
            indicator: item.indicator.trim(),
            guidance: item.guidance.trim(),
            inputType: item.inputType,
            minScore: Number(item.minScore) || 0,
            maxScore: Number(item.maxScore) || 4,
            weight: Number(item.weight) || 1,
            isRequired: item.isRequired !== false,
            sortOrder: ii,
          })),
        })),
      };

      const url = editingId ? `/api/rubrics/${editingId}` : '/api/rubrics';
      const method = editingId ? 'PUT' : 'POST';
      const res = await authFetch(url, {
        method,
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menyimpan perubahan rubrik.');
      }

      await onRubricsChanged();
      setEventFilter(payload.category);
      setDraft(null);
      setEditingId(null);
      setNotice(
        editingId
          ? 'Rubrik berhasil diperbarui. Arsip laporan lama tetap aman dengan snapshot sebelumnya.'
          : 'Rubrik baru berhasil ditambahkan dan langsung muncul pada pilihan kegiatan.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan rubrik.');
    } finally {
      setSaving(false);
    }
  };

  if (!user) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] px-6 py-12 text-center dark:border-[#274B58] dark:bg-[#18333D]">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#D87EA7] text-white shadow-sm">
          <Lock className="h-6 w-6" />
        </div>
        <h1 className="mt-4 font-serif-display text-2xl font-bold text-[#15424E] dark:text-[#EAF6F8]">
          Masuk untuk Mengelola Rubrik
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#4C717B] dark:text-[#9FC2CC]">
          Pengelola HMPGSD XIII dapat menambahkan jenis kegiatan baru, menambah jabatan panitia, mengatur indikator, dan menyesuaikan rumus penilaian.
        </p>
        <motion.button
          whileHover={{ y: -1 }}
          whileTap={{ scale: 0.96 }}
          type="button"
          onClick={() => void onSignIn()}
          className="mt-6 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#D87EA7] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#C46390]"
        >
          <LogIn className="h-4 w-4" />
          Masuk dengan Google
        </motion.button>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] px-6 py-12 text-center dark:border-[#274B58] dark:bg-[#18333D]">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#63BAC9] text-white shadow-sm">
          <Lock className="h-6 w-6" />
        </div>
        <h1 className="mt-4 font-serif-display text-2xl font-bold text-[#15424E] dark:text-[#EAF6F8]">
          Akses Khusus Pengelola
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#4C717B] dark:text-[#9FC2CC]">
          Akun Anda terdaftar dengan peran <strong>Pengawas</strong>. Anda tetap dapat memilih seluruh jenis kegiatan dan jabatan panitia, mengisi nilai, menandatangani laporan, serta mengunduh PDF.
        </p>
      </div>
    );
  }

  // Editor Mode
  if (draft) {
    const totalCompWeight = draft.components.reduce((s, c) => s + (Number(c.weight) || 0), 0);
    const totalItemWeight = draft.components.reduce(
      (s, c) => s + c.items.reduce((is, item) => is + (Number(item.weight) || 0), 0),
      0,
    );

    const sampleScores: Record<string, number> = {};
    draft.components.forEach((c) => {
      c.items.forEach((item) => {
        sampleScores[item.code] = Math.round(item.maxScore * 0.75 * 100) / 100;
      });
    });
    const simResult = calculateRubricScore(draft, sampleScores);

    return (
      <form onSubmit={handleSave} className="space-y-6 pb-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <motion.button
              whileHover={{ x: -2 }}
              type="button"
              onClick={() => {
                setDraft(null);
                setEditingId(null);
                setError('');
              }}
              className="mb-2 inline-flex items-center gap-1.5 text-sm font-medium text-[#4C717B] transition-colors hover:text-[#15424E] dark:text-[#9FC2CC] dark:hover:text-white"
            >
              <ArrowLeft className="h-4 w-4" />
              Kembali ke Daftar Rubrik
            </motion.button>
            <h1 className="font-serif-display text-2xl font-bold tracking-tight text-[#15424E] dark:text-[#EAF6F8] sm:text-3xl">
              {editingId ? 'Edit Rubrik Jabatan' : 'Tambah Rubrik / Jabatan Baru'}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setDraft(null);
                setEditingId(null);
                setError('');
              }}
              className="min-h-[40px] rounded-xl border border-[#CCE5EB] bg-white px-4 py-2 text-sm font-medium text-[#15424E] transition-colors hover:bg-[#EFF9FB] dark:border-[#274B58] dark:bg-[#132830] dark:text-[#EAF6F8] dark:hover:bg-[#18333D]"
            >
              Batal
            </button>
            <motion.button
              whileTap={{ scale: 0.96 }}
              type="submit"
              disabled={saving}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#D87EA7] px-5 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#C46390] disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              {saving ? 'Menyimpan...' : 'Simpan Rubrik'}
            </motion.button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Section 1: Basic Info */}
        <section className="rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] p-5 dark:border-[#274B58] dark:bg-[#18333D] sm:p-6">
          <h2 className="text-base font-bold text-[#15424E] dark:text-[#EAF6F8]">
            Informasi Kegiatan & Jabatan
          </h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="rb-code" className={LABEL_CLASS}>
                Kode Rubrik *
              </label>
              <input
                id="rb-code"
                type="text"
                value={draft.code}
                onChange={(e) => setDraft({ ...draft, code: e.target.value })}
                placeholder="MABIM-HUMAS"
                className={`${INPUT_CLASS} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="rb-cat" className={LABEL_CLASS}>
                Jenis Kegiatan / Rubrik *
              </label>
              <input
                id="rb-cat"
                type="text"
                list="hmpgsd-event-options"
                value={draft.category}
                onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                placeholder="Mis. Open Recruitment x Open House"
                className={INPUT_CLASS}
              />
              <datalist id="hmpgsd-event-options">
                {eventSuggestions.map((ev) => (
                  <option key={ev} value={ev} />
                ))}
              </datalist>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="rb-title" className={LABEL_CLASS}>
                Jabatan / Posisi Panitia *
              </label>
              <input
                id="rb-title"
                type="text"
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                placeholder="Mis. Ketua Pelaksana, Divisi Humas"
                className={INPUT_CLASS}
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-4">
              <label htmlFor="rb-desc" className={LABEL_CLASS}>
                Deskripsi Singkat
              </label>
              <textarea
                id="rb-desc"
                rows={2}
                value={draft.description}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                placeholder="Jelaskan fokus pengawasan jabatan atau divisi ini..."
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="mt-4 flex items-center gap-2.5">
            <input
              id="rb-active"
              type="checkbox"
              checked={draft.isActive}
              onChange={(e) => setDraft({ ...draft, isActive: e.target.checked })}
              className="h-4 w-4 rounded border-[#CCE5EB] accent-[#D87EA7]"
            />
            <label htmlFor="rb-active" className="text-sm text-[#15424E] dark:text-[#EAF6F8]">
              Tampilkan rubrik ini agar dapat dipilih dan diisi oleh pengawas
            </label>
          </div>
        </section>

        {/* Section 2: Formula & Grade Rules */}
        <section className="rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] p-5 dark:border-[#274B58] dark:bg-[#18333D] sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#15424E] dark:text-[#EAF6F8]">
                Rumus Perhitungan Nilai
              </h2>
              <p className="mt-0.5 text-xs text-[#4C717B] dark:text-[#9FC2CC]">
                Default HMPGSD menggunakan jumlah skor dibagi skor maksimal dikali 100.
              </p>
            </div>
            <div className="rounded-xl border border-[#CCE5EB] bg-white px-3 py-1.5 text-xs text-[#4C717B] dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#9FC2CC]">
              Simulasi (semua butir 75%):{' '}
              <strong className="font-mono text-[#B84F80] tabular-nums dark:text-[#EC9BC1]">
                {simResult.formulaError
                  ? 'Rumus belum valid'
                  : `${formatScore(simResult.finalScore)} (${simResult.gradeLetter})`}
              </strong>
            </div>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <label htmlFor="rb-formula" className={LABEL_CLASS}>
                Metode Perhitungan
              </label>
              <select
                id="rb-formula"
                value={draft.formulaType}
                onChange={(e) =>
                  setDraft({ ...draft, formulaType: e.target.value as FormulaType })
                }
                className={INPUT_CLASS}
              >
                {Object.entries(FORMULA_LABELS).map(([key, info]) => (
                  <option key={key} value={key}>
                    {info.name}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-xs text-[#4C717B] dark:text-[#9FC2CC]">
                {FORMULA_LABELS[draft.formulaType].description}
              </p>
            </div>
            <div>
              <label htmlFor="rb-scale" className={LABEL_CLASS}>
                Skala Nilai Akhir
              </label>
              <input
                id="rb-scale"
                type="number"
                min={1}
                max={1000}
                value={draft.scaleMax}
                onChange={(e) => setDraft({ ...draft, scaleMax: Number(e.target.value) || 100 })}
                className={`${INPUT_CLASS} font-mono tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor="rb-pass" className={LABEL_CLASS}>
                Batas Lulus / Standar
              </label>
              <input
                id="rb-pass"
                type="number"
                min={0}
                max={draft.scaleMax}
                value={draft.passingScore}
                onChange={(e) => setDraft({ ...draft, passingScore: Number(e.target.value) || 0 })}
                className={`${INPUT_CLASS} font-mono tabular-nums`}
              />
            </div>
          </div>

          {draft.formulaType === 'custom_expression' && (
            <div className="mt-4 rounded-xl border border-[#CCE5EB] bg-white p-4 dark:border-[#274B58] dark:bg-[#0F2026]">
              <label htmlFor="rb-custom-expr" className={LABEL_CLASS}>
                Ekspresi Rumus Kustom
              </label>
              <input
                id="rb-custom-expr"
                type="text"
                value={draft.customFormula}
                onChange={(e) => setDraft({ ...draft, customFormula: e.target.value })}
                placeholder="Contoh: (k1 * 0.4) + (k2 * 0.6)"
                className={`${INPUT_CLASS} font-mono`}
              />
              <p className="mt-2 text-xs text-[#4C717B] dark:text-[#9FC2CC]">
                Variabel tersedia: <code className="font-mono">total_skor</code>,{' '}
                <code className="font-mono">skor_maksimal</code>,{' '}
                <code className="font-mono">rata_rata</code>,{' '}
                <code className="font-mono">skor_terbobot</code>, serta kode komponen huruf kecil (mis.{' '}
                {draft.components.map((c) => c.code.toLowerCase()).join(', ') || 'k1'}).
              </p>
              {simResult.formulaError && (
                <p className="mt-1.5 text-xs font-medium text-rose-700 dark:text-rose-300">
                  {simResult.formulaError}
                </p>
              )}
            </div>
          )}

          {/* Grade Thresholds */}
          <div className="mt-5 border-t border-[#CCE5EB] pt-4 dark:border-[#274B58]">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-semibold text-[#3C6470] dark:text-[#A8CCD6]">
                Ketentuan Predikat Nilai
              </p>
              <button
                type="button"
                onClick={() =>
                  setDraft({
                    ...draft,
                    gradeThresholds: [
                      ...draft.gradeThresholds,
                      { label: 'Baru', letter: 'E', minScore: 0, tone: 'rose' },
                    ],
                  })
                }
                className="text-xs font-semibold text-[#B84F80] hover:underline dark:text-[#EC9BC1]"
              >
                + Tambah Predikat
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
              {draft.gradeThresholds.map((tier, idx) => (
                <div
                  key={idx}
                  className="flex flex-col gap-2 rounded-xl border border-[#CCE5EB] bg-white p-3 dark:border-[#274B58] dark:bg-[#0F2026]"
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={tier.letter}
                      onChange={(e) => {
                        const next = [...draft.gradeThresholds];
                        next[idx] = { ...tier, letter: e.target.value };
                        setDraft({ ...draft, gradeThresholds: next });
                      }}
                      aria-label={`Huruf predikat ${idx + 1}`}
                      className="w-11 rounded-lg border border-[#CCE5EB] bg-white px-2 py-1 text-center font-mono text-xs font-bold text-[#15424E] dark:border-[#274B58] dark:bg-[#132830] dark:text-[#EAF6F8]"
                    />
                    <input
                      type="text"
                      value={tier.label}
                      onChange={(e) => {
                        const next = [...draft.gradeThresholds];
                        next[idx] = { ...tier, label: e.target.value };
                        setDraft({ ...draft, gradeThresholds: next });
                      }}
                      aria-label={`Label predikat ${idx + 1}`}
                      className="min-w-0 flex-1 rounded-lg border border-[#CCE5EB] bg-white px-2 py-1 text-xs text-[#15424E] dark:border-[#274B58] dark:bg-[#132830] dark:text-[#EAF6F8]"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-1.5 text-xs">
                    <span className="text-[#4C717B] dark:text-[#9FC2CC]">Min ≥</span>
                    <input
                      type="number"
                      value={tier.minScore}
                      onChange={(e) => {
                        const next = [...draft.gradeThresholds];
                        next[idx] = { ...tier, minScore: Number(e.target.value) || 0 };
                        setDraft({ ...draft, gradeThresholds: next });
                      }}
                      aria-label={`Skor minimal predikat ${idx + 1}`}
                      className="w-14 rounded-lg border border-[#CCE5EB] bg-white px-1.5 py-1 text-right font-mono text-xs text-[#15424E] tabular-nums dark:border-[#274B58] dark:bg-[#132830] dark:text-[#EAF6F8]"
                    />
                    <select
                      value={tier.tone}
                      onChange={(e) => {
                        const next = [...draft.gradeThresholds];
                        next[idx] = { ...tier, tone: e.target.value as GradeTone };
                        setDraft({ ...draft, gradeThresholds: next });
                      }}
                      aria-label={`Warna label predikat ${idx + 1}`}
                      className="rounded-lg border border-[#CCE5EB] bg-white px-1 py-1 text-[11px] text-[#15424E] dark:border-[#274B58] dark:bg-[#132830] dark:text-[#EAF6F8]"
                    >
                      <option value="emerald">Hijau</option>
                      <option value="sky">Biru</option>
                      <option value="amber">Kuning</option>
                      <option value="rose">Merah</option>
                    </select>
                    {draft.gradeThresholds.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Hapus predikat ${tier.label}`}
                        onClick={() =>
                          setDraft({
                            ...draft,
                            gradeThresholds: draft.gradeThresholds.filter((_, i) => i !== idx),
                          })
                        }
                        className="text-rose-600 hover:text-rose-800 dark:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Section 3: Components & Items */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#15424E] dark:text-[#EAF6F8]">
                Komponen & Butir Indikator Penilaian
              </h2>
              <p className="text-xs text-[#4C717B] dark:text-[#9FC2CC]">
                {draft.formulaType === 'weighted_component' && (
                  <>
                    Total bobot komponen saat ini:{' '}
                    <strong
                      className={`font-mono tabular-nums ${
                        Math.abs(totalCompWeight - 100) < 0.01
                          ? 'text-teal-700 dark:text-teal-300'
                          : 'text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {formatScore(totalCompWeight)}%
                    </strong>{' '}
                    (disarankan 100%; sistem otomatis menormalisasi bila berbeda)
                  </>
                )}
                {draft.formulaType === 'weighted_item' && (
                  <>
                    Total bobot seluruh butir:{' '}
                    <strong className="font-mono text-[#B84F80] tabular-nums dark:text-[#EC9BC1]">
                      {formatScore(totalItemWeight)}
                    </strong>
                  </>
                )}
                {draft.formulaType === 'sum_max' && (
                  <>Setiap butir dinilai sesuai rentang skornya lalu diakumulasi otomatis ke skala {formatScore(draft.scaleMax)}.</>
                )}
              </p>
            </div>
            <motion.button
              whileTap={{ scale: 0.96 }}
              type="button"
              onClick={() =>
                setDraft({
                  ...draft,
                  components: [
                    ...draft.components,
                    makeEmptyComponent(draft.components.length),
                  ],
                })
              }
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#63BAC9] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#15424E] transition-colors hover:bg-[#EFF9FB] dark:border-[#63BAC9]/60 dark:bg-[#132830] dark:text-[#EAF6F8] dark:hover:bg-[#18333D]"
            >
              <Plus className="h-4 w-4 text-[#287D8D] dark:text-[#7CD0DE]" />
              Tambah Komponen
            </motion.button>
          </div>

          {draft.components.map((comp, cIdx) => (
            <div
              key={comp.clientKey ?? comp.id ?? cIdx}
              className="overflow-hidden rounded-2xl border border-[#CCE5EB] bg-white dark:border-[#274B58] dark:bg-[#132830]"
            >
              <div className="h-1 w-full bg-[#63BAC9]" aria-hidden="true" />
              {/* Component Header */}
              <div className="grid gap-3 border-b border-[#CCE5EB] bg-[#EFF9FB] p-4 dark:border-[#274B58] dark:bg-[#18333D] sm:grid-cols-12 sm:items-end">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-[#4C717B] dark:text-[#9FC2CC]">
                    Kode
                  </label>
                  <input
                    type="text"
                    value={comp.code}
                    onChange={(e) => {
                      const next = [...draft.components];
                      next[cIdx] = { ...comp, code: e.target.value };
                      setDraft({ ...draft, components: next });
                    }}
                    className={`${INPUT_CLASS} py-1.5 font-mono text-xs`}
                  />
                </div>
                <div className="sm:col-span-5">
                  <label className="mb-1 block text-[11px] font-semibold text-[#4C717B] dark:text-[#9FC2CC]">
                    Nama Komponen *
                  </label>
                  <input
                    type="text"
                    value={comp.title}
                    onChange={(e) => {
                      const next = [...draft.components];
                      next[cIdx] = { ...comp, title: e.target.value };
                      setDraft({ ...draft, components: next });
                    }}
                    placeholder="Contoh: Persiapan & Koordinasi"
                    className={`${INPUT_CLASS} py-1.5 text-sm font-medium`}
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="mb-1 block text-[11px] font-semibold text-[#4C717B] dark:text-[#9FC2CC]">
                    Bobot Komponen (%)
                  </label>
                  <input
                    type="number"
                    step="any"
                    min={0}
                    max={1000}
                    value={comp.weight}
                    onChange={(e) => {
                      const next = [...draft.components];
                      next[cIdx] = { ...comp, weight: Number(e.target.value) || 0 };
                      setDraft({ ...draft, components: next });
                    }}
                    className={`${INPUT_CLASS} py-1.5 font-mono text-xs tabular-nums`}
                  />
                </div>
                <div className="flex justify-end sm:col-span-2">
                  <button
                    type="button"
                    disabled={draft.components.length <= 1}
                    onClick={() =>
                      setDraft({
                        ...draft,
                        components: draft.components.filter((_, i) => i !== cIdx),
                      })
                    }
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-[#CCE5EB] bg-white px-2.5 py-1 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-50 disabled:opacity-40 dark:border-[#274B58] dark:bg-[#0F2026] dark:text-rose-300 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Hapus
                  </button>
                </div>
                <div className="sm:col-span-12">
                  <input
                    type="text"
                    value={comp.description}
                    onChange={(e) => {
                      const next = [...draft.components];
                      next[cIdx] = { ...comp, description: e.target.value };
                      setDraft({ ...draft, components: next });
                    }}
                    placeholder="Deskripsi singkat komponen (opsional)"
                    className={`${INPUT_CLASS} py-1.5 text-xs`}
                  />
                </div>
              </div>

              {/* Items List */}
              <div className="divide-y divide-[#D9ECF0] dark:divide-[#23434E]">
                {comp.items.map((item, iIdx) => (
                  <div key={item.clientKey ?? item.id ?? iIdx} className="space-y-3 p-4">
                    <div className="grid gap-3 sm:grid-cols-12">
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-[11px] font-medium text-[#4C717B] dark:text-[#9FC2CC]">
                          Kode Butir
                        </label>
                        <input
                          type="text"
                          value={item.code}
                          onChange={(e) => {
                            const nextComps = [...draft.components];
                            const nextItems = [...comp.items];
                            nextItems[iIdx] = { ...item, code: e.target.value };
                            nextComps[cIdx] = { ...comp, items: nextItems };
                            setDraft({ ...draft, components: nextComps });
                          }}
                          className={`${INPUT_CLASS} py-1.5 font-mono text-xs`}
                        />
                      </div>
                      <div className="sm:col-span-8">
                        <label className="mb-1 block text-[11px] font-medium text-[#4C717B] dark:text-[#9FC2CC]">
                          Indikator / Butir Penilaian *
                        </label>
                        <input
                          type="text"
                          value={item.indicator}
                          onChange={(e) => {
                            const nextComps = [...draft.components];
                            const nextItems = [...comp.items];
                            nextItems[iIdx] = { ...item, indicator: e.target.value };
                            nextComps[cIdx] = { ...comp, items: nextItems };
                            setDraft({ ...draft, components: nextComps });
                          }}
                          placeholder="Tuliskan indikator yang diamati pengawas..."
                          className={`${INPUT_CLASS} py-1.5 text-sm`}
                        />
                      </div>
                      <div className="flex items-end justify-end sm:col-span-2">
                        <button
                          type="button"
                          disabled={comp.items.length <= 1}
                          aria-label={`Hapus butir ${item.code}`}
                          onClick={() => {
                            const nextComps = [...draft.components];
                            nextComps[cIdx] = {
                              ...comp,
                              items: comp.items.filter((_, i) => i !== iIdx),
                            };
                            setDraft({ ...draft, components: nextComps });
                          }}
                          className="rounded-xl border border-[#CCE5EB] p-2 text-rose-700 transition-colors hover:bg-rose-50 disabled:opacity-40 dark:border-[#274B58] dark:text-rose-300 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-12 sm:items-end">
                      <div className="sm:col-span-3">
                        <label className="mb-1 block text-[11px] font-medium text-[#4C717B] dark:text-[#9FC2CC]">
                          Tipe Input
                        </label>
                        <select
                          value={item.inputType}
                          onChange={(e) => {
                            const t = e.target.value as ItemInputType;
                            const nextComps = [...draft.components];
                            const nextItems = [...comp.items];
                            nextItems[iIdx] = {
                              ...item,
                              inputType: t,
                              minScore: t === 'scale_1_4' || t === 'scale_1_5' ? 1 : 0,
                              maxScore:
                                t === 'scale_1_4'
                                  ? 4
                                  : t === 'scale_1_5'
                                    ? 5
                                    : t === 'checkbox'
                                      ? 1
                                      : item.maxScore || 100,
                            };
                            nextComps[cIdx] = { ...comp, items: nextItems };
                            setDraft({ ...draft, components: nextComps });
                          }}
                          className={`${INPUT_CLASS} py-1.5 text-xs`}
                        >
                          <option value="scale_1_4">Skala 1–4</option>
                          <option value="scale_1_5">Skala 1–5</option>
                          <option value="numeric">Angka Bebas</option>
                          <option value="checkbox">Ceklis Ya/Tidak</option>
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-[11px] font-medium text-[#4C717B] dark:text-[#9FC2CC]">
                          Skor Min
                        </label>
                        <input
                          type="number"
                          step="any"
                          value={item.minScore}
                          onChange={(e) => {
                            const nextComps = [...draft.components];
                            const nextItems = [...comp.items];
                            nextItems[iIdx] = { ...item, minScore: Number(e.target.value) || 0 };
                            nextComps[cIdx] = { ...comp, items: nextItems };
                            setDraft({ ...draft, components: nextComps });
                          }}
                          className={`${INPUT_CLASS} py-1.5 font-mono text-xs tabular-nums`}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-[11px] font-medium text-[#4C717B] dark:text-[#9FC2CC]">
                          Skor Maks
                        </label>
                        <input
                          type="number"
                          step="any"
                          value={item.maxScore}
                          onChange={(e) => {
                            const nextComps = [...draft.components];
                            const nextItems = [...comp.items];
                            nextItems[iIdx] = { ...item, maxScore: Number(e.target.value) || 1 };
                            nextComps[cIdx] = { ...comp, items: nextItems };
                            setDraft({ ...draft, components: nextComps });
                          }}
                          className={`${INPUT_CLASS} py-1.5 font-mono text-xs tabular-nums`}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-[11px] font-medium text-[#4C717B] dark:text-[#9FC2CC]">
                          Bobot Butir
                        </label>
                        <input
                          type="number"
                          step="any"
                          value={item.weight}
                          onChange={(e) => {
                            const nextComps = [...draft.components];
                            const nextItems = [...comp.items];
                            nextItems[iIdx] = { ...item, weight: Number(e.target.value) || 0 };
                            nextComps[cIdx] = { ...comp, items: nextItems };
                            setDraft({ ...draft, components: nextComps });
                          }}
                          className={`${INPUT_CLASS} py-1.5 font-mono text-xs tabular-nums`}
                        />
                      </div>
                      <div className="flex items-center gap-2 pb-1.5 sm:col-span-3">
                        <input
                          type="checkbox"
                          id={`req-${cIdx}-${iIdx}`}
                          checked={item.isRequired}
                          onChange={(e) => {
                            const nextComps = [...draft.components];
                            const nextItems = [...comp.items];
                            nextItems[iIdx] = { ...item, isRequired: e.target.checked };
                            nextComps[cIdx] = { ...comp, items: nextItems };
                            setDraft({ ...draft, components: nextComps });
                          }}
                          className="h-4 w-4 rounded border-[#CCE5EB] accent-[#D87EA7]"
                        />
                        <label
                          htmlFor={`req-${cIdx}-${iIdx}`}
                          className="text-xs text-[#4C717B] dark:text-[#9FC2CC]"
                        >
                          Wajib dinilai
                        </label>
                      </div>
                    </div>

                    <textarea
                      rows={2}
                      value={item.guidance}
                      onChange={(e) => {
                        const nextComps = [...draft.components];
                        const nextItems = [...comp.items];
                        nextItems[iIdx] = { ...item, guidance: e.target.value };
                        nextComps[cIdx] = { ...comp, items: nextItems };
                        setDraft({ ...draft, components: nextComps });
                      }}
                      placeholder="Deskripsi / kriteria skor 1–4 (opsional, tampil di PDF resmi)"
                      className="w-full rounded-xl border border-[#CCE5EB] bg-[#EFF9FB] px-3 py-2 text-xs text-[#15424E] placeholder:text-[#7FA2AD] focus:border-[#63BAC9] focus:bg-white focus:outline-none dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#EAF6F8] dark:placeholder:text-[#6B909B]"
                    />
                  </div>
                ))}
              </div>

              <div className="border-t border-[#D9ECF0] bg-[#EFF9FB]/50 px-4 py-3 dark:border-[#23434E] dark:bg-[#18333D]/50">
                <button
                  type="button"
                  onClick={() => {
                    const nextComps = [...draft.components];
                    nextComps[cIdx] = {
                      ...comp,
                      items: [...comp.items, makeEmptyItem(cIdx, comp.items.length)],
                    };
                    setDraft({ ...draft, components: nextComps });
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B84F80] hover:underline dark:text-[#EC9BC1]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah Indikator di {comp.code || `Komponen ${cIdx + 1}`}
                </button>
              </div>
            </div>
          ))}
        </section>
      </form>
    );
  }

  // List Mode (grouped by Event)
  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-serif-display text-3xl font-bold tracking-tight text-[#15424E] dark:text-[#EAF6F8]">
            Kelola Rubrik Kegiatan
          </h1>
          <p className="mt-1.5 text-sm text-[#4C717B] dark:text-[#9FC2CC]">
            Tambah jenis kegiatan baru, kelola daftar jabatan panitia, ubah indikator, dan sesuaikan rumus penilaian kapan saja.
          </p>
        </div>
        <motion.button
          whileHover={{ y: -1 }}
          whileTap={{ scale: 0.96 }}
          type="button"
          onClick={() => startCreate(eventFilter !== 'semua' ? eventFilter : undefined)}
          className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[#D87EA7] px-5 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#C46390] whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Tambah Rubrik / Kegiatan
        </motion.button>
      </div>

      {notice && (
        <div className="rounded-xl border border-[#8AD1DC] bg-[#EFF9FB] px-4 py-3 text-sm font-medium text-[#15424E] dark:border-[#63BAC9]/50 dark:bg-[#18333D] dark:text-[#EAF6F8]">
          {notice}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-200">
          {error}
        </div>
      )}

      {/* Search + Event Filter Pills */}
      <div className="space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7FA2AD]" />
          <label htmlFor="builder-search" className="sr-only">
            Cari kegiatan atau jabatan panitia
          </label>
          <input
            id="builder-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari kegiatan, jabatan, atau kode rubrik..."
            className="w-full rounded-xl border border-[#CCE5EB] bg-white py-2.5 pl-11 pr-4 text-sm text-[#15424E] placeholder:text-[#7FA2AD] transition-colors focus:border-[#63BAC9] focus:outline-none focus:ring-2 focus:ring-[#63BAC9]/25 dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#EAF6F8] dark:placeholder:text-[#6B909B]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setEventFilter('semua')}
            className={`min-h-[34px] rounded-full px-4 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              eventFilter === 'semua'
                ? 'bg-[#D87EA7] text-white shadow-sm'
                : 'border border-[#CCE5EB] bg-white text-[#15424E] hover:bg-[#EFF9FB] dark:border-[#274B58] dark:bg-[#132830] dark:text-[#CDE4EA] dark:hover:bg-[#18333D]'
            }`}
          >
            Semua Kegiatan
          </button>
          {allGroups.map((g) => {
            const active = eventFilter === g.name;
            return (
              <button
                key={g.name}
                type="button"
                onClick={() => setEventFilter(g.name)}
                className={`min-h-[34px] rounded-full px-4 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#D87EA7] text-white shadow-sm'
                    : 'border border-[#CCE5EB] bg-white text-[#15424E] hover:bg-[#EFF9FB] dark:border-[#274B58] dark:bg-[#132830] dark:text-[#CDE4EA] dark:hover:bg-[#18333D]'
                }`}
              >
                {g.name}
              </button>
            );
          })}
        </div>
      </div>

      {filteredGroups.length === 0 ? (
        <div className="rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] px-6 py-10 text-center dark:border-[#274B58] dark:bg-[#18333D]">
          <p className="text-sm font-semibold text-[#15424E] dark:text-[#EAF6F8]">
            Tidak ada rubrik yang cocok dengan pencarian Anda.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {filteredGroups.map((group) => (
            <section key={group.name} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D9ECF0] pb-2 dark:border-[#23434E]">
                <div>
                  <h2 className="font-serif-display text-xl font-bold text-[#15424E] dark:text-[#EAF6F8]">
                    {group.displayName}
                  </h2>
                  <p className="text-xs text-[#4C717B] tabular-nums dark:text-[#9FC2CC]">
                    {group.rubrics.length} jabatan · {group.totalIndicators} indikator total
                  </p>
                </div>
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  type="button"
                  onClick={() => startCreate(group.name)}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-[#63BAC9] bg-white px-3.5 py-1 text-xs font-semibold text-[#15424E] transition-colors hover:bg-[#EFF9FB] dark:border-[#63BAC9]/50 dark:bg-[#132830] dark:text-[#EAF6F8] dark:hover:bg-[#18333D]"
                >
                  <Plus className="h-3.5 w-3.5 text-[#287D8D] dark:text-[#7CD0DE]" />
                  Tambah Jabatan
                </motion.button>
              </div>

              <div className="grid gap-3">
                {group.rubrics.map((r, rIdx) => {
                  const itemCount = r.components.reduce((acc, c) => acc + c.items.length, 0);
                  const isRose = rIdx % 2 === 1;
                  return (
                    <div
                      key={r.id}
                      className="overflow-hidden rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] dark:border-[#274B58] dark:bg-[#18333D]"
                    >
                      <div
                        className={`h-1 w-full ${isRose ? 'bg-[#D87EA7]' : 'bg-[#63BAC9]'}`}
                        aria-hidden="true"
                      />
                      <div className="flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center sm:px-5">
                        <div className="flex min-w-0 flex-1 items-start gap-3.5">
                          <span
                            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl font-serif-display text-base font-bold text-white shadow-sm ${
                              isRose ? 'bg-[#D87EA7]' : 'bg-[#63BAC9]'
                            }`}
                          >
                            {getPositionMonogram(r.title)}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-medium text-[#4C717B] dark:text-[#9FC2CC]">
                              <span className="font-mono font-semibold text-[#15424E] dark:text-[#7CD0DE]">
                                {r.code}
                              </span>
                              <span className="mx-1.5" aria-hidden="true">·</span>
                              {r.isActive ? 'Aktif' : 'Nonaktif'}
                              <span className="mx-1.5" aria-hidden="true">·</span>
                              {itemCount} indikator
                            </p>
                            <h3 className="mt-0.5 text-base font-bold text-[#15424E] dark:text-[#EAF6F8]">
                              {r.title}
                            </h3>
                            <p className="mt-0.5 text-xs text-[#4C717B] dark:text-[#9FC2CC]">
                              {FORMULA_LABELS[r.formulaType]?.name} · Skala 0–{formatScore(r.scaleMax)}
                            </p>

                            {confirmDeleteId === r.id && (
                              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200">
                                <span>Hapus rubrik {r.code}?</span>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="rounded-lg border border-[#CCE5EB] bg-white px-2.5 py-1 font-medium text-[#15424E] dark:border-[#274B58] dark:bg-[#132830] dark:text-[#EAF6F8]"
                                >
                                  Batal
                                </button>
                                <button
                                  type="button"
                                  disabled={deletingId === r.id}
                                  onClick={() => void handleDelete(r.id)}
                                  className="rounded-lg bg-rose-600 px-2.5 py-1 font-semibold text-white hover:bg-rose-700"
                                >
                                  {deletingId === r.id ? 'Menghapus...' : 'Ya, Hapus'}
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <motion.button
                            whileTap={{ scale: 0.96 }}
                            type="button"
                            onClick={() => onFillRubric(r)}
                            className="min-h-[36px] rounded-xl bg-[#D87EA7] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#C46390]"
                          >
                            Isi
                          </motion.button>
                          <motion.button
                            whileTap={{ scale: 0.96 }}
                            type="button"
                            onClick={() => startEdit(r)}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#CCE5EB] bg-white px-3 py-1.5 text-xs font-medium text-[#15424E] transition-colors hover:bg-[#F3FBFD] dark:border-[#274B58] dark:bg-[#132830] dark:text-[#EAF6F8] dark:hover:bg-[#0F2026]"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </motion.button>
                          <motion.button
                            whileTap={{ scale: 0.96 }}
                            type="button"
                            onClick={() => startDuplicate(r)}
                            aria-label={`Duplikat ${r.code}`}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#CCE5EB] bg-white px-3 py-1.5 text-xs font-medium text-[#4C717B] transition-colors hover:bg-[#F3FBFD] dark:border-[#274B58] dark:bg-[#132830] dark:text-[#9FC2CC] dark:hover:bg-[#0F2026]"
                          >
                            <Copy className="h-3.5 w-3.5" />
                            Salin
                          </motion.button>
                          <motion.button
                            whileTap={{ scale: 0.96 }}
                            type="button"
                            onClick={() => setConfirmDeleteId(r.id)}
                            aria-label={`Hapus ${r.code}`}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-[#CCE5EB] bg-white px-3 py-1.5 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-50 dark:border-[#274B58] dark:bg-[#132830] dark:text-rose-300 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </motion.button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
