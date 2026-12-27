import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  LogIn,
  MessageSquarePlus,
  Send,
  Users,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  calculateRubricScore,
  formatDateId,
  formatScore,
  getItemScoreValue,
} from '../lib/scoring.ts';
import { SignaturePad } from './SignaturePad.tsx';
import type {
  AuthUserProfile,
  CollabInviteView,
  RubricItem,
} from '../lib/types.ts';

interface CollabFillViewProps {
  token: string;
  user: AuthUserProfile | null;
  authReady: boolean;
  onRequireSignIn: () => Promise<AuthUserProfile | null>;
  onGoHome: () => void;
}

function getItemKey(item: RubricItem): string {
  return item.id !== undefined ? String(item.id) : item.code;
}

export function CollabFillView({
  token,
  user,
  authReady,
  onRequireSignIn,
  onGoHome,
}: CollabFillViewProps) {
  const [invite, setInvite] = useState<CollabInviteView | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [name, setName] = useState('');
  const [roleLabel, setRoleLabel] = useState('');
  const [scores, setScores] = useState<Record<string, number>>({});
  const [itemNotes, setItemNotes] = useState<Record<string, string>>({});
  const [expandedNotes, setExpandedNotes] = useState<Record<string, boolean>>({});
  const [signatureDataUrl, setSignatureDataUrl] = useState('');
  const [hydratedSelf, setHydratedSelf] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [savedMode, setSavedMode] = useState<'created' | 'updated' | null>(null);

  const fetchInvite = useCallback(
    async (withAuth: boolean) => {
      setLoading(true);
      setLoadError('');
      try {
        const res = withAuth
          ? await authFetch(`/api/collab/${encodeURIComponent(token)}`)
          : await fetch(`/api/collab/${encodeURIComponent(token)}`);
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          throw new Error('Server tidak mengembalikan data JSON yang valid.');
        }
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Link kolaborasi tidak dapat dimuat.');
        }
        const nextInvite: CollabInviteView = data.invite;
        setInvite(nextInvite);

        if (nextInvite.selfEntry) {
          setName(nextInvite.selfEntry.name || '');
          setRoleLabel(nextInvite.selfEntry.roleLabel || '');
          setScores(nextInvite.selfEntry.scores || {});
          setItemNotes(nextInvite.selfEntry.itemNotes || {});
          setSignatureDataUrl(nextInvite.selfEntry.signatureDataUrl || '');
          const exp: Record<string, boolean> = {};
          for (const [k, v] of Object.entries(nextInvite.selfEntry.itemNotes || {})) {
            if (v && v.trim()) exp[k] = true;
          }
          setExpandedNotes(exp);
          setHydratedSelf(true);
        }
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Gagal membuka link kolaborasi.');
      } finally {
        setLoading(false);
      }
    },
    [token],
  );

  useEffect(() => {
    if (!authReady) return;
    void fetchInvite(Boolean(user));
  }, [authReady, user, fetchInvite]);

  // Pre-fill display name once user signs in (if not already editing a saved self entry)
  useEffect(() => {
    if (user && !hydratedSelf && !name.trim() && user.displayName) {
      setName(user.displayName);
    }
  }, [user, hydratedSelf, name]);

  const scoring = useMemo(() => {
    if (!invite) return null;
    return calculateRubricScore(invite.rubric, scores);
  }, [invite, scores]);

  const setScoreValue = (item: RubricItem, val: number | null) => {
    const key = getItemKey(item);
    setScores((prev) => {
      const next = { ...prev };
      if (val === null || Number.isNaN(val)) {
        delete next[key];
      } else {
        next[key] = val;
      }
      return next;
    });
  };

  const setNoteValue = (item: RubricItem, note: string) => {
    const key = getItemKey(item);
    setItemNotes((prev) => ({ ...prev, [key]: note }));
  };

  const handleSubmit = async () => {
    if (!invite || !scoring) return;
    setSubmitError('');

    if (invite.expired) {
      setSubmitError('Link kolaborasi ini sudah kedaluwarsa. Minta admin membuat link baru.');
      return;
    }
    if (name.trim().length < 2) {
      setSubmitError('Nama lengkap pengawas wajib diisi minimal 2 karakter.');
      return;
    }
    if (scoring.requiredMissing.length > 0) {
      setSubmitError(
        `Masih ada ${scoring.requiredMissing.length} indikator wajib yang belum diisi (${scoring.requiredMissing.slice(0, 4).join(', ')}).`,
      );
      return;
    }
    if (!signatureDataUrl || signatureDataUrl.length < 100) {
      setSubmitError('Tanda tangan digital pengawas wajib dibubuhkan sebelum mengirim.');
      return;
    }

    let activeUser = user;
    if (!activeUser) {
      activeUser = await onRequireSignIn();
      if (!activeUser) {
        setSubmitError('Silakan masuk dengan akun Google terlebih dahulu untuk mengirim penilaian.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = await authFetch(`/api/collab/${encodeURIComponent(token)}/entries`, {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          roleLabel: roleLabel.trim() || undefined,
          scores,
          itemNotes,
          signatureDataUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menyimpan penilaian kolaborasi.');
      }
      setInvite(data.invite);
      setSavedMode(data.updatedExisting ? 'updated' : 'created');
      setHydratedSelf(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Gagal mengirim penilaian kolaborasi.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading || !authReady) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
        <Loader2 className="h-7 w-7 animate-spin text-[#287D8D]" />
        <p className="text-sm font-medium text-[#4C717B] dark:text-[#9FC2CC]">
          Memuat formulir kolaborasi pengawas...
        </p>
      </div>
    );
  }

  if (loadError || !invite) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-rose-200 bg-rose-50 px-6 py-10 text-center dark:border-rose-900/60 dark:bg-rose-950/40">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-100 text-rose-700 dark:bg-rose-900/60 dark:text-rose-200">
          <AlertCircle className="h-6 w-6" />
        </div>
        <h1 className="mt-4 font-serif-display text-2xl font-bold text-[#15424E] dark:text-[#EAF6F8]">
          Link Kolaborasi Tidak Tersedia
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#4C717B] dark:text-[#9FC2CC]">
          {loadError || 'Link mungkin sudah dinonaktifkan, salah ketik, atau kedaluwarsa.'}
        </p>
        <button
          type="button"
          onClick={onGoHome}
          className="mt-6 inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#D87EA7] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#C46390]"
        >
          <ArrowLeft className="h-4 w-4" />
          Kembali ke Beranda
        </button>
      </div>
    );
  }

  const rubric = invite.rubric;
  const totalItems = scoring?.totalItems ?? 0;
  const answeredItems = scoring?.answeredItems ?? 0;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col gap-4 border-b border-[#D9ECF0] pb-5 dark:border-[#23434E] lg:flex-row lg:items-end lg:justify-between">
        <div>
          <button
            type="button"
            onClick={onGoHome}
            className="mb-2 inline-flex items-center gap-1.5 text-sm font-medium text-[#4C717B] transition-colors hover:text-[#15424E] dark:text-[#9FC2CC] dark:hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            Ke Halaman Utama
          </button>
          <p className="font-mono text-xs font-semibold text-[#287D8D] dark:text-[#7CD0DE]">
            Kolaborasi · {invite.submissionCode} · {rubric.code}
          </p>
          <h1 className="mt-1 font-serif-display text-3xl font-bold tracking-tight text-[#15424E] dark:text-[#EAF6F8]">
            {rubric.title}
          </h1>
          <p className="mt-1 text-sm text-[#4C717B] dark:text-[#9FC2CC]">
            {invite.committeeName || rubric.category} · {formatDateId(invite.assessmentDate)} · Pengawas 1:{' '}
            <strong className="font-semibold text-[#15424E] dark:text-[#EAF6F8]">
              {invite.primaryAssessorName}
            </strong>
          </p>
        </div>

        <div className="shrink-0 rounded-xl border border-[#CCE5EB] bg-[#EFF9FB] px-4 py-2.5 text-xs dark:border-[#274B58] dark:bg-[#18333D]">
          <p className="text-[#4C717B] dark:text-[#9FC2CC]">Nilai Gabungan Saat Ini</p>
          <p className="mt-0.5 font-mono text-lg font-bold text-[#15424E] tabular-nums dark:text-[#EAF6F8]">
            {formatScore(invite.averageScore)}{' '}
            <span className="text-xs font-semibold text-[#C46390]">
              ({invite.gradeLetter} · {invite.participants.length} pengawas)
            </span>
          </p>
        </div>
      </div>

      {/* Confirmation Banner */}
      {savedMode && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 dark:border-emerald-800/70 dark:bg-emerald-950/40"
        >
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                {savedMode === 'updated'
                  ? 'Penilaian dan tanda tangan Anda berhasil diperbarui!'
                  : 'Penilaian dan tanda tangan Anda berhasil digabungkan ke laporan utama!'}
              </p>
              <p className="text-xs leading-relaxed text-emerald-800 dark:text-emerald-300">
                Nilai akhir gabungan sekarang adalah{' '}
                <strong className="font-mono">{formatScore(invite.averageScore)}</strong> ({invite.gradeLetter} · {invite.gradeLabel}) dari{' '}
                <strong>{invite.participants.length} pengawas</strong>. Admin / Pengawas 1 dapat langsung membuka laporan dan mengunduh PDF gabungan terbaru.
              </p>
            </div>
          </div>
        </motion.div>
      )}

      {invite.expired && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          Link kolaborasi ini sudah kedaluwarsa per {formatDateId(invite.expiresAt.slice(0, 10))}. Anda tetap dapat melihat ringkasan, tetapi tidak dapat mengirim penilaian baru.
        </div>
      )}

      {!user && !invite.expired && (
        <div className="flex flex-col items-start justify-between gap-3 rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] px-5 py-4 sm:flex-row sm:items-center dark:border-[#274B58] dark:bg-[#18333D]">
          <p className="text-xs leading-relaxed text-[#4C717B] dark:text-[#9FC2CC]">
            Anda dapat langsung mengisi indikator dan tanda tangan di bawah. Saat menyimpan (atau sekarang jika Anda ingin memuat ulang isian Anda sebelumnya), masuk menggunakan akun Google Anda.
          </p>
          <button
            type="button"
            onClick={() => void onRequireSignIn()}
            className="inline-flex min-h-[38px] shrink-0 items-center gap-2 rounded-xl bg-white px-4 py-2 text-xs font-semibold text-[#15424E] border border-[#CCE5EB] shadow-sm hover:bg-[#F3FBFD] whitespace-nowrap dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#EAF6F8]"
          >
            <LogIn className="h-3.5 w-3.5" />
            Masuk Google
          </button>
        </div>
      )}

      {/* Existing Participants Strip */}
      <section className="rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] p-5 dark:border-[#274B58] dark:bg-[#18333D]">
        <div className="flex items-center gap-2 text-sm font-bold text-[#15424E] dark:text-[#EAF6F8]">
          <Users className="h-4 w-4 text-[#287D8D]" />
          Pengawas yang Sudah Tercatat ({invite.participants.length})
        </div>
        <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {invite.participants.map((p, idx) => (
            <div
              key={`${p.name}-${idx}`}
              className={`flex items-center justify-between gap-3 rounded-xl border bg-white px-3.5 py-2.5 dark:bg-[#0F2026] ${
                p.isSelf
                  ? 'border-[#D87EA7] ring-1 ring-[#D87EA7]/30'
                  : 'border-[#CCE5EB] dark:border-[#274B58]'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold text-white ${
                    idx % 2 === 1 ? 'bg-[#D87EA7]' : 'bg-[#63BAC9]'
                  }`}
                >
                  P{idx + 1}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-[#15424E] dark:text-[#EAF6F8]">
                    {p.name}
                    {p.isSelf ? ' (Anda)' : ''}
                  </p>
                  <p className="truncate text-[11px] text-[#4C717B] dark:text-[#9FC2CC]">
                    {p.roleLabel || (p.isPrimary ? 'Pengawas Utama' : 'Pengawas Tambahan')}
                    {p.hasSignature ? ' · TTD ✓' : ''}
                  </p>
                </div>
              </div>
              <span className="shrink-0 font-mono text-xs font-bold text-[#15424E] tabular-nums dark:text-[#EAF6F8]">
                {formatScore(p.finalScore)} ({p.gradeLetter})
              </span>
            </div>
          ))}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        {/* Form Column */}
        <div className="space-y-6 lg:col-span-8">
          {/* 1. Identity */}
          <section className="overflow-hidden rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] dark:border-[#274B58] dark:bg-[#18333D]">
            <div className="h-1 w-full bg-[#63BAC9]" aria-hidden="true" />
            <div className="p-5 sm:p-6">
              <h2 className="font-serif-display text-xl font-bold text-[#15424E] dark:text-[#EAF6F8]">
                1. Identitas Pengawas Tambahan
              </h2>
              <p className="mt-0.5 text-sm text-[#4C717B] dark:text-[#9FC2CC]">
                {hydratedSelf
                  ? 'Anda sudah pernah mengirim penilaian lewat link ini. Ubah isian jika ingin memperbarui nilai atau tanda tangan Anda.'
                  : 'Isi nama lengkap dan NIM / peran Anda sebagai pengawas yang ikut menilai.'}
              </p>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="collab-name"
                    className="mb-1.5 block text-xs font-semibold text-[#15424E] dark:text-[#EAF6F8]"
                  >
                    Nama Lengkap Pengawas <span className="text-[#C46390]">*</span>
                  </label>
                  <input
                    id="collab-name"
                    type="text"
                    value={name}
                    disabled={invite.expired}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Contoh: Dimas Pratama"
                    className="w-full rounded-xl border border-[#CCE5EB] bg-white px-3.5 py-2.5 text-sm text-[#15424E] placeholder:text-[#7FA2AD] focus:border-[#63BAC9] focus:outline-none focus:ring-2 focus:ring-[#63BAC9]/25 disabled:opacity-60 dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#EAF6F8]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="collab-role"
                    className="mb-1.5 block text-xs font-semibold text-[#15424E] dark:text-[#EAF6F8]"
                  >
                    NIM / Peran (Opsional)
                  </label>
                  <input
                    id="collab-role"
                    type="text"
                    value={roleLabel}
                    disabled={invite.expired}
                    onChange={(e) => setRoleLabel(e.target.value)}
                    placeholder="Mis. 2305118"
                    className="w-full rounded-xl border border-[#CCE5EB] bg-white px-3.5 py-2.5 text-sm text-[#15424E] placeholder:text-[#7FA2AD] focus:border-[#63BAC9] focus:outline-none focus:ring-2 focus:ring-[#63BAC9]/25 disabled:opacity-60 dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#EAF6F8]"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* 2. Indicators */}
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-serif-display text-xl font-bold text-[#15424E] dark:text-[#EAF6F8]">
                2. Penilaian Indikator
              </h2>
              <span className="rounded-lg border border-[#CCE5EB] bg-[#EFF9FB] px-2.5 py-1 font-mono text-xs font-semibold text-[#287D8D] tabular-nums dark:border-[#274B58] dark:bg-[#18333D] dark:text-[#7CD0DE]">
                {answeredItems} / {totalItems} terisi
              </span>
            </div>

            {rubric.components.map((comp, cIdx) => {
              const compResult = scoring?.componentResults[cIdx];
              return (
                <div
                  key={comp.id ?? comp.code}
                  className="overflow-hidden rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] dark:border-[#274B58] dark:bg-[#18333D]"
                >
                  <div
                    className={`h-1 w-full ${cIdx % 2 === 1 ? 'bg-[#D87EA7]' : 'bg-[#63BAC9]'}`}
                    aria-hidden="true"
                  />
                  <div className="p-5 sm:p-6">
                    <div className="flex flex-col gap-1 border-b border-[#D9ECF0] pb-3 sm:flex-row sm:items-start sm:justify-between dark:border-[#23434E]">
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
                      {compResult && (
                        <p className="shrink-0 font-mono text-xs font-semibold text-[#287D8D] tabular-nums dark:text-[#7CD0DE]">
                          Skor {formatScore(compResult.rawTotal)}/{formatScore(compResult.maxTotal)} · Nilai{' '}
                          {formatScore(compResult.normalizedScore)}
                        </p>
                      )}
                    </div>

                    <div className="mt-4 space-y-4">
                      {comp.items.map((item, iIdx) => {
                        const key = getItemKey(item);
                        const currentVal = getItemScoreValue(item, scores);
                        const noteVal = itemNotes[key] ?? '';
                        const showNote = Boolean(expandedNotes[key]);
                        const maxInt = item.inputType === 'scale_1_5' ? 5 : 4;
                        const isScale = item.inputType === 'scale_1_4' || item.inputType === 'scale_1_5';

                        return (
                          <div
                            key={key}
                            className="rounded-xl border border-[#CCE5EB] bg-white p-4 dark:border-[#274B58] dark:bg-[#0F2026]"
                          >
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-semibold text-[#15424E] dark:text-[#EAF6F8]">
                                  <span className="mr-1.5 inline-flex h-5 w-5 items-center justify-center rounded-md bg-[#EFF9FB] font-mono text-[11px] font-bold text-[#287D8D] dark:bg-[#18333D] dark:text-[#7CD0DE]">
                                    {iIdx + 1}
                                  </span>
                                  {item.indicator}
                                  {item.isRequired && <span className="ml-0.5 text-[#C46390]">*</span>}
                                </p>
                                {item.guidance && (
                                  <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-[#4C717B] dark:text-[#9FC2CC]">
                                    {item.guidance}
                                  </p>
                                )}
                              </div>

                              <div className="shrink-0">
                                {isScale ? (
                                  <div
                                    role="radiogroup"
                                    aria-label={`Nilai untuk ${item.indicator}`}
                                    className="flex items-center gap-1.5"
                                  >
                                    {Array.from({ length: maxInt }, (_, n) => n + 1).map((val) => {
                                      const active = currentVal === val;
                                      return (
                                        <button
                                          key={val}
                                          type="button"
                                          role="radio"
                                          aria-checked={active}
                                          disabled={invite.expired}
                                          onClick={() => setScoreValue(item, val)}
                                          className={`flex h-10 w-10 items-center justify-center rounded-xl border text-sm font-bold transition-all disabled:opacity-60 ${
                                            active
                                              ? 'border-[#D87EA7] bg-[#D87EA7] text-white shadow-sm'
                                              : 'border-[#CCE5EB] bg-[#EFF9FB] text-[#15424E] hover:border-[#63BAC9] dark:border-[#274B58] dark:bg-[#18333D] dark:text-[#EAF6F8]'
                                          }`}
                                        >
                                          {val}
                                        </button>
                                      );
                                    })}
                                  </div>
                                ) : (
                                  <input
                                    type="number"
                                    min={item.minScore}
                                    max={item.maxScore}
                                    step="any"
                                    disabled={invite.expired}
                                    value={currentVal ?? ''}
                                    onChange={(e) => {
                                      const raw = e.target.value;
                                      setScoreValue(item, raw === '' ? null : Number(raw));
                                    }}
                                    className="w-24 rounded-xl border border-[#CCE5EB] bg-[#EFF9FB] px-3 py-2 text-center font-mono text-sm font-bold text-[#15424E] focus:border-[#63BAC9] focus:outline-none dark:border-[#274B58] dark:bg-[#18333D] dark:text-[#EAF6F8]"
                                  />
                                )}
                              </div>
                            </div>

                            <div className="mt-3">
                              {!showNote ? (
                                <button
                                  type="button"
                                  disabled={invite.expired}
                                  onClick={() =>
                                    setExpandedNotes((prev) => ({ ...prev, [key]: true }))
                                  }
                                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4C717B] hover:text-[#15424E] dark:text-[#9FC2CC] dark:hover:text-white"
                                >
                                  <MessageSquarePlus className="h-3.5 w-3.5" />
                                  Tambah keterangan singkat
                                </button>
                              ) : (
                                <input
                                  type="text"
                                  disabled={invite.expired}
                                  value={noteVal}
                                  onChange={(e) => setNoteValue(item, e.target.value)}
                                  placeholder="Catatan singkat untuk indikator ini (opsional)"
                                  className="w-full rounded-lg border border-[#CCE5EB] bg-[#EFF9FB] px-3 py-2 text-xs text-[#15424E] placeholder:text-[#7FA2AD] focus:border-[#63BAC9] focus:outline-none dark:border-[#274B58] dark:bg-[#18333D] dark:text-[#EAF6F8]"
                                />
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
          </section>

          {/* 3. Signature */}
          <section className="overflow-hidden rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] dark:border-[#274B58] dark:bg-[#18333D]">
            <div className="h-1 w-full bg-[#D87EA7]" aria-hidden="true" />
            <div className="space-y-4 p-5 sm:p-6">
              <div>
                <h2 className="font-serif-display text-xl font-bold text-[#15424E] dark:text-[#EAF6F8]">
                  3. Tanda Tangan Digital Anda <span className="text-[#C46390]">*</span>
                </h2>
                <p className="mt-0.5 text-sm text-[#4C717B] dark:text-[#9FC2CC]">
                  Tanda tangan ini akan otomatis tampil berdampingan dengan pengawas lain pada laporan dan PDF resmi gabungan.
                </p>
              </div>
              <SignaturePad
                value={signatureDataUrl}
                onChange={setSignatureDataUrl}
                emptyHint="Wajib dibubuhkan sebelum mengirim penilaian Anda."
                savedHint={`Tanda tangan ${name.trim() || 'Anda'} siap disertakan pada laporan & PDF gabungan.`}
              />
            </div>
          </section>
        </div>

        {/* Sticky Live Score Card */}
        <aside className="lg:sticky lg:top-6 lg:col-span-4">
          <div className="overflow-hidden rounded-2xl border border-[#CCE5EB] bg-[#EFF9FB] dark:border-[#274B58] dark:bg-[#18333D]">
            <div className="h-1 w-full bg-gradient-to-r from-[#63BAC9] to-[#D87EA7]" aria-hidden="true" />
            <div className="space-y-4 p-5">
              <div>
                <p className="text-xs font-semibold text-[#4C717B] dark:text-[#9FC2CC]">
                  Nilai Penilaian Anda
                </p>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="font-mono text-4xl font-bold text-[#15424E] tabular-nums dark:text-[#EAF6F8]">
                    {scoring ? formatScore(scoring.finalScore) : '0'}
                  </span>
                  <span className="font-mono text-sm text-[#4C717B] dark:text-[#9FC2CC]">
                    / {formatScore(rubric.scaleMax)}
                  </span>
                </div>
                {scoring && (
                  <p className="mt-1 text-sm font-bold text-[#287D8D] dark:text-[#7CD0DE]">
                    Predikat {scoring.gradeLetter} · {scoring.gradeLabel}
                  </p>
                )}
              </div>

              {scoring && (
                <div className="rounded-xl border border-[#CCE5EB] bg-white px-3 py-2 text-xs text-[#4C717B] tabular-nums dark:border-[#274B58] dark:bg-[#0F2026] dark:text-[#9FC2CC]">
                  <p className="font-mono">{scoring.formulaSummary}</p>
                  <p className="mt-1">
                    Kelengkapan: {answeredItems}/{totalItems} indikator
                  </p>
                </div>
              )}

              {submitError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-200">
                  {submitError}
                </div>
              )}

              <button
                type="button"
                disabled={submitting || invite.expired}
                onClick={() => void handleSubmit()}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#D87EA7] px-5 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#C46390] disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Menyimpan...
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    {hydratedSelf ? 'Perbarui Nilai & TTD' : 'Kirim Nilai & TTD Saya'}
                  </>
                )}
              </button>

              {!user && (
                <p className="text-center text-xs text-[#4C717B] dark:text-[#9FC2CC]">
                  Saat mengirim, Anda akan diminta masuk dengan akun Google agar kontribusi Anda tercatat aman.
                </p>
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
