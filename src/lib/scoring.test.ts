import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateRubricScore,
  evaluateSafeExpression,
  resolveGrade,
  validateRubricDraft,
} from './scoring.ts';
import type { Rubric } from './types.ts';

const baseThresholds = [
  { label: 'Sangat Baik', letter: 'A', minScore: 85, tone: 'emerald' as const },
  { label: 'Baik', letter: 'B', minScore: 75, tone: 'sky' as const },
  { label: 'Cukup', letter: 'C', minScore: 60, tone: 'amber' as const },
  { label: 'Perlu Pembinaan', letter: 'D', minScore: 0, tone: 'rose' as const },
];

test('weighted_component calculates exact normalized component weights', () => {
  const rubric: Pick<
    Rubric,
    'formulaType' | 'customFormula' | 'scaleMax' | 'passingScore' | 'gradeThresholds' | 'components'
  > = {
    formulaType: 'weighted_component',
    customFormula: null,
    scaleMax: 100,
    passingScore: 70,
    gradeThresholds: baseThresholds,
    components: [
      {
        code: 'K1',
        title: 'Persiapan',
        description: '',
        weight: 40,
        sortOrder: 0,
        items: [
          { id: 1, code: '1.1', indicator: 'Proposal', guidance: '', inputType: 'scale_1_4', minScore: 0, maxScore: 4, weight: 1, isRequired: true, sortOrder: 0 },
          { id: 2, code: '1.2', indicator: 'Rundown', guidance: '', inputType: 'scale_1_4', minScore: 0, maxScore: 4, weight: 1, isRequired: true, sortOrder: 1 },
        ],
      },
      {
        code: 'K2',
        title: 'Pelaksanaan',
        description: '',
        weight: 60,
        sortOrder: 1,
        items: [
          { id: 3, code: '2.1', indicator: 'Ketepatan Waktu', guidance: '', inputType: 'scale_1_4', minScore: 0, maxScore: 4, weight: 1, isRequired: true, sortOrder: 0 },
        ],
      },
    ],
  };

  // K1: (4 + 2) / 8 = 75% * 40% = 30
  // K2: 4 / 4 = 100% * 60% = 60
  // Total = 90 (A - Sangat Baik)
  const result = calculateRubricScore(rubric, { '1': 4, '2': 2, '3': 4 });
  assert.equal(result.finalScore, 90);
  assert.equal(result.gradeLetter, 'A');
  assert.equal(result.passed, true);
  assert.equal(result.answeredItems, 3);
  assert.equal(result.requiredMissing.length, 0);
});

test('sum_max computes accumulation divided by max score', () => {
  const result = calculateRubricScore(
    {
      formulaType: 'sum_max',
      customFormula: null,
      scaleMax: 100,
      passingScore: 70,
      gradeThresholds: baseThresholds,
      components: [
        {
          code: 'K1',
          title: 'Administrasi',
          description: '',
          weight: 100,
          sortOrder: 0,
          items: [
            { id: 10, code: '1.1', indicator: 'Surat', guidance: '', inputType: 'numeric', minScore: 0, maxScore: 50, weight: 1, isRequired: true, sortOrder: 0 },
            { id: 11, code: '1.2', indicator: 'LPJ', guidance: '', inputType: 'numeric', minScore: 0, maxScore: 150, weight: 1, isRequired: true, sortOrder: 1 },
          ],
        },
      ],
    },
    { '10': 40, '11': 110 },
  );

  // (40 + 110) / 200 * 100 = 75
  assert.equal(result.rawScore, 150);
  assert.equal(result.maxPossibleScore, 200);
  assert.equal(result.finalScore, 75);
  assert.equal(result.gradeLetter, 'B');
});

test('weighted_item sums directly when item weights match scaleMax', () => {
  const result = calculateRubricScore(
    {
      formulaType: 'weighted_item',
      customFormula: null,
      scaleMax: 100,
      passingScore: 70,
      gradeThresholds: baseThresholds,
      components: [
        {
          code: 'K1',
          title: 'Kedisiplinan',
          description: '',
          weight: 100,
          sortOrder: 0,
          items: [
            { id: 20, code: '1.1', indicator: 'Hadir', guidance: '', inputType: 'scale_1_5', minScore: 0, maxScore: 5, weight: 60, isRequired: true, sortOrder: 0 },
            { id: 21, code: '1.2', indicator: 'Etika', guidance: '', inputType: 'scale_1_5', minScore: 0, maxScore: 5, weight: 40, isRequired: true, sortOrder: 1 },
          ],
        },
      ],
    },
    { '20': 4, '21': 5 },
  );

  // (4/5 * 60) + (5/5 * 40) = 48 + 40 = 88
  assert.equal(result.finalScore, 88);
  assert.equal(result.gradeLetter, 'A');
});

test('safe custom expression parser evaluates valid formulas and rejects invalid ones', () => {
  const ok = evaluateSafeExpression('(k1 * 0.35) + (k2 * 0.65)', { k1: 80, k2: 90 });
  assert.equal(ok.error, undefined);
  assert.equal(ok.value, 86.5);

  const divZero = evaluateSafeExpression('k1 / 0', { k1: 50 });
  assert.ok(divZero.error);

  const unknownVar = evaluateSafeExpression('k1 + alert', { k1: 50 });
  assert.ok(unknownVar.error);

  const invalidChar = evaluateSafeExpression('k1; process.exit()', { k1: 50 });
  assert.ok(invalidChar.error);
});

test('requiredMissing tracks unanswered required items accurately', () => {
  const result = calculateRubricScore(
    {
      formulaType: 'simple_average',
      customFormula: null,
      scaleMax: 100,
      passingScore: 60,
      gradeThresholds: baseThresholds,
      components: [
        {
          code: 'K1',
          title: 'Umum',
          description: '',
          weight: 100,
          sortOrder: 0,
          items: [
            { id: 1, code: '1.1', indicator: 'Wajib 1', guidance: '', inputType: 'scale_1_4', minScore: 0, maxScore: 4, weight: 1, isRequired: true, sortOrder: 0 },
            { id: 2, code: '1.2', indicator: 'Opsional', guidance: '', inputType: 'scale_1_4', minScore: 0, maxScore: 4, weight: 1, isRequired: false, sortOrder: 1 },
          ],
        },
      ],
    },
    {},
  );

  assert.deepEqual(result.requiredMissing, ['1.1']);
  assert.equal(result.gradeLetter, 'D');
  assert.equal(result.passed, false);
});

test('resolveGrade maps edge scores accurately', () => {
  assert.equal(resolveGrade(85, baseThresholds).letter, 'A');
  assert.equal(resolveGrade(84.99, baseThresholds).letter, 'B');
  assert.equal(resolveGrade(60, baseThresholds).letter, 'C');
  assert.equal(resolveGrade(10, baseThresholds).letter, 'D');
});

test('validateRubricDraft flags missing fields and invalid custom formula', () => {
  const errs = validateRubricDraft({
    code: '',
    title: '',
    formulaType: 'custom_expression',
    customFormula: 'k1 + unknown_var',
    components: [{ code: 'K1', title: 'Komp 1', weight: 100, items: [] }],
  });
  assert.ok(errs.length >= 4);
});
