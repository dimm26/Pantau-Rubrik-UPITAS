import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  COLLAB_DEFAULT_TTL_MS,
  MAX_COLLAB_SUPERVISORS,
  deriveCollabEntryId,
  ensurePrimaryPerson,
  generateCollabToken,
  hashCollabToken,
  isCollabExpired,
  isValidCollabTokenFormat,
  mergeCollaboratorEntry,
  timingSafeHexEqual,
} from './collab.js';
import type { EvaluatedPersonResult } from './types.js';

describe('collab helpers', () => {
  it('generates valid, distinct high-entropy tokens', () => {
    const t1 = generateCollabToken();
    const t2 = generateCollabToken();
    assert.ok(isValidCollabTokenFormat(t1));
    assert.ok(isValidCollabTokenFormat(t2));
    assert.notEqual(t1, t2);
  });

  it('rejects invalid token formats', () => {
    assert.equal(isValidCollabTokenFormat(''), false);
    assert.equal(isValidCollabTokenFormat('short'), false);
    assert.equal(isValidCollabTokenFormat('has spaces in token 1234567890'), false);
    assert.equal(isValidCollabTokenFormat('bad$chars!in@token_12345678901234'), false);
  });

  it('hashes tokens deterministically and compares with timingSafeHexEqual', () => {
    const token = generateCollabToken();
    const hashA = hashCollabToken(token);
    const hashB = hashCollabToken(token);
    const hashC = hashCollabToken(generateCollabToken());
    assert.equal(hashA.length, 64);
    assert.equal(timingSafeHexEqual(hashA, hashB), true);
    assert.equal(timingSafeHexEqual(hashA, hashC), false);
    assert.equal(timingSafeHexEqual(hashA, 'not-hex'), false);
    assert.equal(timingSafeHexEqual(hashA, hashA.slice(0, 10)), false);
  });

  it('checks collaboration link expiration accurately', () => {
    const now = Date.parse('2026-12-23T00:00:00.000Z');
    const future = new Date(now + COLLAB_DEFAULT_TTL_MS).toISOString();
    const past = new Date(now - 1000).toISOString();
    assert.equal(isCollabExpired(future, now), false);
    assert.equal(isCollabExpired(past, now), true);
    assert.equal(isCollabExpired('invalid-date', now), true);
    assert.equal(isCollabExpired(undefined, now), true);
  });

  it('derives deterministic distinct entry IDs per user UID', () => {
    const idA1 = deriveCollabEntryId('uid-nurmala');
    const idA2 = deriveCollabEntryId('uid-nurmala');
    const idB = deriveCollabEntryId('uid-dimas');
    assert.equal(idA1, idA2);
    assert.notEqual(idA1, idB);
    assert.ok(idA1.startsWith('collab-'));
  });

  it('initializes primary supervisor from submission fields when absent', () => {
    const list = ensurePrimaryPerson(undefined, {
      assessorName: 'Nurmala',
      assessorNim: '2305101',
      scores: { '1': 4, '2': 3 },
      itemNotes: { '1': 'Bagus' },
      signatureDataUrl: 'data:image/png;base64,AAA',
    });
    assert.equal(list.length, 1);
    assert.equal(list[0].id, 'primary');
    assert.equal(list[0].name, 'Nurmala');
    assert.equal(list[0].roleLabel, '2305101');
    assert.equal(list[0].signatureDataUrl, 'data:image/png;base64,AAA');
    assert.deepEqual(list[0].scores, { '1': 4, '2': 3 });
  });

  it('preserves existing supervisor list including direct scores', () => {
    const existing: EvaluatedPersonResult[] = [
      {
        id: 'primary',
        name: 'Nurmala',
        entryMode: 'rubric',
        scores: { '1': 4 },
        itemNotes: {},
        signatureDataUrl: '',
        componentResults: [],
        rawScore: 4,
        maxPossibleScore: 4,
        finalScore: 100,
        gradeLetter: 'A',
        gradeLabel: 'Sangat Baik',
        gradeTone: 'emerald',
        passed: true,
        answeredItems: 1,
        totalItems: 1,
        requiredMissing: [],
        formulaSummary: '',
      },
      {
        id: 'direct-1',
        name: 'Raka',
        entryMode: 'direct',
        directScore: 90,
        scores: {},
        itemNotes: {},
        signatureDataUrl: 'data:image/png;base64,BBB',
        componentResults: [],
        rawScore: 90,
        maxPossibleScore: 100,
        finalScore: 90,
        gradeLetter: 'A',
        gradeLabel: 'Sangat Baik',
        gradeTone: 'emerald',
        passed: true,
        answeredItems: 0,
        totalItems: 0,
        requiredMissing: [],
        formulaSummary: '',
      },
    ];
    const preserved = ensurePrimaryPerson(existing, {
      assessorName: 'Nurmala',
      assessorNim: '2305101',
      scores: { '1': 4 },
      itemNotes: {},
      signatureDataUrl: 'data:image/png;base64,PRIMARY',
    });
    assert.equal(preserved.length, 2);
    assert.equal(preserved[0].signatureDataUrl, 'data:image/png;base64,PRIMARY');
    assert.equal(preserved[1].entryMode, 'direct');
    assert.equal(preserved[1].directScore, 90);
    assert.equal(preserved[1].signatureDataUrl, 'data:image/png;base64,BBB');
  });

  it('merges new collaborator, updates existing collaborator, and protects primary', () => {
    const base = ensurePrimaryPerson(undefined, {
      assessorName: 'Nurmala',
      assessorNim: '2305101',
      scores: { '1': 3 },
      itemNotes: {},
      signatureDataUrl: 'data:image/png;base64,P1',
    });
    const dimasId = deriveCollabEntryId('uid-dimas');
    const added = mergeCollaboratorEntry(base, {
      id: dimasId,
      name: 'Dimas',
      roleLabel: '2305118',
      entryMode: 'rubric',
      scores: { '1': 4 },
      itemNotes: {},
      signatureDataUrl: 'data:image/png;base64,P2',
    });
    assert.equal(added.updatedExisting, false);
    assert.equal(added.nextList.length, 2);
    assert.equal(added.nextList[0].name, 'Nurmala');
    assert.equal(added.nextList[1].name, 'Dimas');

    const updated = mergeCollaboratorEntry(added.nextList, {
      id: dimasId,
      name: 'Dimas Zakayev',
      roleLabel: '2305118',
      entryMode: 'rubric',
      scores: { '1': 3 },
      itemNotes: {},
      signatureDataUrl: 'data:image/png;base64,P2B',
    });
    assert.equal(updated.updatedExisting, true);
    assert.equal(updated.nextList.length, 2);
    assert.equal(updated.nextList[1].name, 'Dimas Zakayev');
    assert.equal(updated.nextList[0].signatureDataUrl, 'data:image/png;base64,P1');

    assert.throws(
      () =>
        mergeCollaboratorEntry(updated.nextList, {
          id: 'primary',
          name: 'Attacker',
          entryMode: 'rubric',
          scores: {},
          itemNotes: {},
        }),
      /CANNOT_OVERWRITE_PRIMARY/,
    );

    const fullList = Array.from({ length: MAX_COLLAB_SUPERVISORS }, (_, idx) => ({
      id: idx === 0 ? 'primary' : `p-${idx}`,
      name: `Pengawas ${idx + 1}`,
      entryMode: 'rubric' as const,
      scores: {},
      itemNotes: {},
    }));
    assert.throws(
      () =>
        mergeCollaboratorEntry(fullList, {
          id: 'collab-overflow',
          name: 'Extra',
          entryMode: 'rubric',
          scores: {},
          itemNotes: {},
        }),
      /MAX_SUPERVISORS_REACHED/,
    );
  });
});
