import { useState } from 'react';
import {
  ArrowLeft,
  Copy,
  Loader2,
  Pencil,
  Plus,
  Save,
  Trash2,
  AlertCircle,
  Lock,
  LogIn,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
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
  user: AuthUserProfile | null;
  onSignIn: () => Promise<void>;
  onRubricsChanged: () => Promise<void>;
  onFillRubric: (rubric: Rubric) => void;
}

function makeEmptyItem(compIndex: number, itemIndex: number): RubricItem {
  return {
    clientKey: `i-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    code: `${compIndex + 1}.${itemIndex + 1}`,
    indicator: '',
    guidance: '',
    inputType: 'scale_1_4',
    minScore: 0,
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
    title: '',
    description: '',
    weight: index === 0 ? 100 : 0,
    sortOrder: index,
    items: [makeEmptyItem(index, 0)],
  };
}

function makeEmptyDraft(nextIndex: number): RubricDraft {
  const letter = String.fromCharCode(65 + (nextIndex % 26));
  return {
    code: `RUB-${letter}`,
    title: '',
    description: '',
    category: 'Pelaksanaan Acara',
    formulaType: 'weighted_component',
    customFormula: '',
    scaleMax: 100,
    passingScore: 70,
    gradeThresholds: DEFAULT_GRADE_THRESHOLDS.map((t) => ({ ...t })),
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

export function RubricBuilder({
  rubrics,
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

  const isAdmin = user?.role === 'admin';

  const startCreate = () => {
    setError('');
    setNotice('');
    setEditingId(null);
    setDraft(makeEmptyDraft(rubrics.length));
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
      setDraft(null);
      setEditingId(null);
      setNotice(
        editingId
          ? 'Rubrik berhasil diperbarui. Arsip laporan lama tetap aman dengan snapshot sebelumnya.'
          : 'Rubrik baru berhasil ditambahkan dan siap diisi.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan rubrik.');
    } finally {
      setSaving(false);
    }
  };

  if (!user) {
    return (
      <div className="mx-auto max-w-xl rounded-xl border border-[#E6DDD8] bg-white px-6 py-12 text-center dark:border-[#31262A] dark:bg-[#1A1416]">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#FEF2F2] text-[#B91C1C] dark:bg-[#2D1416] dark:text-[#F87171]">
          <Lock className="h-6 w-6" />
        </div>
        <h1 className="mt-4 text-xl font-bold text-[#1B1314] dark:text-[#F5F1EE]">
          Masuk untuk Mengelola Rubrik
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#625655] dark:text-[#B6A9A6]">
          Pengelola dapat menambah, mengedit, mengatur rumus perhitungan, dan menghapus rubrik langsung dari halaman ini.
        </p>
        <button
          type="button"
          onClick={() => void onSignIn()}
          className="mt-6 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#B91C1C] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#8E1515] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C]"
        >
          <LogIn className="h-4 w-4" />
          Masuk dengan Google
        </button>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-xl rounded-xl border border-[#E6DDD8] bg-white px-6 py-12 text-center dark:border-[#31262A] dark:bg-[#1A1416]">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#FBF6E9] text-[#B8860B] dark:bg-[#2B2214] dark:text-[#E5B53B]">
          <Lock className="h-6 w-6" />
        </div>
        <h1 className="mt-4 text-xl font-bold text-[#1B1314] dark:text-[#F5F1EE]">
          Akses Khusus Pengelola
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#625655] dark:text-[#B6A9A6]">
          Akun Anda terdaftar dengan peran <strong>Pengawas</strong>. Anda tetap dapat mengisi seluruh rubrik aktif, mengunggah bukti dokumentasi, menandatangani laporan, dan mengunduh PDF.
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

    // Quick sample simulation (all items scored at 75% of max)
    const sampleScores: Record<string, number> = {};
    draft.components.forEach((c) => {
      c.items.forEach((item) => {
        sampleScores[item.code] = Math.round((item.maxScore * 0.75) * 100) / 100;
      });
    });
    const simResult = calculateRubricScore(draft, sampleScores);

    return (
      <form onSubmit={handleSave} className="space-y-6 pb-12">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <button
              type="button"
              onClick={() => {
                setDraft(null);
                setEditingId(null);
                setError('');
              }}
              className="mb-2 inline-flex items-center gap-1.5 text-sm font-medium text-[#625655] dark:text-[#B6A9A6] hover:text-[#1B1314]"
            >
              <ArrowLeft className="h-4 w-4" />
              Kembali ke Daftar Rubrik
            </button>
            <h1 className="text-2xl font-bold tracking-tight text-[#1B1314] dark:text-[#F5F1EE]">
              {editingId ? 'Edit Rubrik Pengawasan' : 'Tambah Rubrik Pengawasan Baru'}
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
              className="min-h-[40px] rounded-lg border border-[#E6DDD8] bg-white px-4 py-2 text-sm font-medium text-[#1B1314] hover:bg-[#FAF7F5]"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#B91C1C] px-5 py-2 text-sm font-semibold text-white hover:bg-[#8E1515] disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              {saving ? 'Menyimpan...' : 'Simpan Rubrik'}
            </button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-[#B91C1C]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Section 1: Basic Info */}
        <section className="rounded-xl border border-[#E6DDD8] bg-white p-5 dark:border-[#31262A] dark:bg-[#1A1416] sm:p-6">
          <h2 className="text-base font-bold text-[#1B1314] dark:text-[#F5F1EE]">Informasi Dasar Rubrik</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="rb-code" className="mb-1.5 block text-xs font-medium text-[#625655] dark:text-[#B6A9A6]">
                Kode Rubrik *
              </label>
              <input
                id="rb-code"
                type="text"
                value={draft.code}
                onChange={(e) => setDraft({ ...draft, code: e.target.value })}
                placeholder="RUB-D"
                className="w-full rounded-lg border border-[#E6DDD8] bg-white px-3 py-2 font-mono text-sm text-[#1B1314] dark:border-[#31262A] dark:bg-[#140F11] dark:text-[#F5F1EE] focus:border-[#B91C1C] focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="rb-title" className="mb-1.5 block text-xs font-medium text-[#625655] dark:text-[#B6A9A6]">
                Nama Rubrik *
              </label>
              <input
                id="rb-title"
                type="text"
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                placeholder="Rubrik Pengawasan Kepanitiaan D — ..."
                className="w-full rounded-lg border border-[#E6DDD8] bg-white px-3 py-2 text-sm text-[#1B1314] dark:border-[#31262A] dark:bg-[#140F11] dark:text-[#F5F1EE] focus:border-[#B91C1C] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="rb-cat" className="mb-1.5 block text-xs font-medium text-[#625655] dark:text-[#B6A9A6]">
                Kategori
              </label>
              <input
                id="rb-cat"
                type="text"
                value={draft.category}
                onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                placeholder="Pelaksanaan Acara"
                className="w-full rounded-lg border border-[#E6DDD8] bg-white px-3 py-2 text-sm text-[#1B1314] dark:border-[#31262A] dark:bg-[#140F11] dark:text-[#F5F1EE] focus:border-[#B91C1C] focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-4">
              <label htmlFor="rb-desc" className="mb-1.5 block text-xs font-medium text-[#625655] dark:text-[#B6A9A6]">
                Deskripsi Singkat
              </label>
              <textarea
                id="rb-desc"
                rows={2}
                value={draft.description}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                placeholder="Jelaskan fokus penilaian rubrik ini..."
                className="w-full rounded-lg border border-[#E6DDD8] bg-white px-3 py-2 text-sm text-[#1B1314] dark:border-[#31262A] dark:bg-[#140F11] dark:text-[#F5F1EE] focus:border-[#B91C1C] focus:outline-none"
              />
            </div>
          </div>

          <div className="mt-4 flex items-center gap-2.5">
            <input
              id="rb-active"
              type="checkbox"
              checked={draft.isActive}
              onChange={(e) => setDraft({ ...draft, isActive: e.target.checked })}
              className="h-4 w-4 rounded border-[#E6DDD8] text-[#B91C1C] focus:ring-[#B91C1C]"
            />
            <label htmlFor="rb-active" className="text-sm text-[#1B1314]">
              Tampilkan rubrik ini agar dapat diisi oleh pengawas
            </label>
          </div>
        </section>

        {/* Section 2: Formula & Grade Rules */}
        <section className="rounded-xl border border-[#E6DDD8] bg-white p-5 dark:border-[#31262A] dark:bg-[#1A1416] sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#1B1314] dark:text-[#F5F1EE]">Rumus Perhitungan Nilai</h2>
              <p className="mt-0.5 text-xs text-[#625655] dark:text-[#B6A9A6]">
                Sesuaikan metode hitung agar cocok dengan ketentuan file rubrik resmi Anda.
              </p>
            </div>
            <div className="rounded-lg bg-[#FAF7F5] px-3 py-1.5 text-xs text-[#625655] dark:text-[#B6A9A6]">
              Simulasi (semua butir 75%):{' '}
              <strong className="font-mono text-[#B91C1C] tabular-nums">
                {simResult.formulaError ? 'Rumus belum valid' : `${formatScore(simResult.finalScore)} (${simResult.gradeLetter})`}
              </strong>
            </div>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <label htmlFor="rb-formula" className="mb-1.5 block text-xs font-medium text-[#625655] dark:text-[#B6A9A6]">
                Metode Perhitungan
              </label>
              <select
                id="rb-formula"
                value={draft.formulaType}
                onChange={(e) =>
                  setDraft({ ...draft, formulaType: e.target.value as FormulaType })
                }
                className="w-full rounded-lg border border-[#E6DDD8] bg-white px-3 py-2 text-sm text-[#1B1314] focus:border-[#B91C1C] focus:outline-none"
              >
                {Object.entries(FORMULA_LABELS).map(([key, info]) => (
                  <option key={key} value={key}>
                    {info.name}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-xs text-[#625655] dark:text-[#B6A9A6]">
                {FORMULA_LABELS[draft.formulaType].description}
              </p>
            </div>
            <div>
              <label htmlFor="rb-scale" className="mb-1.5 block text-xs font-medium text-[#625655] dark:text-[#B6A9A6]">
                Skala Nilai Akhir
              </label>
              <input
                id="rb-scale"
                type="number"
                min={1}
                max={1000}
                value={draft.scaleMax}
                onChange={(e) => setDraft({ ...draft, scaleMax: Number(e.target.value) || 100 })}
                className="w-full rounded-lg border border-[#E6DDD8] bg-white px-3 py-2 font-mono text-sm text-[#1B1314] dark:border-[#31262A] dark:bg-[#140F11] dark:text-[#F5F1EE] tabular-nums focus:border-[#B91C1C] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="rb-pass" className="mb-1.5 block text-xs font-medium text-[#625655] dark:text-[#B6A9A6]">
                Batas Lulus / Standar
              </label>
              <input
                id="rb-pass"
                type="number"
                min={0}
                max={draft.scaleMax}
                value={draft.passingScore}
                onChange={(e) => setDraft({ ...draft, passingScore: Number(e.target.value) || 0 })}
                className="w-full rounded-lg border border-[#E6DDD8] bg-white px-3 py-2 font-mono text-sm text-[#1B1314] dark:border-[#31262A] dark:bg-[#140F11] dark:text-[#F5F1EE] tabular-nums focus:border-[#B91C1C] focus:outline-none"
              />
            </div>
          </div>

          {draft.formulaType === 'custom_expression' && (
            <div className="mt-4 rounded-lg border border-[#E6DDD8] bg-[#FAF7F5] p-4">
              <label
                htmlFor="rb-custom-expr"
                className="mb-1.5 block text-xs font-semibold text-[#1B1314]"
              >
                Ekspresi Rumus Kustom
              </label>
              <input
                id="rb-custom-expr"
                type="text"
                value={draft.customFormula}
                onChange={(e) => setDraft({ ...draft, customFormula: e.target.value })}
                placeholder="Contoh: (k1 * 0.4) + (k2 * 0.6)"
                className="w-full rounded-lg border border-[#E6DDD8] bg-white px-3 py-2 font-mono text-sm text-[#1B1314] focus:border-[#B91C1C] focus:outline-none"
              />
              <p className="mt-2 text-xs text-[#625655] dark:text-[#B6A9A6]">
                Variabel tersedia: <code className="font-mono">total_skor</code>,{' '}
                <code className="font-mono">skor_maksimal</code>,{' '}
                <code className="font-mono">rata_rata</code>,{' '}
                <code className="font-mono">skor_terbobot</code>, serta kode komponen huruf kecil (mis.{' '}
                {draft.components.map((c) => c.code.toLowerCase()).join(', ') || 'k1'}).
              </p>
              {simResult.formulaError && (
                <p className="mt-1.5 text-xs font-medium text-[#B91C1C]">
                  {simResult.formulaError}
                </p>
              )}
            </div>
          )}

          {/* Grade Thresholds */}
          <div className="mt-5 border-t border-[#E6DDD8] dark:border-[#31262A] pt-4">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-semibold text-[#625655] dark:text-[#B6A9A6]">Ketentuan Predikat Nilai</p>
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
                className="text-xs font-medium text-[#B91C1C] dark:text-[#E5B53B] hover:underline"
              >
                + Tambah Predikat
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {draft.gradeThresholds.map((tier, idx) => (
                <div
                  key={idx}
                  className="flex flex-col gap-2 rounded-lg border border-[#E6DDD8] p-3"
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
                      className="w-12 rounded border border-[#E6DDD8] px-2 py-1 text-center font-mono text-xs font-bold"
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
                      className="min-w-0 flex-1 rounded border border-[#E6DDD8] px-2 py-1 text-xs"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-[#625655] dark:text-[#B6A9A6]">Min ≥</span>
                    <input
                      type="number"
                      value={tier.minScore}
                      onChange={(e) => {
                        const next = [...draft.gradeThresholds];
                        next[idx] = { ...tier, minScore: Number(e.target.value) || 0 };
                        setDraft({ ...draft, gradeThresholds: next });
                      }}
                      aria-label={`Skor minimal predikat ${idx + 1}`}
                      className="w-16 rounded border border-[#E6DDD8] px-2 py-1 text-right font-mono text-xs tabular-nums"
                    />
                    <select
                      value={tier.tone}
                      onChange={(e) => {
                        const next = [...draft.gradeThresholds];
                        next[idx] = { ...tier, tone: e.target.value as GradeTone };
                        setDraft({ ...draft, gradeThresholds: next });
                      }}
                      aria-label={`Warna label predikat ${idx + 1}`}
                      className="rounded border border-[#E6DDD8] px-1.5 py-1 text-[11px]"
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
                        className="text-[#B91C1C]"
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
              <h2 className="text-base font-bold text-[#1B1314] dark:text-[#F5F1EE]">
                Komponen & Butir Indikator Penilaian
              </h2>
              <p className="text-xs text-[#625655] dark:text-[#B6A9A6]">
                {draft.formulaType === 'weighted_component' && (
                  <>
                    Total bobot komponen saat ini:{' '}
                    <strong
                      className={`font-mono tabular-nums ${
                        Math.abs(totalCompWeight - 100) < 0.01
                          ? 'text-[#0F766E]'
                          : 'text-[#B45309]'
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
                    <strong className="font-mono text-[#B91C1C] tabular-nums">
                      {formatScore(totalItemWeight)}
                    </strong>
                  </>
                )}
              </p>
            </div>
            <button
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
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#B91C1C] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#B91C1C] hover:bg-[#FEF2F2]"
            >
              <Plus className="h-4 w-4" />
              Tambah Komponen
            </button>
          </div>

          {draft.components.map((comp, cIdx) => (
            <div
              key={comp.clientKey ?? comp.id ?? cIdx}
              className="rounded-xl border border-[#E6DDD8] bg-white dark:border-[#31262A] dark:bg-[#1A1416]"
            >
              {/* Component Header */}
              <div className="grid gap-3 border-b border-[#E6DDD8] bg-[#FAF7F5] p-4 dark:border-[#31262A] dark:bg-[#140F11] sm:grid-cols-12 sm:items-end">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-medium text-[#625655] dark:text-[#B6A9A6]">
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
                    className="w-full rounded-md border border-[#E6DDD8] bg-white px-2.5 py-1.5 text-[#1B1314] dark:border-[#31262A] dark:bg-[#140F11] dark:text-[#F5F1EE] font-mono text-sm"
                  />
                </div>
                <div className="sm:col-span-5">
                  <label className="mb-1 block text-[11px] font-medium text-[#625655] dark:text-[#B6A9A6]">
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
                    placeholder="Contoh: Persiapan & Perencanaan"
                    className="w-full rounded-md border border-[#E6DDD8] bg-white px-2.5 py-1.5 text-[#1B1314] dark:border-[#31262A] dark:bg-[#140F11] dark:text-[#F5F1EE] text-sm font-medium"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="mb-1 block text-[11px] font-medium text-[#625655] dark:text-[#B6A9A6]">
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
                    className="w-full rounded-md border border-[#E6DDD8] bg-white px-2.5 py-1.5 text-[#1B1314] dark:border-[#31262A] dark:bg-[#140F11] dark:text-[#F5F1EE] font-mono text-sm tabular-nums"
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
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-[#E6DDD8] bg-white px-2.5 py-1 text-xs font-medium text-[#B91C1C] hover:bg-red-50 disabled:opacity-40"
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
                    className="w-full rounded-md border border-[#E6DDD8] bg-white px-2.5 py-1.5 text-[#1B1314] dark:border-[#31262A] dark:bg-[#140F11] dark:text-[#F5F1EE] text-xs text-[#625655] dark:text-[#B6A9A6]"
                  />
                </div>
              </div>

              {/* Items List */}
              <div className="divide-y divide-[#EFE7E3] dark:divide-[#2A2023]">
                {comp.items.map((item, iIdx) => (
                  <div key={item.clientKey ?? item.id ?? iIdx} className="space-y-3 p-4">
                    <div className="grid gap-3 sm:grid-cols-12">
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-[11px] text-[#625655] dark:text-[#B6A9A6]">Kode Butir</label>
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
                          className="w-full rounded-md border border-[#E6DDD8] bg-white px-2.5 py-1.5 text-[#1B1314] dark:border-[#31262A] dark:bg-[#140F11] dark:text-[#F5F1EE] font-mono text-xs"
                        />
                      </div>
                      <div className="sm:col-span-8">
                        <label className="mb-1 block text-[11px] text-[#625655] dark:text-[#B6A9A6]">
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
                          className="w-full rounded-md border border-[#E6DDD8] bg-white px-2.5 py-1.5 text-[#1B1314] dark:border-[#31262A] dark:bg-[#140F11] dark:text-[#F5F1EE] text-sm"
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
                          className="rounded-md border border-[#E6DDD8] p-2 text-[#B91C1C] hover:bg-red-50 disabled:opacity-40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-12 sm:items-end">
                      <div className="sm:col-span-3">
                        <label className="mb-1 block text-[11px] text-[#625655] dark:text-[#B6A9A6]">Tipe Input</label>
                        <select
                          value={item.inputType}
                          onChange={(e) => {
                            const t = e.target.value as ItemInputType;
                            const nextComps = [...draft.components];
                            const nextItems = [...comp.items];
                            nextItems[iIdx] = {
                              ...item,
                              inputType: t,
                              minScore: 0,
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
                          className="w-full rounded-md border border-[#E6DDD8] bg-white px-2.5 py-1.5 text-[#1B1314] dark:border-[#31262A] dark:bg-[#140F11] dark:text-[#F5F1EE] text-xs"
                        >
                          <option value="scale_1_4">Skala 1–4</option>
                          <option value="scale_1_5">Skala 1–5</option>
                          <option value="numeric">Angka Bebas</option>
                          <option value="checkbox">Ceklis Ya/Tidak</option>
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-[11px] text-[#625655] dark:text-[#B6A9A6]">Skor Min</label>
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
                          className="w-full rounded-md border border-[#E6DDD8] bg-white px-2.5 py-1.5 text-[#1B1314] dark:border-[#31262A] dark:bg-[#140F11] dark:text-[#F5F1EE] font-mono text-xs tabular-nums"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-[11px] text-[#625655] dark:text-[#B6A9A6]">Skor Maks</label>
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
                          className="w-full rounded-md border border-[#E6DDD8] bg-white px-2.5 py-1.5 text-[#1B1314] dark:border-[#31262A] dark:bg-[#140F11] dark:text-[#F5F1EE] font-mono text-xs tabular-nums"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-[11px] text-[#625655] dark:text-[#B6A9A6]">Bobot Butir</label>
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
                          className="w-full rounded-md border border-[#E6DDD8] bg-white px-2.5 py-1.5 text-[#1B1314] dark:border-[#31262A] dark:bg-[#140F11] dark:text-[#F5F1EE] font-mono text-xs tabular-nums"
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
                          className="h-4 w-4 rounded border-[#E6DDD8]"
                        />
                        <label htmlFor={`req-${cIdx}-${iIdx}`} className="text-xs text-[#625655] dark:text-[#B6A9A6]">
                          Wajib dinilai
                        </label>
                      </div>
                    </div>

                    <input
                      type="text"
                      value={item.guidance}
                      onChange={(e) => {
                        const nextComps = [...draft.components];
                        const nextItems = [...comp.items];
                        nextItems[iIdx] = { ...item, guidance: e.target.value };
                        nextComps[cIdx] = { ...comp, items: nextItems };
                        setDraft({ ...draft, components: nextComps });
                      }}
                      placeholder="Panduan pemberian nilai / kriteria (opsional)"
                      className="w-full rounded-md border border-[#E6DDD8] bg-[#FAF7F5] px-2.5 py-1.5 text-xs text-[#625655] dark:text-[#B6A9A6] focus:bg-white focus:outline-none"
                    />
                  </div>
                ))}
              </div>

              <div className="border-t border-[#E6DDD8] dark:border-[#31262A] px-4 py-3">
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
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B91C1C] dark:text-[#E5B53B] hover:underline"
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

  // List Mode
  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#1B1314] dark:text-[#F5F1EE] sm:text-3xl">
            Kelola Rubrik Pengawasan
          </h1>
          <p className="mt-1 text-sm text-[#625655] dark:text-[#B6A9A6]">
            Tambahkan jenis rubrik baru, ubah komponen & indikator, serta atur rumus perhitungan kapan saja tanpa mengubah sistem.
          </p>
        </div>
        <button
          type="button"
          onClick={startCreate}
          className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-[#B91C1C] px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#8E1515] whitespace-nowrap shrink-0 dark:bg-[#DC2626] dark:hover:bg-[#B91C1C]"
        >
          <Plus className="h-4 w-4" />
          Tambah Rubrik Baru
        </button>
      </div>

      {notice && (
        <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-[#0F766E] dark:border-teal-900 dark:bg-teal-950/50 dark:text-teal-200">
          {notice}
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-[#B91C1C] dark:border-red-900 dark:bg-red-950/50 dark:text-red-200">
          {error}
        </div>
      )}

      <div className="grid gap-4">
        {rubrics.map((r) => {
          const itemCount = r.components.reduce((acc, c) => acc + c.items.length, 0);
          return (
            <div
              key={r.id}
              className="flex flex-col justify-between gap-4 rounded-xl border border-[#E6DDD8] bg-white p-5 dark:border-[#31262A] dark:bg-[#1A1416] sm:flex-row sm:items-center sm:p-6"
            >
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-[#625655] dark:text-[#B6A9A6]">
                  <span className="font-mono font-semibold text-[#B91C1C] dark:text-[#E5B53B]">
                    {r.code}
                  </span>
                  <span className="mx-2" aria-hidden="true">·</span>
                  {r.category}
                  <span className="mx-2" aria-hidden="true">·</span>
                  {r.isActive ? 'Aktif' : 'Nonaktif'}
                </p>
                <h2 className="mt-1 text-lg font-bold text-[#1B1314] dark:text-[#F5F1EE]">
                  {r.title}
                </h2>
                <p className="mt-1 text-xs text-[#625655] dark:text-[#B6A9A6]">
                  {r.components.length} komponen
                  <span className="mx-2" aria-hidden="true">·</span>
                  {itemCount} butir indikator
                  <span className="mx-2" aria-hidden="true">·</span>
                  {FORMULA_LABELS[r.formulaType]?.name}
                  <span className="mx-2" aria-hidden="true">·</span>
                  Skala 0–{formatScore(r.scaleMax)}
                </p>

                {confirmDeleteId === r.id && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-[#7F1D1D] dark:border-red-900 dark:bg-red-950/60 dark:text-red-200">
                    <span>Hapus rubrik {r.code}?</span>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="rounded border border-[#E6DDD8] bg-white px-2.5 py-1 font-medium text-[#1B1314] dark:border-[#31262A] dark:bg-[#1E171A] dark:text-[#F5F1EE]"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === r.id}
                      onClick={() => void handleDelete(r.id)}
                      className="rounded bg-[#B91C1C] px-2.5 py-1 font-semibold text-white"
                    >
                      {deletingId === r.id ? 'Menghapus...' : 'Ya, Hapus'}
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onFillRubric(r)}
                  className="min-h-[38px] rounded-lg border border-[#E6DDD8] bg-white px-3.5 py-1.5 text-xs font-medium text-[#1B1314] hover:bg-[#FAF7F5] dark:border-[#31262A] dark:bg-[#140F11] dark:text-[#F5F1EE] dark:hover:bg-[#241B1E]"
                >
                  Isi
                </button>
                <button
                  type="button"
                  onClick={() => startEdit(r)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E6DDD8] bg-white px-3.5 py-1.5 text-xs font-medium text-[#1B1314] hover:bg-[#FAF7F5] dark:border-[#31262A] dark:bg-[#140F11] dark:text-[#F5F1EE] dark:hover:bg-[#241B1E]"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => startDuplicate(r)}
                  aria-label={`Duplikat ${r.code}`}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E6DDD8] bg-white px-3 py-1.5 text-xs font-medium text-[#625655] dark:text-[#B6A9A6] hover:bg-[#FAF7F5] dark:border-[#31262A] dark:bg-[#140F11] dark:text-[#B6A9A6] dark:hover:bg-[#241B1E]"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Salin
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(r.id)}
                  aria-label={`Hapus ${r.code}`}
                  className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#E6DDD8] bg-white px-3 py-1.5 text-xs font-medium text-[#B91C1C] hover:bg-red-50 dark:border-[#31262A] dark:bg-[#140F11] dark:text-red-400 dark:hover:bg-red-950/40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
