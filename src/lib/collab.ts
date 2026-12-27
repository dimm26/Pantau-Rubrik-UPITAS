import crypto from 'node:crypto';
import type { EvaluatedPersonInput, EvaluatedPersonResult } from './types.js';

export const COLLAB_TOKEN_REGEX = /^[A-Za-z0-9_-]{24,80}$/;
export const COLLAB_DEFAULT_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
export const MAX_COLLAB_SUPERVISORS = 50;

export interface StoredCollabMeta {
  enabled: boolean;
  tokenHash: string;
  createdAt: string;
  expiresAt: string;
  /** Maps collaborator entryId -> verified Firebase UID (never exposed to clients). */
  entryOwners?: Record<string, string>;
}

export function isValidCollabTokenFormat(token: string): boolean {
  return typeof token === 'string' && COLLAB_TOKEN_REGEX.test(token.trim());
}

export function generateCollabToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export function hashCollabToken(token: string): string {
  return crypto.createHash('sha256').update(token.trim()).digest('hex');
}

export function timingSafeHexEqual(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (a.length !== b.length || a.length === 0 || a.length % 2 !== 0) return false;
  if (!/^[0-9a-f]+$/i.test(a) || !/^[0-9a-f]+$/i.test(b)) return false;
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function deriveCollabEntryId(uid: string): string {
  const hash = crypto.createHash('sha256').update(uid).digest('hex').slice(0, 16);
  return `collab-${hash}`;
}

export function isCollabExpired(expiresAt: string | undefined, nowMs = Date.now()): boolean {
  if (!expiresAt) return true;
  const parsed = Date.parse(expiresAt);
  if (Number.isNaN(parsed)) return true;
  return parsed <= nowMs;
}

export function ensurePrimaryPerson(
  existingPeople: EvaluatedPersonResult[] | undefined,
  primary: {
    assessorName: string;
    assessorNim: string;
    scores: Record<string, number>;
    itemNotes: Record<string, string>;
    signatureDataUrl: string;
  },
): EvaluatedPersonInput[] {
  if (Array.isArray(existingPeople) && existingPeople.length > 0) {
    return existingPeople.map((p, idx) => ({
      id: p.id,
      name: p.name,
      roleLabel: p.roleLabel,
      entryMode: p.entryMode === 'direct' ? 'direct' : 'rubric',
      directScore: p.entryMode === 'direct' ? p.directScore ?? p.finalScore : undefined,
      signatureDataUrl: p.signatureDataUrl || (idx === 0 ? primary.signatureDataUrl : ''),
      scores: { ...(p.scores || {}) },
      itemNotes: { ...(p.itemNotes || {}) },
    }));
  }

  return [
    {
      id: 'primary',
      name: primary.assessorName || 'Pengawas 1',
      roleLabel: primary.assessorNim || undefined,
      entryMode: 'rubric',
      signatureDataUrl: primary.signatureDataUrl || '',
      scores: { ...(primary.scores || {}) },
      itemNotes: { ...(primary.itemNotes || {}) },
    },
  ];
}

export function mergeCollaboratorEntry(
  existingList: EvaluatedPersonInput[],
  entry: EvaluatedPersonInput,
): { nextList: EvaluatedPersonInput[]; updatedExisting: boolean } {
  const existingIdx = existingList.findIndex((p) => p.id === entry.id);
  if (existingIdx === 0) {
    // Never allow collaborator flow to overwrite Pengawas 1 (index 0)
    throw new Error('CANNOT_OVERWRITE_PRIMARY');
  }
  if (existingIdx > 0) {
    const nextList = existingList.map((p, idx) => (idx === existingIdx ? entry : p));
    return { nextList, updatedExisting: true };
  }
  if (existingList.length >= MAX_COLLAB_SUPERVISORS) {
    throw new Error('MAX_SUPERVISORS_REACHED');
  }
  return { nextList: [...existingList, entry], updatedExisting: false };
}
