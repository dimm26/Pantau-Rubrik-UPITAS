import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  createRubric,
  createSubmissionRecord,
  deleteRubric,
  deleteSubmissionById,
  ensureSeedRubrics,
  getOrCreateUser,
  getPublicStats,
  getRubricById,
  getSubmissionById,
  listRubrics,
  listSubmissions,
  updateRubric,
} from './src/db/queries.ts';
import { validateRubricDraft } from './src/lib/scoring.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env['PORT'] || 3000);
const isProd = process.env['NODE_ENV'] === 'production';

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

function parseId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '16mb' }));

// Health check (no DB probe on startup)
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// Public overview stats
app.get('/api/stats', async (_req, res) => {
  try {
    const stats = await getPublicStats();
    res.json(stats);
  } catch (error) {
    console.error('GET /api/stats failed:', error);
    res.status(500).json({ error: 'Gagal memuat ringkasan statistik.' });
  }
});

// Current authenticated user profile (atomic upsert)
app.get('/api/me', requireAuth, async (req: AuthRequest, res) => {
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

// Public read-only rubrics list (auto-seeds on first request if empty)
app.get('/api/rubrics', async (req, res) => {
  try {
    const includeInactive = req.query['all'] === '1';
    let rows = await listRubrics(includeInactive);
    if (rows.length === 0) {
      await ensureSeedRubrics();
      rows = await listRubrics(includeInactive);
    }
    res.json({ rubrics: rows });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Gagal memuat daftar rubrik.';
    res.status(500).json({ error: msg });
  }
});

// Public single rubric detail
app.get('/api/rubrics/:id', async (req, res) => {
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

// Create rubric (admin only)
app.post('/api/rubrics', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = await getOrCreateUser(
      req.user!.uid,
      req.user!.email ?? '',
      req.user!.name ?? '',
    );
    if (profile.role !== 'admin') {
      res.status(403).json({ error: 'Hanya pengelola (admin) yang dapat menambahkan rubrik baru.' });
      return;
    }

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

    const created = await createRubric(parsed.data, profile.id);
    res.status(201).json({ rubric: created });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Gagal menambahkan rubrik.';
    res.status(msg.includes('sudah digunakan') ? 409 : 500).json({ error: msg });
  }
});

// Update rubric (admin only)
app.put('/api/rubrics/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'ID rubrik tidak valid.' });
    return;
  }
  try {
    const profile = await getOrCreateUser(
      req.user!.uid,
      req.user!.email ?? '',
      req.user!.name ?? '',
    );
    if (profile.role !== 'admin') {
      res.status(403).json({ error: 'Hanya pengelola (admin) yang dapat mengubah rubrik.' });
      return;
    }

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

// Delete rubric (admin only)
app.delete('/api/rubrics/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'ID rubrik tidak valid.' });
    return;
  }
  try {
    const profile = await getOrCreateUser(
      req.user!.uid,
      req.user!.email ?? '',
      req.user!.name ?? '',
    );
    if (profile.role !== 'admin') {
      res.status(403).json({ error: 'Hanya pengelola (admin) yang dapat menghapus rubrik.' });
      return;
    }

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

// List archived submissions (authenticated: admin sees all, pengawas sees own)
app.get('/api/submissions', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = await getOrCreateUser(
      req.user!.uid,
      req.user!.email ?? '',
      req.user!.name ?? '',
    );
    const search = typeof req.query['q'] === 'string' ? req.query['q'] : undefined;
    const rubricIdRaw = typeof req.query['rubricId'] === 'string' ? req.query['rubricId'] : undefined;
    const rubricId = rubricIdRaw && /^\d+$/.test(rubricIdRaw) ? Number(rubricIdRaw) : undefined;

    const rows = await listSubmissions({
      userId: profile.id,
      isAdmin: profile.role === 'admin',
      search,
      rubricId,
    });
    res.json({ submissions: rows });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Gagal memuat arsip pengawasan.';
    res.status(500).json({ error: msg });
  }
});

// Create submission
app.post('/api/submissions', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = await getOrCreateUser(
      req.user!.uid,
      req.user!.email ?? '',
      req.user!.name ?? '',
    );

    const parsed = createSubmissionSchema.safeParse(req.body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      res.status(400).json({
        error: firstIssue?.message || 'Isian formulir belum lengkap atau tidak valid.',
      });
      return;
    }

    const created = await createSubmissionRecord(parsed.data, profile.id);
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

// Submission detail
app.get('/api/submissions/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'ID laporan tidak valid.' });
    return;
  }
  try {
    const profile = await getOrCreateUser(
      req.user!.uid,
      req.user!.email ?? '',
      req.user!.name ?? '',
    );
    const detail = await getSubmissionById(id, profile.id, profile.role === 'admin');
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

// Delete submission
app.delete('/api/submissions/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'ID laporan tidak valid.' });
    return;
  }
  try {
    const profile = await getOrCreateUser(
      req.user!.uid,
      req.user!.email ?? '',
      req.user!.name ?? '',
    );
    await deleteSubmissionById(id, profile.id, profile.role === 'admin');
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

async function startServer() {
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PantauRubrik server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
