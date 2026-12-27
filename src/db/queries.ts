import { and, asc, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { db } from './index.js';
import {
  rubricComponents,
  rubricItems,
  rubrics,
  submissionAttachments,
  submissions,
  users,
} from './schema.js';
import {
  HMPGSD_GRADE_THRESHOLDS,
  LEGACY_DEMO_RUBRIC_CODES,
  SEED_RUBRICS,
} from './seedData.js';
import {
  buildSubmissionCode,
  calculateEvaluatedPeopleSummary,
  calculateRubricScore,
  calculateSupervisorAverages,
} from '../lib/scoring.js';
import {
  COLLAB_DEFAULT_TTL_MS,
  deriveCollabEntryId,
  ensurePrimaryPerson,
  generateCollabToken,
  hashCollabToken,
  isCollabExpired,
  isValidCollabTokenFormat,
  mergeCollaboratorEntry,
  timingSafeHexEqual,
  type StoredCollabMeta,
} from '../lib/collab.js';
import {
  parseStoredAdminCredential,
  serializeStoredAdminCredential,
  SYSTEM_ADMIN_EMAIL,
  SYSTEM_ADMIN_ENV_UID,
  SYSTEM_ADMIN_UID,
  type StoredAdminCredential,
} from '../lib/adminAuth.js';
import type {
  AuthUserProfile,
  CollabInviteView,
  CollabParticipantSummary,
  CollabStatus,
  EvaluatedPersonInput,
  EvaluatedPersonResult,
  FormulaType,
  GradeThreshold,
  ItemInputType,
  Rubric,
  RubricComponent,
  RubricDraft,
  SubmissionAttachment,
  SubmissionDetail,
  SubmissionSummary,
  SupervisorRecap,
} from '../lib/types.js';

type SnapshotWithPeople = Rubric & {
  _evaluatedPeople?: EvaluatedPersonResult[];
  _collab?: StoredCollabMeta;
};

function stripSnapshotMeta(raw: SnapshotWithPeople): {
  cleanSnapshot: Rubric;
  evaluatedPeople?: EvaluatedPersonResult[];
  collab?: StoredCollabMeta;
} {
  const { _evaluatedPeople, _collab, ...cleanSnapshot } = raw;
  return {
    cleanSnapshot,
    evaluatedPeople: Array.isArray(_evaluatedPeople) ? _evaluatedPeople : undefined,
    collab: _collab && typeof _collab === 'object' ? _collab : undefined,
  };
}

function buildCollabStatus(
  collab: StoredCollabMeta | undefined,
  people: EvaluatedPersonResult[] | undefined,
): CollabStatus | null {
  if (!collab) return null;
  const expired = isCollabExpired(collab.expiresAt);
  const entryCount = Array.isArray(people) && people.length > 0 ? Math.max(0, people.length - 1) : 0;
  return {
    enabled: Boolean(collab.enabled) && !expired,
    createdAt: collab.createdAt,
    expiresAt: collab.expiresAt,
    expired,
    entryCount,
  };
}

function buildCollabInviteView(params: {
  row: typeof submissions.$inferSelect;
  cleanSnapshot: Rubric;
  evaluatedPeople?: EvaluatedPersonResult[];
  collab: StoredCollabMeta;
  viewerUid?: string;
}): CollabInviteView {
  const { row, cleanSnapshot, evaluatedPeople, collab, viewerUid } = params;
  const selfEntryId = viewerUid ? deriveCollabEntryId(viewerUid) : null;
  const owners = collab.entryOwners ?? {};
  const list = ensurePrimaryPerson(evaluatedPeople, {
    assessorName: row.assessorName,
    assessorNim: row.assessorNim,
    scores: row.scores,
    itemNotes: row.itemNotes,
    signatureDataUrl: row.signatureDataUrl,
  });

  const participants: CollabParticipantSummary[] = list.map((p, idx) => {
    const existingRes = evaluatedPeople?.[idx];
    const isPrimary = idx === 0;
    const isSelf =
      !isPrimary &&
      Boolean(viewerUid) &&
      (owners[p.id] === viewerUid || p.id === selfEntryId);
    const computedScore = existingRes
      ? existingRes.finalScore
      : isPrimary
        ? row.finalScore
        : 0;
    const computedLetter = existingRes
      ? existingRes.gradeLetter
      : isPrimary
        ? row.gradeLetter
        : '-';
    return {
      name: p.name,
      roleLabel: p.roleLabel,
      entryMode: p.entryMode === 'direct' ? 'direct' : 'rubric',
      finalScore: computedScore,
      gradeLetter: computedLetter,
      hasSignature: Boolean(p.signatureDataUrl || (isPrimary && row.signatureDataUrl)),
      isPrimary,
      ...(isSelf ? { isSelf: true } : {}),
    };
  });

  let selfEntry: CollabInviteView['selfEntry'] = null;
  if (viewerUid && selfEntryId) {
    const matched = list.find(
      (p, idx) => idx > 0 && (owners[p.id] === viewerUid || p.id === selfEntryId),
    );
    if (matched) {
      selfEntry = {
        name: matched.name,
        roleLabel: matched.roleLabel,
        scores: { ...(matched.scores || {}) },
        itemNotes: { ...(matched.itemNotes || {}) },
        signatureDataUrl: matched.signatureDataUrl || '',
      };
    }
  }

  return {
    submissionCode: row.submissionCode,
    committeeName: row.committeeName,
    assessmentDate: row.assessmentDate,
    primaryAssessorName: row.assessorName,
    rubric: cleanSnapshot,
    participants,
    averageScore: row.finalScore,
    gradeLetter: row.gradeLetter,
    gradeLabel: row.gradeLabel,
    expiresAt: collab.expiresAt,
    expired: isCollabExpired(collab.expiresAt),
    selfEntry,
  };
}

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName: string,
): Promise<AuthUserProfile> {
  try {
    const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (existing.length > 0) {
      const row = existing[0];
      if ((displayName && displayName !== row.displayName) || (email && email !== row.email)) {
        const updated = await db
          .update(users)
          .set({
            email: email || row.email,
            displayName: displayName || row.displayName,
            // Google Sign-In users are strictly pengawas; admin access requires username/password login
            role: 'pengawas',
          })
          .where(eq(users.id, row.id))
          .returning();
        const u = updated[0];
        return {
          id: u.id,
          uid: u.uid,
          email: u.email,
          displayName: u.displayName,
          role: 'pengawas',
        };
      }
      return {
        id: row.id,
        uid: row.uid,
        email: row.email,
        displayName: row.displayName,
        role: 'pengawas',
      };
    }

    const inserted = await db
      .insert(users)
      .values({
        uid,
        email: email || '',
        displayName: displayName || email.split('@')[0] || 'Pengawas',
        role: 'pengawas',
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: email || '',
          displayName: displayName || email.split('@')[0] || 'Pengawas',
          role: 'pengawas',
        },
      })
      .returning();

    const u = inserted[0];
    return {
      id: u.id,
      uid: u.uid,
      email: u.email,
      displayName: u.displayName,
      role: 'pengawas',
    };
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Gagal memverifikasi profil pengguna. Silakan coba lagi.', { cause: error });
  }
}

export async function getStoredAdminCredential(): Promise<StoredAdminCredential | null> {
  try {
    const rows = await db
      .select()
      .from(users)
      .where(eq(users.uid, SYSTEM_ADMIN_UID))
      .limit(1);
    if (rows.length === 0) return null;
    return parseStoredAdminCredential(rows[0].displayName);
  } catch (error) {
    console.error('Database getStoredAdminCredential failed:', error);
    throw new Error('Gagal memeriksa konfigurasi akun admin.', { cause: error });
  }
}

export async function claimFirstRunAdminCredential(
  username: string,
  salt: string,
  hash: string,
): Promise<AuthUserProfile> {
  const serialized = serializeStoredAdminCredential(username, salt, hash);
  try {
    return await db.transaction(async (tx) => {
      const existing = await tx
        .select()
        .from(users)
        .where(eq(users.uid, SYSTEM_ADMIN_UID))
        .for('update')
        .limit(1);

      if (existing.length > 0 && parseStoredAdminCredential(existing[0].displayName)) {
        throw new Error('ALREADY_CONFIGURED');
      }

      const [saved] = await tx
        .insert(users)
        .values({
          uid: SYSTEM_ADMIN_UID,
          email: SYSTEM_ADMIN_EMAIL,
          displayName: serialized,
          role: 'admin',
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: {
            email: SYSTEM_ADMIN_EMAIL,
            displayName: serialized,
            role: 'admin',
          },
        })
        .returning();

      return {
        id: saved.id,
        uid: saved.uid,
        email: saved.email,
        displayName: username.trim(),
        role: 'admin',
      };
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'ALREADY_CONFIGURED') {
      throw error;
    }
    console.error('Database claimFirstRunAdminCredential failed:', error);
    throw new Error('Gagal menyimpan kredensial admin pertama.', { cause: error });
  }
}

export async function getOrCreateSystemAdminUser(
  username: string,
  source: 'env' | 'db',
): Promise<AuthUserProfile> {
  const targetUid = source === 'db' ? SYSTEM_ADMIN_UID : SYSTEM_ADMIN_ENV_UID;
  try {
    const existing = await db
      .select()
      .from(users)
      .where(eq(users.uid, targetUid))
      .limit(1);
    if (existing.length > 0) {
      return {
        id: existing[0].id,
        uid: existing[0].uid,
        email: existing[0].email,
        displayName: username.trim() || 'Admin',
        role: 'admin',
      };
    }

    const [inserted] = await db
      .insert(users)
      .values({
        uid: targetUid,
        email: SYSTEM_ADMIN_EMAIL,
        displayName: source === 'env' ? `Admin (${username.trim()})` : username.trim(),
        role: 'admin',
      })
      .onConflictDoNothing({ target: users.uid })
      .returning();

    if (inserted) {
      return {
        id: inserted.id,
        uid: inserted.uid,
        email: inserted.email,
        displayName: username.trim() || 'Admin',
        role: 'admin',
      };
    }

    const fallback = await db
      .select()
      .from(users)
      .where(eq(users.uid, targetUid))
      .limit(1);
    if (fallback.length === 0) {
      throw new Error('Akun sistem admin tidak ditemukan.');
    }
    return {
      id: fallback[0].id,
      uid: fallback[0].uid,
      email: fallback[0].email,
      displayName: username.trim() || 'Admin',
      role: 'admin',
    };
  } catch (error) {
    console.error('Database getOrCreateSystemAdminUser failed:', error);
    throw new Error('Gagal menyiapkan sesi admin.', { cause: error });
  }
}

export async function listRubrics(includeInactive = true): Promise<Rubric[]> {
  try {
    const rubricRows = includeInactive
      ? await db.select().from(rubrics).orderBy(asc(rubrics.code), asc(rubrics.id))
      : await db
          .select()
          .from(rubrics)
          .where(eq(rubrics.isActive, true))
          .orderBy(asc(rubrics.code), asc(rubrics.id));

    if (rubricRows.length === 0) return [];

    const compRows = await db
      .select()
      .from(rubricComponents)
      .orderBy(asc(rubricComponents.sortOrder), asc(rubricComponents.id));
    const itemRows = await db
      .select()
      .from(rubricItems)
      .orderBy(asc(rubricItems.sortOrder), asc(rubricItems.id));

    const itemsByComp = new Map<number, RubricComponent['items']>();
    for (const item of itemRows) {
      const list = itemsByComp.get(item.componentId) ?? [];
      list.push({
        id: item.id,
        code: item.code,
        indicator: item.indicator,
        guidance: item.guidance,
        inputType: item.inputType as ItemInputType,
        minScore: item.minScore,
        maxScore: item.maxScore,
        weight: item.weight,
        isRequired: item.isRequired,
        sortOrder: item.sortOrder,
      });
      itemsByComp.set(item.componentId, list);
    }

    const compsByRubric = new Map<number, RubricComponent[]>();
    for (const comp of compRows) {
      const list = compsByRubric.get(comp.rubricId) ?? [];
      list.push({
        id: comp.id,
        code: comp.code,
        title: comp.title,
        description: comp.description,
        weight: comp.weight,
        sortOrder: comp.sortOrder,
        items: itemsByComp.get(comp.id) ?? [],
      });
      compsByRubric.set(comp.rubricId, list);
    }

    return rubricRows.map((r) => ({
      id: r.id,
      code: r.code,
      title: r.title,
      description: r.description,
      category: r.category,
      formulaType: r.formulaType as FormulaType,
      customFormula: r.customFormula,
      scaleMax: r.scaleMax,
      passingScore: r.passingScore,
      gradeThresholds: r.gradeThresholds,
      isActive: r.isActive,
      components: compsByRubric.get(r.id) ?? [],
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));
  } catch (error) {
    console.error('Database listRubrics failed:', error);
    throw new Error('Gagal memuat daftar rubrik. Silakan coba lagi.', { cause: error });
  }
}

export async function getRubricById(id: number): Promise<Rubric | null> {
  try {
    const rubricRows = await db.select().from(rubrics).where(eq(rubrics.id, id)).limit(1);
    if (rubricRows.length === 0) return null;
    const r = rubricRows[0];

    const compRows = await db
      .select()
      .from(rubricComponents)
      .where(eq(rubricComponents.rubricId, r.id))
      .orderBy(asc(rubricComponents.sortOrder), asc(rubricComponents.id));
    const itemRows = await db
      .select()
      .from(rubricItems)
      .where(eq(rubricItems.rubricId, r.id))
      .orderBy(asc(rubricItems.sortOrder), asc(rubricItems.id));

    const itemsByComp = new Map<number, RubricComponent['items']>();
    for (const item of itemRows) {
      const list = itemsByComp.get(item.componentId) ?? [];
      list.push({
        id: item.id,
        code: item.code,
        indicator: item.indicator,
        guidance: item.guidance,
        inputType: item.inputType as ItemInputType,
        minScore: item.minScore,
        maxScore: item.maxScore,
        weight: item.weight,
        isRequired: item.isRequired,
        sortOrder: item.sortOrder,
      });
      itemsByComp.set(item.componentId, list);
    }

    return {
      id: r.id,
      code: r.code,
      title: r.title,
      description: r.description,
      category: r.category,
      formulaType: r.formulaType as FormulaType,
      customFormula: r.customFormula,
      scaleMax: r.scaleMax,
      passingScore: r.passingScore,
      gradeThresholds: r.gradeThresholds,
      isActive: r.isActive,
      components: compRows.map((comp) => ({
        id: comp.id,
        code: comp.code,
        title: comp.title,
        description: comp.description,
        weight: comp.weight,
        sortOrder: comp.sortOrder,
        items: itemsByComp.get(comp.id) ?? [],
      })),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  } catch (error) {
    console.error('Database getRubricById failed:', error);
    throw new Error('Gagal memuat detail rubrik.', { cause: error });
  }
}

export async function createRubric(draft: RubricDraft, userId: number | null): Promise<Rubric> {
  try {
    const newId = await db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(rubrics)
        .values({
          code: draft.code.trim().toUpperCase(),
          title: draft.title.trim(),
          description: draft.description.trim(),
          category: draft.category.trim() || 'Umum',
          formulaType: draft.formulaType,
          customFormula:
            draft.formulaType === 'custom_expression' ? draft.customFormula.trim() : null,
          scaleMax: draft.scaleMax > 0 ? draft.scaleMax : 100,
          passingScore: draft.passingScore,
          gradeThresholds: draft.gradeThresholds,
          isActive: draft.isActive,
          createdByUserId: userId,
        })
        .returning({ id: rubrics.id });

      for (let cIdx = 0; cIdx < draft.components.length; cIdx++) {
        const comp = draft.components[cIdx];
        const [insertedComp] = await tx
          .insert(rubricComponents)
          .values({
            rubricId: inserted.id,
            code: comp.code.trim() || `K${cIdx + 1}`,
            title: comp.title.trim(),
            description: (comp.description || '').trim(),
            weight: Number(comp.weight) || 0,
            sortOrder: cIdx,
          })
          .returning({ id: rubricComponents.id });

        if (comp.items.length > 0) {
          await tx.insert(rubricItems).values(
            comp.items.map((item, iIdx) => ({
              componentId: insertedComp.id,
              rubricId: inserted.id,
              code: item.code.trim() || `${cIdx + 1}.${iIdx + 1}`,
              indicator: item.indicator.trim(),
              guidance: (item.guidance || '').trim(),
              inputType: item.inputType,
              minScore: Number(item.minScore) || 0,
              maxScore: Number(item.maxScore) || 4,
              weight: Number(item.weight) || 1,
              isRequired: item.isRequired !== false,
              sortOrder: iIdx,
            })),
          );
        }
      }
      return inserted.id;
    });

    const created = await getRubricById(newId);
    if (!created) {
      throw new Error('Rubrik tidak ditemukan setelah disimpan.');
    }
    return created;
  } catch (error) {
    const pgCode =
      (error as { code?: string; cause?: { code?: string } })?.code ||
      (error as { cause?: { code?: string } })?.cause?.code;
    if (pgCode === '23505') {
      throw new Error(`Kode rubrik "${draft.code.trim().toUpperCase()}" sudah digunakan.`, {
        cause: error,
      });
    }
    console.error('Database createRubric failed:', error);
    throw new Error('Gagal menyimpan rubrik baru.', { cause: error });
  }
}

export async function updateRubric(id: number, draft: RubricDraft): Promise<Rubric> {
  try {
    await db.transaction(async (tx) => {
      const updated = await tx
        .update(rubrics)
        .set({
          code: draft.code.trim().toUpperCase(),
          title: draft.title.trim(),
          description: draft.description.trim(),
          category: draft.category.trim() || 'Umum',
          formulaType: draft.formulaType,
          customFormula:
            draft.formulaType === 'custom_expression' ? draft.customFormula.trim() : null,
          scaleMax: draft.scaleMax > 0 ? draft.scaleMax : 100,
          passingScore: draft.passingScore,
          gradeThresholds: draft.gradeThresholds,
          isActive: draft.isActive,
          updatedAt: new Date(),
        })
        .where(eq(rubrics.id, id))
        .returning({ id: rubrics.id });

      if (updated.length === 0) {
        throw new Error('NOT_FOUND');
      }

      // Replace child components & items cleanly. Existing submissions stay intact
      // because they store a full frozen rubricSnapshot JSON.
      await tx.delete(rubricComponents).where(eq(rubricComponents.rubricId, id));

      for (let cIdx = 0; cIdx < draft.components.length; cIdx++) {
        const comp = draft.components[cIdx];
        const [insertedComp] = await tx
          .insert(rubricComponents)
          .values({
            rubricId: id,
            code: comp.code.trim() || `K${cIdx + 1}`,
            title: comp.title.trim(),
            description: (comp.description || '').trim(),
            weight: Number(comp.weight) || 0,
            sortOrder: cIdx,
          })
          .returning({ id: rubricComponents.id });

        if (comp.items.length > 0) {
          await tx.insert(rubricItems).values(
            comp.items.map((item, iIdx) => ({
              componentId: insertedComp.id,
              rubricId: id,
              code: item.code.trim() || `${cIdx + 1}.${iIdx + 1}`,
              indicator: item.indicator.trim(),
              guidance: (item.guidance || '').trim(),
              inputType: item.inputType,
              minScore: Number(item.minScore) || 0,
              maxScore: Number(item.maxScore) || 4,
              weight: Number(item.weight) || 1,
              isRequired: item.isRequired !== false,
              sortOrder: iIdx,
            })),
          );
        }
      }
    });

    const refreshed = await getRubricById(id);
    if (!refreshed) throw new Error('NOT_FOUND');
    return refreshed;
  } catch (error) {
    if (error instanceof Error && error.message === 'NOT_FOUND') {
      throw new Error('Rubrik tidak ditemukan.');
    }
    const pgCode =
      (error as { code?: string; cause?: { code?: string } })?.code ||
      (error as { cause?: { code?: string } })?.cause?.code;
    if (pgCode === '23505') {
      throw new Error(`Kode rubrik "${draft.code.trim().toUpperCase()}" sudah digunakan.`, {
        cause: error,
      });
    }
    console.error('Database updateRubric failed:', error);
    throw new Error('Gagal memperbarui rubrik.', { cause: error });
  }
}

export async function deleteRubric(id: number): Promise<void> {
  try {
    const deleted = await db.delete(rubrics).where(eq(rubrics.id, id)).returning({ id: rubrics.id });
    if (deleted.length === 0) {
      throw new Error('Rubrik tidak ditemukan.');
    }
  } catch (error) {
    const pgCode =
      (error as { code?: string; cause?: { code?: string } })?.code ||
      (error as { cause?: { code?: string } })?.cause?.code;
    if (pgCode === '23503') {
      throw new Error(
        'Rubrik ini sudah memiliki arsip hasil pengawasan dan tidak dapat dihapus agar riwayat tetap aman. Nonaktifkan rubrik jika tidak lagi digunakan.',
        { cause: error },
      );
    }
    if (error instanceof Error && error.message === 'Rubrik tidak ditemukan.') {
      throw error;
    }
    console.error('Database deleteRubric failed:', error);
    throw new Error('Gagal menghapus rubrik.', { cause: error });
  }
}

let hmpgsdSeedChecked = false;

export async function ensureSeedRubrics(): Promise<number> {
  if (hmpgsdSeedChecked) return 0;
  try {
    const existingRows = await db
      .select({
        id: rubrics.id,
        code: rubrics.code,
        isActive: rubrics.isActive,
        gradeThresholds: rubrics.gradeThresholds,
      })
      .from(rubrics);

    const existingByCode = new Map<
      string,
      { id: number; code: string; isActive: boolean; gradeThresholds: GradeThreshold[] }
    >();
    for (const row of existingRows) {
      existingByCode.set(row.code.trim().toUpperCase(), row);
    }

    const legacySet = new Set(LEGACY_DEMO_RUBRIC_CODES.map((c) => c.trim().toUpperCase()));
    const hasLegacyRows = existingRows.some((r) => legacySet.has(r.code.trim().toUpperCase()));

    let changed = 0;

    // 1. Insert missing official PDF rubrics; when transitioning from legacy demos,
    //    also refresh overlapping OPREC-* rubrics in-place with exact PDF indicators.
    //    For already-migrated OPREC-* rubrics, upgrade gradeThresholds to strict PDF rules (>)
    //    without touching any admin edits to indicators.
    for (const draft of SEED_RUBRICS) {
      const normalizedCode = draft.code.trim().toUpperCase();
      const existing = existingByCode.get(normalizedCode);
      if (!existing) {
        try {
          const created = await createRubric(draft, null);
          existingByCode.set(normalizedCode, {
            id: created.id,
            code: created.code,
            isActive: created.isActive,
            gradeThresholds: created.gradeThresholds,
          });
          changed++;
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          if (!msg.includes('sudah digunakan')) {
            throw err;
          }
        }
      } else if (hasLegacyRows) {
        await updateRubric(existing.id, draft);
        changed++;
      } else {
        const needsStrictUpgrade =
          Array.isArray(existing.gradeThresholds) &&
          existing.gradeThresholds.some((t) => t.minScore > 0 && t.exclusiveMin !== true) &&
          existing.gradeThresholds.length === HMPGSD_GRADE_THRESHOLDS.length;
        if (needsStrictUpgrade) {
          await db
            .update(rubrics)
            .set({
              gradeThresholds: HMPGSD_GRADE_THRESHOLDS.map((t) => ({ ...t })),
              updatedAt: new Date(),
            })
            .where(eq(rubrics.id, existing.id));
          changed++;
        }
      }
    }

    // 2. Remove legacy demo rubrics if unused; if referenced by existing submissions,
    //    safely deactivate them so database history and FK integrity remain intact.
    if (hasLegacyRows) {
      for (const row of existingRows) {
        if (!legacySet.has(row.code.trim().toUpperCase())) continue;
        const [refCountRow] = await db
          .select({ count: sql<number>`count(*)::int` })
          .from(submissions)
          .where(eq(submissions.rubricId, row.id));
        const refCount = refCountRow?.count ?? 0;
        if (refCount === 0) {
          await db.delete(rubrics).where(eq(rubrics.id, row.id));
          changed++;
        } else if (row.isActive) {
          await db
            .update(rubrics)
            .set({ isActive: false, updatedAt: new Date() })
            .where(eq(rubrics.id, row.id));
          changed++;
        }
      }
    }

    hmpgsdSeedChecked = true;
    return changed;
  } catch (error) {
    console.error('Seed rubrics failed:', error);
    return 0;
  }
}

export interface CreateSubmissionInput {
  rubricId: number;
  assessorName: string;
  assessorNim: string;
  assessmentDate: string;
  committeeName: string;
  scores: Record<string, number>;
  itemNotes: Record<string, string>;
  evaluatedPeople?: EvaluatedPersonInput[];
  generalNotes: string;
  findings: string;
  recommendations: string;
  signatureDataUrl: string;
  attachments: SubmissionAttachment[];
}

export async function createSubmissionRecord(
  input: CreateSubmissionInput,
  userId: number,
  isAdmin = false,
): Promise<SubmissionDetail> {
  const rubric = await getRubricById(input.rubricId);
  if (!rubric) {
    throw new Error('Rubrik yang dipilih tidak ditemukan.');
  }

  const hasPeople = Array.isArray(input.evaluatedPeople) && input.evaluatedPeople.length > 0;
  let storedScores = input.scores;
  let storedNotes = input.itemNotes;
  let storedComponentResults;
  let storedRawScore: number;
  let storedFinalScore: number;
  let storedGradeLabel: string;
  let storedGradeLetter: string;
  let storedPassed: boolean;
  let snapshotToStore: SnapshotWithPeople = rubric;

  if (hasPeople) {
    const peopleSummary = calculateEvaluatedPeopleSummary(rubric, input.evaluatedPeople!);
    if (peopleSummary.formulaError) {
      throw new Error(`Rumus rubrik bermasalah: ${peopleSummary.formulaError}`);
    }
    if (peopleSummary.incompletePeople.length > 0) {
      const first = peopleSummary.incompletePeople[0];
      const firstResult = peopleSummary.peopleResults.find((p) => p.id === first.id);
      if (firstResult?.entryMode === 'direct') {
        throw new Error(
          `Nilai akhir untuk pengawas "${first.name}" belum diisi dengan benar (0–${rubric.scaleMax}).`,
        );
      }
      throw new Error(
        `Penilaian indikator untuk pengawas "${first.name}" belum lengkap (${first.missingCount} belum diisi).`,
      );
    }
    const primary =
      peopleSummary.peopleResults.find((p) => p.entryMode !== 'direct') ??
      peopleSummary.peopleResults[0];
    storedScores = primary.scores;
    storedNotes = primary.itemNotes;
    storedComponentResults = primary.componentResults;
    storedRawScore = peopleSummary.averageRawScore;
    storedFinalScore = peopleSummary.averageScore;
    storedGradeLabel = peopleSummary.gradeLabel;
    storedGradeLetter = peopleSummary.gradeLetter;
    storedPassed = peopleSummary.passed;
    snapshotToStore = { ...rubric, _evaluatedPeople: peopleSummary.peopleResults };
  } else {
    // Recompute scoring authoritatively on the server
    const scoring = calculateRubricScore(rubric, input.scores);
    if (scoring.formulaError) {
      throw new Error(`Rumus rubrik bermasalah: ${scoring.formulaError}`);
    }
    if (scoring.requiredMissing.length > 0) {
      throw new Error(
        `Masih ada ${scoring.requiredMissing.length} indikator wajib yang belum diisi (${scoring.requiredMissing.slice(0, 4).join(', ')}).`,
      );
    }
    storedComponentResults = scoring.componentResults;
    storedRawScore = scoring.rawScore;
    storedFinalScore = scoring.finalScore;
    storedGradeLabel = scoring.gradeLabel;
    storedGradeLetter = scoring.gradeLetter;
    storedPassed = scoring.passed;
  }

  try {
    const submissionId = await db.transaction(async (tx) => {
      const countRes = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(submissions);
      const nextSeq = (countRes[0]?.count ?? 0) + 1;
      let submissionCode = buildSubmissionCode(input.assessmentDate, nextSeq);

      // Avoid rare collision if submissions were deleted
      const existingCode = await tx
        .select({ id: submissions.id })
        .from(submissions)
        .where(eq(submissions.submissionCode, submissionCode))
        .limit(1);
      if (existingCode.length > 0) {
        submissionCode = `${submissionCode}-${Date.now().toString().slice(-4)}`;
      }

      const [inserted] = await tx
        .insert(submissions)
        .values({
          submissionCode,
          rubricId: rubric.id,
          rubricSnapshot: snapshotToStore,
          submittedByUserId: userId,
          assessorName: input.assessorName.trim(),
          assessorNim: input.assessorNim.trim(),
          assessmentDate: input.assessmentDate.trim(),
          committeeName: input.committeeName.trim(),
          scores: storedScores,
          itemNotes: storedNotes,
          componentResults: storedComponentResults,
          rawScore: storedRawScore,
          finalScore: storedFinalScore,
          gradeLabel: storedGradeLabel,
          gradeLetter: storedGradeLetter,
          passed: storedPassed,
          generalNotes: input.generalNotes.trim(),
          findings: input.findings.trim(),
          recommendations: input.recommendations.trim(),
          signatureDataUrl: input.signatureDataUrl,
        })
        .returning({ id: submissions.id });

      if (input.attachments.length > 0) {
        await tx.insert(submissionAttachments).values(
          input.attachments.map((att) => ({
            submissionId: inserted.id,
            fileName: att.fileName.slice(0, 180),
            mimeType: att.mimeType,
            fileSize: att.fileSize,
            dataBase64: att.dataBase64,
            caption: (att.caption || '').trim().slice(0, 240),
          })),
        );
      }

      return inserted.id;
    });

    const detail = await getSubmissionById(submissionId, userId, isAdmin);
    if (!detail) {
      throw new Error('Hasil pengawasan gagal dimuat setelah disimpan.');
    }
    return detail;
  } catch (error) {
    console.error('Database createSubmissionRecord failed:', error);
    throw new Error('Gagal menyimpan hasil pengawasan ke database.', { cause: error });
  }
}

export async function listSubmissions(params: {
  userId: number;
  isAdmin: boolean;
  search?: string;
  rubricId?: number;
}): Promise<SubmissionSummary[]> {
  try {
    const conditions = [];
    if (!params.isAdmin) {
      conditions.push(eq(submissions.submittedByUserId, params.userId));
    }
    if (params.rubricId && Number.isFinite(params.rubricId)) {
      conditions.push(eq(submissions.rubricId, params.rubricId));
    }
    if (params.search && params.search.trim()) {
      const pattern = `%${params.search.trim()}%`;
      conditions.push(
        or(
          ilike(submissions.assessorName, pattern),
          ilike(submissions.assessorNim, pattern),
          ilike(submissions.committeeName, pattern),
          ilike(submissions.submissionCode, pattern),
        ),
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const rows = await db
      .select({
        id: submissions.id,
        submissionCode: submissions.submissionCode,
        rubricId: submissions.rubricId,
        rubricSnapshot: submissions.rubricSnapshot,
        assessorName: submissions.assessorName,
        assessorNim: submissions.assessorNim,
        assessmentDate: submissions.assessmentDate,
        committeeName: submissions.committeeName,
        finalScore: submissions.finalScore,
        gradeLabel: submissions.gradeLabel,
        gradeLetter: submissions.gradeLetter,
        passed: submissions.passed,
        createdAt: submissions.createdAt,
        attachmentCount: sql<number>`(SELECT count(*)::int FROM submission_attachments WHERE submission_attachments.submission_id = ${submissions.id})`,
      })
      .from(submissions)
      .where(whereClause)
      .orderBy(desc(submissions.createdAt), desc(submissions.id));

    return rows.map((row) => {
      const meta = stripSnapshotMeta(row.rubricSnapshot as SnapshotWithPeople);
      const supervisorCount =
        meta.evaluatedPeople && meta.evaluatedPeople.length > 0
          ? meta.evaluatedPeople.length
          : 1;
      return {
        id: row.id,
        submissionCode: row.submissionCode,
        rubricId: row.rubricId,
        rubricCode: row.rubricSnapshot?.code || '-',
        rubricTitle: row.rubricSnapshot?.title || 'Rubrik',
        assessorName: row.assessorName,
        assessorNim: row.assessorNim,
        assessmentDate: row.assessmentDate,
        committeeName: row.committeeName,
        finalScore: row.finalScore,
        scaleMax: row.rubricSnapshot?.scaleMax || 100,
        gradeLabel: row.gradeLabel,
        gradeLetter: row.gradeLetter,
        passed: row.passed,
        attachmentCount: Number(row.attachmentCount) || 0,
        supervisorCount,
        createdAt: row.createdAt.toISOString(),
      };
    });
  } catch (error) {
    console.error('Database listSubmissions failed:', error);
    throw new Error('Gagal memuat arsip hasil pengawasan.', { cause: error });
  }
}

export async function getSubmissionById(
  id: number,
  userId: number,
  isAdmin: boolean,
): Promise<SubmissionDetail | null> {
  try {
    const rows = await db.select().from(submissions).where(eq(submissions.id, id)).limit(1);
    if (rows.length === 0) return null;
    const row = rows[0];
    if (!isAdmin && row.submittedByUserId !== userId) {
      throw new Error('FORBIDDEN');
    }

    const attachments = await db
      .select()
      .from(submissionAttachments)
      .where(eq(submissionAttachments.submissionId, row.id))
      .orderBy(asc(submissionAttachments.id));

    // Only admin sessions receive cross-supervisor recaps, collab status, or management rights
    const supervisorRecap = isAdmin
      ? (
          await listSupervisorRecaps({
            userId,
            isAdmin: true,
            rubricId: row.rubricId,
            committeeName: row.committeeName,
          })
        )[0] ?? null
      : null;

    const { cleanSnapshot, evaluatedPeople, collab } = stripSnapshotMeta(
      row.rubricSnapshot as SnapshotWithPeople,
    );
    const canManage = isAdmin;

    return {
      id: row.id,
      submissionCode: row.submissionCode,
      rubricId: row.rubricId,
      rubricSnapshot: cleanSnapshot,
      assessorName: row.assessorName,
      assessorNim: row.assessorNim,
      assessmentDate: row.assessmentDate,
      committeeName: row.committeeName,
      scores: row.scores,
      itemNotes: row.itemNotes,
      componentResults: row.componentResults,
      rawScore: row.rawScore,
      finalScore: row.finalScore,
      gradeLabel: row.gradeLabel,
      gradeLetter: row.gradeLetter,
      passed: row.passed,
      generalNotes: row.generalNotes,
      findings: row.findings,
      recommendations: row.recommendations,
      signatureDataUrl: row.signatureDataUrl,
      attachments: attachments.map((a) => ({
        id: a.id,
        fileName: a.fileName,
        mimeType: a.mimeType,
        fileSize: a.fileSize,
        dataBase64: a.dataBase64,
        caption: a.caption,
        createdAt: a.createdAt.toISOString(),
      })),
      evaluatedPeople,
      supervisorRecap,
      collabStatus: canManage ? buildCollabStatus(collab, evaluatedPeople) : null,
      canManage,
      createdAt: row.createdAt.toISOString(),
    };
  } catch (error) {
    if (error instanceof Error && error.message === 'FORBIDDEN') {
      throw error;
    }
    console.error('Database getSubmissionById failed:', error);
    throw new Error('Gagal memuat detail hasil pengawasan.', { cause: error });
  }
}

export async function deleteSubmissionById(
  id: number,
  userId: number,
  isAdmin: boolean,
): Promise<void> {
  try {
    const rows = await db
      .select({ id: submissions.id, ownerId: submissions.submittedByUserId })
      .from(submissions)
      .where(eq(submissions.id, id))
      .limit(1);
    if (rows.length === 0) {
      throw new Error('NOT_FOUND');
    }
    if (!isAdmin) {
      throw new Error('FORBIDDEN');
    }
    await db.delete(submissions).where(eq(submissions.id, id));
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === 'NOT_FOUND' || error.message === 'FORBIDDEN')
    ) {
      throw error;
    }
    console.error('Database deleteSubmissionById failed:', error);
    throw new Error('Gagal menghapus laporan pengawasan.', { cause: error });
  }
}

export async function getPublicStats(): Promise<{
  totalRubrics: number;
  totalSubmissions: number;
  totalIndicators: number;
}> {
  try {
    const [rCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(rubrics)
      .where(eq(rubrics.isActive, true));
    const [sCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(submissions);
    const [iCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(rubricItems);
    return {
      totalRubrics: rCount?.count ?? 0,
      totalSubmissions: sCount?.count ?? 0,
      totalIndicators: iCount?.count ?? 0,
    };
  } catch (error) {
    console.error('Database getPublicStats failed:', error);
    return { totalRubrics: 0, totalSubmissions: 0, totalIndicators: 0 };
  }
}

export async function listSupervisorRecaps(options: {
  userId: number;
  isAdmin: boolean;
  rubricId?: number;
  committeeName?: string;
}): Promise<SupervisorRecap[]> {
  try {
    const conditions = [];
    if (options.rubricId && Number.isInteger(options.rubricId)) {
      conditions.push(eq(submissions.rubricId, options.rubricId));
    }

    const query = db
      .select({
        id: submissions.id,
        submissionCode: submissions.submissionCode,
        rubricId: submissions.rubricId,
        rubricSnapshot: submissions.rubricSnapshot,
        submittedByUserId: submissions.submittedByUserId,
        assessorName: submissions.assessorName,
        assessmentDate: submissions.assessmentDate,
        committeeName: submissions.committeeName,
        finalScore: submissions.finalScore,
        gradeLetter: submissions.gradeLetter,
        gradeLabel: submissions.gradeLabel,
      })
      .from(submissions);

    const rawRows =
      conditions.length > 0
        ? await query.where(and(...conditions)).orderBy(asc(submissions.createdAt))
        : await query.orderBy(asc(submissions.createdAt));

    const targetCommittee = options.committeeName?.trim().toLowerCase();
    const filtered = targetCommittee
      ? rawRows.filter((r) => (r.committeeName.trim() || 'umum').toLowerCase() === targetCommittee)
      : rawRows;

    return calculateSupervisorAverages(
      filtered.map((row) => ({
        id: row.id,
        submissionCode: row.submissionCode,
        rubricId: row.rubricId,
        rubricCode: row.rubricSnapshot?.code || '-',
        rubricTitle: row.rubricSnapshot?.title || 'Rubrik',
        committeeName: row.committeeName || 'Umum',
        assessorName: row.assessorName,
        assessmentDate: row.assessmentDate,
        finalScore: row.finalScore,
        scaleMax: row.rubricSnapshot?.scaleMax ?? 100,
        passingScore: row.rubricSnapshot?.passingScore ?? 70,
        gradeThresholds: row.rubricSnapshot?.gradeThresholds ?? HMPGSD_GRADE_THRESHOLDS,
        gradeLetter: row.gradeLetter,
        gradeLabel: row.gradeLabel,
        canOpen: options.isAdmin || row.submittedByUserId === options.userId,
      })),
    );
  } catch (error) {
    console.error('Database listSupervisorRecaps failed:', error);
    throw new Error('Gagal memuat rekap rata-rata Nilai Akhir pengawas.', { cause: error });
  }
}

export async function manageSubmissionCollab(
  submissionId: number,
  userId: number,
  isAdmin: boolean,
  action: 'create' | 'disable',
): Promise<{ token?: string; status: CollabStatus }> {
  try {
    return await db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(submissions)
        .where(eq(submissions.id, submissionId))
        .for('update')
        .limit(1);
      if (rows.length === 0) {
        throw new Error('NOT_FOUND');
      }
      const row = rows[0];
      if (!isAdmin) {
        throw new Error('FORBIDDEN');
      }

      const { cleanSnapshot, evaluatedPeople, collab } = stripSnapshotMeta(
        row.rubricSnapshot as SnapshotWithPeople,
      );
      const nowIso = new Date().toISOString();
      let nextCollab: StoredCollabMeta;
      let rawToken: string | undefined;

      if (action === 'create') {
        rawToken = generateCollabToken();
        nextCollab = {
          enabled: true,
          tokenHash: hashCollabToken(rawToken),
          createdAt: nowIso,
          expiresAt: new Date(Date.now() + COLLAB_DEFAULT_TTL_MS).toISOString(),
          entryOwners: { ...(collab?.entryOwners ?? {}) },
        };
      } else {
        nextCollab = {
          enabled: false,
          tokenHash: '',
          createdAt: collab?.createdAt ?? nowIso,
          expiresAt: nowIso,
          entryOwners: { ...(collab?.entryOwners ?? {}) },
        };
      }

      const nextSnapshot: SnapshotWithPeople = {
        ...cleanSnapshot,
        ...(evaluatedPeople ? { _evaluatedPeople: evaluatedPeople } : {}),
        _collab: nextCollab,
      };

      await tx
        .update(submissions)
        .set({ rubricSnapshot: nextSnapshot })
        .where(eq(submissions.id, submissionId));

      return {
        ...(rawToken ? { token: rawToken } : {}),
        status: buildCollabStatus(nextCollab, evaluatedPeople)!,
      };
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === 'NOT_FOUND' || error.message === 'FORBIDDEN')
    ) {
      throw error;
    }
    console.error('Database manageSubmissionCollab failed:', error);
    throw new Error('Gagal memperbarui pengaturan link kolaborasi.', { cause: error });
  }
}

export async function getCollabInviteByToken(
  token: string,
  viewerUid?: string,
): Promise<CollabInviteView | null> {
  if (!isValidCollabTokenFormat(token)) {
    return null;
  }
  const tokenHash = hashCollabToken(token);
  try {
    const rows = await db
      .select()
      .from(submissions)
      .where(sql`${submissions.rubricSnapshot}->'_collab'->>'tokenHash' = ${tokenHash}`)
      .limit(1);
    if (rows.length === 0) return null;
    const row = rows[0];
    const { cleanSnapshot, evaluatedPeople, collab } = stripSnapshotMeta(
      row.rubricSnapshot as SnapshotWithPeople,
    );
    if (!collab || !collab.enabled || !timingSafeHexEqual(collab.tokenHash, tokenHash)) {
      return null;
    }
    return buildCollabInviteView({
      row,
      cleanSnapshot,
      evaluatedPeople,
      collab,
      viewerUid,
    });
  } catch (error) {
    console.error('Database getCollabInviteByToken failed:', error);
    throw new Error('Gagal memuat tautan kolaborasi.', { cause: error });
  }
}

export interface UpsertCollabEntryInput {
  name: string;
  roleLabel?: string;
  scores: Record<string, number>;
  itemNotes: Record<string, string>;
  signatureDataUrl: string;
}

export async function upsertCollabEntry(
  token: string,
  viewerUid: string,
  input: UpsertCollabEntryInput,
): Promise<{ invite: CollabInviteView; updatedExisting: boolean }> {
  if (!isValidCollabTokenFormat(token)) {
    throw new Error('COLLAB_NOT_FOUND');
  }
  const tokenHash = hashCollabToken(token);
  try {
    return await db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(submissions)
        .where(sql`${submissions.rubricSnapshot}->'_collab'->>'tokenHash' = ${tokenHash}`)
        .for('update')
        .limit(1);
      if (rows.length === 0) {
        throw new Error('COLLAB_NOT_FOUND');
      }
      const row = rows[0];
      const { cleanSnapshot, evaluatedPeople, collab } = stripSnapshotMeta(
        row.rubricSnapshot as SnapshotWithPeople,
      );
      if (!collab || !collab.enabled || !timingSafeHexEqual(collab.tokenHash, tokenHash)) {
        throw new Error('COLLAB_NOT_FOUND');
      }
      if (isCollabExpired(collab.expiresAt)) {
        throw new Error('COLLAB_EXPIRED');
      }

      // Validate collaborator's scores authoritatively on the server
      const singleScoring = calculateRubricScore(cleanSnapshot, input.scores);
      if (singleScoring.formulaError) {
        throw new Error(`Rumus rubrik bermasalah: ${singleScoring.formulaError}`);
      }
      if (singleScoring.requiredMissing.length > 0) {
        throw new Error(
          `Masih ada ${singleScoring.requiredMissing.length} indikator wajib yang belum diisi (${singleScoring.requiredMissing.slice(0, 4).join(', ')}).`,
        );
      }

      const existingList = ensurePrimaryPerson(evaluatedPeople, {
        assessorName: row.assessorName,
        assessorNim: row.assessorNim,
        scores: row.scores,
        itemNotes: row.itemNotes,
        signatureDataUrl: row.signatureDataUrl,
      });

      const entryId = deriveCollabEntryId(viewerUid);
      const { nextList, updatedExisting } = mergeCollaboratorEntry(existingList, {
        id: entryId,
        name: input.name.trim(),
        roleLabel: input.roleLabel?.trim() || undefined,
        entryMode: 'rubric',
        signatureDataUrl: input.signatureDataUrl,
        scores: input.scores,
        itemNotes: input.itemNotes,
      });

      const summary = calculateEvaluatedPeopleSummary(cleanSnapshot, nextList);
      if (summary.formulaError) {
        throw new Error(`Rumus rubrik bermasalah: ${summary.formulaError}`);
      }
      if (summary.incompletePeople.length > 0) {
        const first = summary.incompletePeople[0];
        throw new Error(
          `Penilaian untuk "${first.name}" belum lengkap (${first.missingCount} indikator wajib belum diisi).`,
        );
      }

      const nextCollab: StoredCollabMeta = {
        ...collab,
        entryOwners: {
          ...(collab.entryOwners ?? {}),
          [entryId]: viewerUid,
        },
      };

      const nextSnapshot: SnapshotWithPeople = {
        ...cleanSnapshot,
        _evaluatedPeople: summary.peopleResults,
        _collab: nextCollab,
      };

      const [updatedRow] = await tx
        .update(submissions)
        .set({
          rubricSnapshot: nextSnapshot,
          rawScore: summary.averageRawScore,
          finalScore: summary.averageScore,
          gradeLabel: summary.gradeLabel,
          gradeLetter: summary.gradeLetter,
          passed: summary.passed,
        })
        .where(eq(submissions.id, row.id))
        .returning();

      return {
        updatedExisting,
        invite: buildCollabInviteView({
          row: updatedRow,
          cleanSnapshot,
          evaluatedPeople: summary.peopleResults,
          collab: nextCollab,
          viewerUid,
        }),
      };
    });
  } catch (error) {
    if (error instanceof Error) {
      if (
        error.message === 'COLLAB_NOT_FOUND' ||
        error.message === 'COLLAB_EXPIRED' ||
        error.message === 'CANNOT_OVERWRITE_PRIMARY' ||
        error.message === 'MAX_SUPERVISORS_REACHED' ||
        error.message.includes('belum diisi') ||
        error.message.includes('belum lengkap') ||
        error.message.includes('Rumus')
      ) {
        throw error;
      }
    }
    console.error('Database upsertCollabEntry failed:', error);
    throw new Error('Gagal menyimpan penilaian kolaborasi ke laporan.', { cause: error });
  }
}

export async function removeCollabEntry(
  submissionId: number,
  userId: number,
  isAdmin: boolean,
  entryId: string,
): Promise<SubmissionDetail> {
  try {
    await db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(submissions)
        .where(eq(submissions.id, submissionId))
        .for('update')
        .limit(1);
      if (rows.length === 0) throw new Error('NOT_FOUND');
      const row = rows[0];
      if (!isAdmin) {
        throw new Error('FORBIDDEN');
      }

      const { cleanSnapshot, evaluatedPeople, collab } = stripSnapshotMeta(
        row.rubricSnapshot as SnapshotWithPeople,
      );
      if (!evaluatedPeople || evaluatedPeople.length <= 1) {
        throw new Error('CANNOT_REMOVE_PRIMARY');
      }
      const targetIdx = evaluatedPeople.findIndex((p) => p.id === entryId);
      if (targetIdx < 0) throw new Error('ENTRY_NOT_FOUND');
      if (targetIdx === 0) throw new Error('CANNOT_REMOVE_PRIMARY');

      const remainingInputs: EvaluatedPersonInput[] = evaluatedPeople
        .filter((p) => p.id !== entryId)
        .map((p, idx) => ({
          id: p.id,
          name: p.name,
          roleLabel: p.roleLabel,
          entryMode: p.entryMode === 'direct' ? 'direct' : 'rubric',
          directScore: p.entryMode === 'direct' ? p.directScore ?? p.finalScore : undefined,
          signatureDataUrl: p.signatureDataUrl || (idx === 0 ? row.signatureDataUrl : ''),
          scores: { ...(p.scores || {}) },
          itemNotes: { ...(p.itemNotes || {}) },
        }));

      const nextOwners = { ...(collab?.entryOwners ?? {}) };
      delete nextOwners[entryId];
      const nextCollab = collab ? { ...collab, entryOwners: nextOwners } : undefined;

      if (remainingInputs.length === 1 && remainingInputs[0].entryMode !== 'direct') {
        const single = calculateRubricScore(cleanSnapshot, remainingInputs[0].scores);
        const nextSnapshot: SnapshotWithPeople = {
          ...cleanSnapshot,
          ...(nextCollab ? { _collab: nextCollab } : {}),
        };
        await tx
          .update(submissions)
          .set({
            rubricSnapshot: nextSnapshot,
            rawScore: single.rawScore,
            finalScore: single.finalScore,
            gradeLabel: single.gradeLabel,
            gradeLetter: single.gradeLetter,
            passed: single.passed,
          })
          .where(eq(submissions.id, submissionId));
      } else {
        const summary = calculateEvaluatedPeopleSummary(cleanSnapshot, remainingInputs);
        const nextSnapshot: SnapshotWithPeople = {
          ...cleanSnapshot,
          _evaluatedPeople: summary.peopleResults,
          ...(nextCollab ? { _collab: nextCollab } : {}),
        };
        await tx
          .update(submissions)
          .set({
            rubricSnapshot: nextSnapshot,
            rawScore: summary.averageRawScore,
            finalScore: summary.averageScore,
            gradeLabel: summary.gradeLabel,
            gradeLetter: summary.gradeLetter,
            passed: summary.passed,
          })
          .where(eq(submissions.id, submissionId));
      }
    });

    const refreshed = await getSubmissionById(submissionId, userId, isAdmin);
    if (!refreshed) throw new Error('NOT_FOUND');
    return refreshed;
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === 'NOT_FOUND' ||
        error.message === 'FORBIDDEN' ||
        error.message === 'ENTRY_NOT_FOUND' ||
        error.message === 'CANNOT_REMOVE_PRIMARY')
    ) {
      throw error;
    }
    console.error('Database removeCollabEntry failed:', error);
    throw new Error('Gagal menghapus nilai pengawas tambahan.', { cause: error });
  }
}
