import express from 'express';
import { z } from 'zod';
import {
  optionalAuth,
  requireAdmin,
  requireAuth,
  requireAuthOrAdmin,
  type AuthRequest,
} from './middleware/auth.js';
import {
  claimFirstRunAdminCredential,
  createRubric,
  createSubmissionRecord,
  deleteRubric,
  deleteSubmissionById,
  ensureSeedRubrics,
  getCollabInviteByToken,
  getOrCreateSystemAdminUser,
  getOrCreateUser,
  getPublicStats,
  getRubricById,
  getStoredAdminCredential,
  getSubmissionById,
  listRubrics,
  listSubmissions,
  listSupervisorRecaps,
  manageSubmissionCollab,
  removeCollabEntry,
  updateRubric,
  upsertCollabEntry,
} from './db/queries.js';
import {
  clearAdminLoginFailures,
  getEnvAdminCredentials,
  hashAdminPassword,
  isAdminLoginRateLimited,
  recordAdminLoginFailure,
  signAdminSessionToken,
  timingSafeStringEqual,
  validateAdminPassword,
  validateAdminUsername,
  verifyAdminPassword,
  verifyEnvAdminCredentials,
} from './lib/adminAuth.js';
import { validateRubricDraft } from './lib/scoring.js';
import { getDbConfigStatus } from './db/index.js';

const ALLOWED_ATTACHMENT_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

const gradeThresholdSchema = z.object({
  label: z.string().trim().min(1).max(60),
  letter: z.string().trim().min(1).max(6),
  minScore: z.number().finite().min(0).max(1000),
  exclusiveMin: z.boolean().optional(),
  tone: z.enum(['emerald', 'sky', 'amber', 'rose']),
});

const rubricItemSchema = z.object({
  code: z.string().trim().min(1).max(24),
  indicator: z.string().trim().min(1).max(500),
  guidance: z.string().trim().max(500).default(''),
  inputType: z.enum(['numeric', 'scale_1_4', 'scale_1_5', 'checkbox']),
  minScore: z.number().finite().min(0).max(10000),
  maxScore: z.number().finite().gt(0).max(10000),
  weight: z.number().finite().min(0).max(1000).default(1),
  isRequired: z.boolean().default(true),
  sortOrder: z.number().int().min(0).default(0),
});

const rubricComponentSchema = z.object({
  code: z.string().trim().min(1).max(24),
  title: z.string().trim().min(1).max(180),
  description: z.string().trim().max(400).default(''),
  weight: z.number().finite().min(0).max(1000).default(0),
  sortOrder: z.number().int().min(0).default(0),
  items: z.array(rubricItemSchema).min(1).max(100),
});

const rubricDraftSchema = z.object({
  code: z.string().trim().min(1).max(32),
  title: z.string().trim().min(1).max(220),
  description: z.string().trim().max(1000).default(''),
  category: z.string().trim().min(1).max(80).default('Umum'),
  formulaType: z.enum([
    'weighted_component',
    'weighted_item',
    'sum_max',
    'simple_average',
    'custom_expression',
  ]),
  customFormula: z.string().max(400).default(''),
  scaleMax: z.number().finite().positive().max(1000).default(100),
  passingScore: z.number().finite().min(0).max(1000).default(70),
  gradeThresholds: z.array(gradeThresholdSchema).min(1).max(10),
  isActive: z.boolean().default(true),
  components: z.array(rubricComponentSchema).min(1).max(30),
});

const attachmentSchema = z.object({
  fileName: z.string().trim().min(1).max(180),
  mimeType: z
    .string()
    .trim()
    .refine((m) => ALLOWED_ATTACHMENT_MIMES.has(m), 'Tipe file tidak didukung.'),
  fileSize: z.number().int().positive().max(3 * 1024 * 1024),
  dataBase64: z
    .string()
    .min(1)
    .max(4_500_000)
    .refine(
      (s) => s.startsWith('data:image/jpeg;base64,') ||
        s.startsWith('data:image/png;base64,') ||
        s.startsWith('data:image/webp;base64,') ||
        s.startsWith('data:application/pdf;base64,'),
      'Format data file tidak valid.',
    ),
  caption: z.string().trim().max(240).default(''),
});

const evaluatedPersonSchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1, 'Nama pengawas / penilai wajib diisi.').max(120),
  roleLabel: z.string().trim().max(80).optional(),
  entryMode: z.enum(['rubric', 'direct']).optional(),
  directScore: z.number().finite().min(0).max(1000).nullable().optional(),
  signatureDataUrl: z
    .string()
    .max(1_500_000)
    .refine(
      (s) => s === '' || s.startsWith('data:image/png;base64,'),
      'Tanda tangan pengawas harus berupa gambar PNG.',
    )
    .optional(),
  scores: z.record(z.string(), z.number().finite()).default({}),
  itemNotes: z.record(z.string(), z.string().max(600)).default({}),
});

const createSubmissionSchema = z.object({
  rubricId: z.number().int().positive(),
  assessorName: z.string().trim().min(2, 'Nama lengkap minimal 2 karakter.').max(160),
  assessorNim: z.string().trim().min(3, 'NIM wajib diisi dengan benar.').max(40),
  assessmentDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal harus YYYY-MM-DD.'),
  committeeName: z.string().trim().max(200).default(''),
  scores: z.record(z.string(), z.number().finite()),
  itemNotes: z.record(z.string(), z.string().max(600)).default({}),
  evaluatedPeople: z.array(evaluatedPersonSchema).max(50).optional(),
  generalNotes: z.string().max(4000).default(''),
  findings: z.string().max(4000).default(''),
  recommendations: z.string().max(4000).default(''),
  signatureDataUrl: z
    .string()
    .min(100, 'Tanda tangan digital wajib dibubuhkan.')
    .max(1_500_000)
    .refine((s) => s.startsWith('data:image/png;base64,'), 'Tanda tangan harus berupa gambar PNG.'),
  attachments: z.array(attachmentSchema).max(6).default([]),
});

const collabEntrySchema = z.object({
  name: z.string().trim().min(2, 'Nama pengawas minimal 2 karakter.').max(120),
  roleLabel: z.string().trim().max(80).optional(),
  scores: z.record(z.string(), z.number().finite()),
  itemNotes: z.record(z.string(), z.string().max(600)).default({}),
  signatureDataUrl: z
    .string()
    .min(100, 'Tanda tangan digital pengawas wajib dibubuhkan.')
    .max(1_500_000)
    .refine((s) => s.startsWith('data:image/png;base64,'), 'Tanda tangan harus berupa gambar PNG.'),
});

const adminLoginSchema = z.object({
  username: z.string().trim().min(1, 'Username wajib diisi.').max(60),
  password: z.string().min(1, 'Password wajib diisi.').max(128),
});

const adminSetupSchema = z.object({
  username: z.string().trim().min(3, 'Username minimal 3 karakter.').max(40),
  password: z.string().min(8, 'Password minimal 8 karakter.').max(128),
  confirmPassword: z.string().optional(),
});

function getClientRateKey(req: express.Request): string {
  return req.socket.remoteAddress || req.ip || 'unknown';
}

async function resolveAdminActorId(username: string): Promise<number> {
  const envCreds = getEnvAdminCredentials();
  const source: 'env' | 'db' = envCreds ? 'env' : 'db';
  const profile = await getOrCreateSystemAdminUser(username, source);
  return profile.id;
}

function parseId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

export const apiApp = express();
apiApp.disable('x-powered-by');
apiApp.use(express.json({ limit: '16mb' }));

// Health check (no DB probe on startup)
apiApp.get('/api/health', (_req, res) => {
  const dbStatus = getDbConfigStatus();
  res.json({
    ok: true,
    dbConfigured: dbStatus.ok,
    dbMode: dbStatus.mode,
    ...(dbStatus.issue ? { issue: dbStatus.issue } : {}),
  });
});

// Public overview stats
apiApp.get('/api/stats', async (_req, res) => {
  const dbStatus = getDbConfigStatus();
  if (!dbStatus.ok) {
    res.status(503).json({ error: dbStatus.issue });
    return;
  }
  try {
    const stats = await getPublicStats();
    res.json(stats);
  } catch (error) {
    console.error('GET /api/stats failed:', error);
    res.status(500).json({ error: 'Gagal memuat ringkasan statistik.' });
  }
});

// Current authenticated Google Pengawas profile (always role: 'pengawas')
apiApp.get('/api/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await getOrCreateUser(
      req.user!.uid,
      req.user!.email ?? '',
      req.user!.name ?? '',
    );
    res.json({ user });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Gagal memuat profil pengguna.';
    res.status(500).json({ error: msg });
  }
});

// Check whether admin username/password is configured (env overrides DB)
apiApp.get('/api/admin/status', async (_req, res) => {
  const envCreds = getEnvAdminCredentials();
  if (envCreds) {
    res.json({ configured: true, source: 'env' as const });
    return;
  }
  const dbStatus = getDbConfigStatus();
  if (!dbStatus.ok) {
    res.json({ configured: false, source: 'none' as const });
    return;
  }
  try {
    const stored = await getStoredAdminCredential();
    if (stored) {
      res.json({ configured: true, source: 'db' as const });
    } else {
      res.json({ configured: false, source: 'none' as const });
    }
  } catch (error) {
    console.error('GET /api/admin/status failed:', error);
    res.status(500).json({ error: 'Gagal memeriksa status akun admin.' });
  }
});

// One-time first-run admin account claim when neither env vars nor DB credential exist
apiApp.post('/api/admin/setup', async (req, res) => {
  const rateKey = `admin-setup:${getClientRateKey(req)}`;
  if (isAdminLoginRateLimited(rateKey)) {
    res.status(429).json({
      error: 'Terlalu banyak percobaan. Silakan tunggu beberapa menit sebelum mencoba lagi.',
    });
    return;
  }

  const dbStatus = getDbConfigStatus();
  if (!dbStatus.ok) {
    res.status(503).json({ error: dbStatus.issue });
    return;
  }

  if (getEnvAdminCredentials()) {
    res.status(409).json({
      error: 'Akun admin sudah diatur melalui environment variable server.',
    });
    return;
  }

  const parsed = adminSetupSchema.safeParse(req.body);
  if (!parsed.success) {
    recordAdminLoginFailure(rateKey);
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Data akun admin belum valid.',
    });
    return;
  }

  const { username, password, confirmPassword } = parsed.data;
  const userErr = validateAdminUsername(username);
  if (userErr) {
    recordAdminLoginFailure(rateKey);
    res.status(400).json({ error: userErr });
    return;
  }
  const passErr = validateAdminPassword(password);
  if (passErr) {
    recordAdminLoginFailure(rateKey);
    res.status(400).json({ error: passErr });
    return;
  }
  if (confirmPassword !== undefined && confirmPassword !== password) {
    res.status(400).json({ error: 'Konfirmasi password tidak cocok.' });
    return;
  }

  try {
    const existing = await getStoredAdminCredential();
    if (existing) {
      res.status(409).json({
        error: 'Akun admin sudah pernah dibuat. Silakan login menggunakan username dan password admin.',
      });
      return;
    }

    const { salt, hash } = hashAdminPassword(password);
    const saved = await claimFirstRunAdminCredential(username, salt, hash);
    clearAdminLoginFailures(rateKey);
    const token = signAdminSessionToken(saved.displayName);
    res.status(201).json({
      token,
      user: { username: saved.displayName, role: 'admin' as const },
      source: 'db' as const,
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'ALREADY_CONFIGURED') {
      res.status(409).json({
        error: 'Akun admin sudah pernah dibuat. Silakan login menggunakan username dan password admin.',
      });
      return;
    }
    const msg = error instanceof Error ? error.message : 'Gagal membuat akun admin.';
    res.status(500).json({ error: msg });
  }
});

// Admin username & password sign-in
apiApp.post('/api/admin/login', async (req, res) => {
  const rateKey = `admin-login:${getClientRateKey(req)}`;
  if (isAdminLoginRateLimited(rateKey)) {
    res.status(429).json({
      error: 'Terlalu banyak percobaan login gagal. Silakan tunggu 10 menit.',
    });
    return;
  }

  const parsed = adminLoginSchema.safeParse(req.body);
  if (!parsed.success) {
    recordAdminLoginFailure(rateKey);
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Username dan password wajib diisi.',
    });
    return;
  }

  const { username, password } = parsed.data;
  const envCreds = getEnvAdminCredentials();

  try {
    if (envCreds) {
      const ok = verifyEnvAdminCredentials(username, password, envCreds);
      if (!ok) {
        recordAdminLoginFailure(rateKey);
        res.status(401).json({ error: 'Username atau password admin salah.' });
        return;
      }
      clearAdminLoginFailures(rateKey);
      const token = signAdminSessionToken(envCreds.username);
      res.json({
        token,
        user: { username: envCreds.username, role: 'admin' as const },
        source: 'env' as const,
      });
      return;
    }

    const dbStatus = getDbConfigStatus();
    if (!dbStatus.ok) {
      res.status(503).json({ error: dbStatus.issue });
      return;
    }

    const stored = await getStoredAdminCredential();
    if (!stored) {
      res.status(404).json({
        error: 'Akun admin belum diatur. Silakan selesaikan pengaturan admin pertama kali.',
        needsSetup: true,
      });
      return;
    }

    const userMatch = timingSafeStringEqual(
      username.trim().toLowerCase(),
      stored.username.trim().toLowerCase(),
    );
    const passMatch = verifyAdminPassword(password, stored.salt, stored.hash);
    if (!userMatch || !passMatch) {
      recordAdminLoginFailure(rateKey);
      res.status(401).json({ error: 'Username atau password admin salah.' });
      return;
    }

    clearAdminLoginFailures(rateKey);
    const token = signAdminSessionToken(stored.username);
    res.json({
      token,
      user: { username: stored.username, role: 'admin' as const },
      source: 'db' as const,
    });
  } catch (error) {
    console.error('POST /api/admin/login failed:', error);
    res.status(500).json({ error: 'Gagal memproses login admin.' });
  }
});

apiApp.get('/api/admin/me', requireAdmin, (req: AuthRequest, res) => {
  res.json({ user: req.admin });
});

apiApp.post('/api/admin/logout', (_req, res) => {
  res.json({ ok: true });
});

// Public read-only rubrics list (auto-seeds on first request if empty)
apiApp.get('/api/rubrics', async (req, res) => {
  const dbStatus = getDbConfigStatus();
  if (!dbStatus.ok) {
    res.status(503).json({ error: dbStatus.issue });
    return;
  }
  try {
    const includeInactive = req.query['all'] === '1';
    const seededCount = await ensureSeedRubrics();
    const rows = await listRubrics(includeInactive);
    if (seededCount > 0) {
      console.log(`Seeded ${seededCount} HMPGSD rubric templates.`);
    }
    res.json({ rubrics: rows });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Gagal memuat daftar rubrik.';
    res.status(500).json({ error: msg });
  }
});

// Public single rubric detail
apiApp.get('/api/rubrics/:id', async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'ID rubrik tidak valid.' });
    return;
  }
  try {
    const rubric = await getRubricById(id);
    if (!rubric) {
      res.status(404).json({ error: 'Rubrik tidak ditemukan.' });
      return;
    }
    res.json({ rubric });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Gagal memuat detail rubrik.';
    res.status(500).json({ error: msg });
  }
});

// Create rubric (admin username/password session only)
apiApp.post('/api/rubrics', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const parsed = rubricDraftSchema.safeParse(req.body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      res.status(400).json({
        error: firstIssue?.message || 'Data rubrik belum lengkap atau tidak valid.',
      });
      return;
    }

    const domainErrors = validateRubricDraft(parsed.data);
    if (domainErrors.length > 0) {
      res.status(400).json({ error: domainErrors[0] });
      return;
    }

    const adminUserId = await resolveAdminActorId(req.admin!.username);
    const created = await createRubric(parsed.data, adminUserId);
    res.status(201).json({ rubric: created });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Gagal menambahkan rubrik.';
    res.status(msg.includes('sudah digunakan') ? 409 : 500).json({ error: msg });
  }
});

// Update rubric (admin username/password session only)
apiApp.put('/api/rubrics/:id', requireAdmin, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'ID rubrik tidak valid.' });
    return;
  }
  try {
    const parsed = rubricDraftSchema.safeParse(req.body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      res.status(400).json({
        error: firstIssue?.message || 'Data rubrik belum lengkap atau tidak valid.',
      });
      return;
    }

    const domainErrors = validateRubricDraft(parsed.data);
    if (domainErrors.length > 0) {
      res.status(400).json({ error: domainErrors[0] });
      return;
    }

    const updated = await updateRubric(id, parsed.data);
    res.json({ rubric: updated });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Gagal memperbarui rubrik.';
    const status = msg.includes('tidak ditemukan') ? 404 : msg.includes('sudah digunakan') ? 409 : 500;
    res.status(status).json({ error: msg });
  }
});

// Delete rubric (admin username/password session only)
apiApp.delete('/api/rubrics/:id', requireAdmin, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'ID rubrik tidak valid.' });
    return;
  }
  try {
    await deleteRubric(id);
    res.json({ ok: true });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Gagal menghapus rubrik.';
    const status = msg.includes('tidak ditemukan')
      ? 404
      : msg.includes('arsip hasil pengawasan')
        ? 409
        : 500;
    res.status(status).json({ error: msg });
  }
});

// List archived submissions (admin username/password session only)
apiApp.get('/api/submissions', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const adminUserId = await resolveAdminActorId(req.admin!.username);
    const search = typeof req.query['q'] === 'string' ? req.query['q'] : undefined;
    const rubricIdRaw = typeof req.query['rubricId'] === 'string' ? req.query['rubricId'] : undefined;
    const rubricId = rubricIdRaw && /^\d+$/.test(rubricIdRaw) ? Number(rubricIdRaw) : undefined;

    const rows = await listSubmissions({
      userId: adminUserId,
      isAdmin: true,
      search,
      rubricId,
    });
    res.json({ submissions: rows });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Gagal memuat arsip pengawasan.';
    res.status(500).json({ error: msg });
  }
});

// Create submission (Google Pengawas OR Admin session)
apiApp.post('/api/submissions', requireAuthOrAdmin, async (req: AuthRequest, res) => {
  try {
    const isAdmin = Boolean(req.admin);
    const actorUserId = isAdmin
      ? await resolveAdminActorId(req.admin!.username)
      : (
          await getOrCreateUser(
            req.user!.uid,
            req.user!.email ?? '',
            req.user!.name ?? '',
          )
        ).id;

    const parsed = createSubmissionSchema.safeParse(req.body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      res.status(400).json({
        error: firstIssue?.message || 'Isian formulir belum lengkap atau tidak valid.',
      });
      return;
    }

    const created = await createSubmissionRecord(parsed.data, actorUserId, isAdmin);
    res.status(201).json({ submission: created });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Gagal menyimpan hasil pengawasan.';
    const status =
      msg.includes('wajib') || msg.includes('tidak ditemukan') || msg.includes('Rumus')
        ? 400
        : 500;
    res.status(status).json({ error: msg });
  }
});

// Multi-supervisor average recap (admin username/password session only)
apiApp.get('/api/submissions/recap', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const adminUserId = await resolveAdminActorId(req.admin!.username);
    const rubricIdRaw = typeof req.query['rubricId'] === 'string' ? req.query['rubricId'] : undefined;
    const rubricId = rubricIdRaw && /^\d+$/.test(rubricIdRaw) ? Number(rubricIdRaw) : undefined;
    const committeeName =
      typeof req.query['committeeName'] === 'string' ? req.query['committeeName'] : undefined;

    const recaps = await listSupervisorRecaps({
      userId: adminUserId,
      isAdmin: true,
      rubricId,
      committeeName,
    });
    res.json({ recaps });
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : 'Gagal memuat rekap rata-rata Nilai Akhir pengawas.';
    res.status(500).json({ error: msg });
  }
});

// Submission detail (admin username/password session only)
apiApp.get('/api/submissions/:id', requireAdmin, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'ID laporan tidak valid.' });
    return;
  }
  try {
    const adminUserId = await resolveAdminActorId(req.admin!.username);
    const detail = await getSubmissionById(id, adminUserId, true);
    if (!detail) {
      res.status(404).json({ error: 'Laporan tidak ditemukan.' });
      return;
    }
    res.json({ submission: detail });
  } catch (error) {
    if (error instanceof Error && error.message === 'FORBIDDEN') {
      res.status(403).json({ error: 'Anda tidak memiliki akses untuk melihat laporan ini.' });
      return;
    }
    const msg = error instanceof Error ? error.message : 'Gagal memuat detail laporan.';
    res.status(500).json({ error: msg });
  }
});

// Delete submission (admin username/password session only)
apiApp.delete('/api/submissions/:id', requireAdmin, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'ID laporan tidak valid.' });
    return;
  }
  try {
    const adminUserId = await resolveAdminActorId(req.admin!.username);
    await deleteSubmissionById(id, adminUserId, true);
    res.json({ ok: true });
  } catch (error) {
    if (error instanceof Error && error.message === 'FORBIDDEN') {
      res.status(403).json({ error: 'Anda tidak memiliki izin menghapus laporan ini.' });
      return;
    }
    if (error instanceof Error && error.message === 'NOT_FOUND') {
      res.status(404).json({ error: 'Laporan tidak ditemukan.' });
      return;
    }
    const msg = error instanceof Error ? error.message : 'Gagal menghapus laporan.';
    res.status(500).json({ error: msg });
  }
});

// Create or rotate collaboration share link (admin username/password session only)
apiApp.post('/api/submissions/:id/collab', requireAdmin, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'ID laporan tidak valid.' });
    return;
  }
  try {
    const adminUserId = await resolveAdminActorId(req.admin!.username);
    const result = await manageSubmissionCollab(id, adminUserId, true, 'create');
    res.json({
      token: result.token,
      collabStatus: result.status,
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'FORBIDDEN') {
      res.status(403).json({ error: 'Hanya admin yang dapat membuat link kolaborasi.' });
      return;
    }
    if (error instanceof Error && error.message === 'NOT_FOUND') {
      res.status(404).json({ error: 'Laporan tidak ditemukan.' });
      return;
    }
    const msg = error instanceof Error ? error.message : 'Gagal membuat link kolaborasi.';
    res.status(500).json({ error: msg });
  }
});

// Disable active collaboration share link (admin username/password session only)
apiApp.delete('/api/submissions/:id/collab', requireAdmin, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'ID laporan tidak valid.' });
    return;
  }
  try {
    const adminUserId = await resolveAdminActorId(req.admin!.username);
    const result = await manageSubmissionCollab(id, adminUserId, true, 'disable');
    res.json({ collabStatus: result.status });
  } catch (error) {
    if (error instanceof Error && error.message === 'FORBIDDEN') {
      res.status(403).json({ error: 'Hanya admin yang dapat menonaktifkan link kolaborasi.' });
      return;
    }
    if (error instanceof Error && error.message === 'NOT_FOUND') {
      res.status(404).json({ error: 'Laporan tidak ditemukan.' });
      return;
    }
    const msg = error instanceof Error ? error.message : 'Gagal menonaktifkan link kolaborasi.';
    res.status(500).json({ error: msg });
  }
});

// Remove an additional supervisor entry from a collaborative submission (admin username/password session only)
apiApp.delete('/api/submissions/:id/collab/entries/:entryId', requireAdmin, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  const entryId = (req.params.entryId || '').trim();
  if (!id || !entryId || entryId.length > 80) {
    res.status(400).json({ error: 'ID laporan atau entri pengawas tidak valid.' });
    return;
  }
  try {
    const adminUserId = await resolveAdminActorId(req.admin!.username);
    const updated = await removeCollabEntry(id, adminUserId, true, entryId);
    res.json({ submission: updated });
  } catch (error) {
    if (error instanceof Error && error.message === 'FORBIDDEN') {
      res.status(403).json({ error: 'Hanya admin yang dapat menghapus nilai pengawas tambahan.' });
      return;
    }
    if (error instanceof Error && (error.message === 'NOT_FOUND' || error.message === 'ENTRY_NOT_FOUND')) {
      res.status(404).json({ error: 'Data pengawas tambahan tidak ditemukan.' });
      return;
    }
    if (error instanceof Error && error.message === 'CANNOT_REMOVE_PRIMARY') {
      res.status(400).json({ error: 'Pengawas 1 tidak dapat dihapus dari laporan utama.' });
      return;
    }
    const msg = error instanceof Error ? error.message : 'Gagal menghapus nilai pengawas tambahan.';
    res.status(500).json({ error: msg });
  }
});

// Preview collaboration invite (safe read-only metadata; loads selfEntry if signed in)
apiApp.get('/api/collab/:token', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const token = (req.params.token || '').trim();
    const invite = await getCollabInviteByToken(token, req.user?.uid);
    if (!invite) {
      res.status(404).json({
        error: 'Link kolaborasi tidak ditemukan atau sudah dinonaktifkan oleh admin.',
      });
      return;
    }
    res.json({ invite });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Gagal memuat link kolaborasi.';
    res.status(500).json({ error: msg });
  }
});

// Submit or update collaborator's own rubric evaluation and digital signature
apiApp.post('/api/collab/:token/entries', requireAuth, async (req: AuthRequest, res) => {
  const token = (req.params.token || '').trim();
  const parsed = collabEntrySchema.safeParse(req.body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    res.status(400).json({
      error: firstIssue?.message || 'Isian penilaian kolaborasi belum lengkap atau tidak valid.',
    });
    return;
  }

  try {
    // Ensure user profile exists for audit consistency
    await getOrCreateUser(
      req.user!.uid,
      req.user!.email ?? '',
      req.user!.name ?? '',
    );

    const { invite, updatedExisting } = await upsertCollabEntry(
      token,
      req.user!.uid,
      parsed.data,
    );
    res.json({ invite, updatedExisting });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === 'COLLAB_NOT_FOUND') {
        res.status(404).json({ error: 'Link kolaborasi tidak ditemukan atau sudah dinonaktifkan.' });
        return;
      }
      if (error.message === 'COLLAB_EXPIRED') {
        res.status(410).json({ error: 'Link kolaborasi ini sudah kedaluwarsa. Minta admin membuat link baru.' });
        return;
      }
      if (error.message === 'CANNOT_OVERWRITE_PRIMARY') {
        res.status(403).json({ error: 'Tidak dapat menimpa penilaian Pengawas 1.' });
        return;
      }
      if (error.message === 'MAX_SUPERVISORS_REACHED') {
        res.status(400).json({ error: 'Batas maksimal 50 pengawas pada satu laporan telah tercapai.' });
        return;
      }
      if (
        error.message.includes('belum diisi') ||
        error.message.includes('belum lengkap') ||
        error.message.includes('Rumus')
      ) {
        res.status(400).json({ error: error.message });
        return;
      }
    }
    const msg = error instanceof Error ? error.message : 'Gagal menyimpan penilaian kolaborasi.';
    res.status(500).json({ error: msg });
  }
});
