import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateEvaluatedPeopleSummary,
  calculateRubricScore,
  calculateSupervisorAverages,
  evaluateSafeExpression,
  resolveGrade,
  validateRubricDraft,
} from './scoring.ts';
import { formatGradeLegendLines } from './pdfExport.ts';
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

test('strict PDF grade thresholds classify exact boundary scores to lower tier', () => {
  const pdfThresholds = [
    { letter: 'A', label: 'Sangat Baik', minScore: 80, exclusiveMin: true, tone: 'emerald' as const },
    { letter: 'B', label: 'Baik', minScore: 70, exclusiveMin: true, tone: 'sky' as const },
    { letter: 'C', label: 'Cukup', minScore: 60, exclusiveMin: true, tone: 'amber' as const },
    { letter: 'D', label: 'Kurang', minScore: 50, exclusiveMin: true, tone: 'rose' as const },
    { letter: 'E', label: 'Sangat Kurang', minScore: 0, tone: 'rose' as const },
  ];

  assert.equal(resolveGrade(100, pdfThresholds).letter, 'A');
  assert.equal(resolveGrade(80.01, pdfThresholds).letter, 'A');
  assert.equal(resolveGrade(80, pdfThresholds).letter, 'B');
  assert.equal(resolveGrade(70.01, pdfThresholds).letter, 'B');
  assert.equal(resolveGrade(70, pdfThresholds).letter, 'C');
  assert.equal(resolveGrade(60.01, pdfThresholds).letter, 'C');
  assert.equal(resolveGrade(60, pdfThresholds).letter, 'D');
  assert.equal(resolveGrade(50.01, pdfThresholds).letter, 'D');
  assert.equal(resolveGrade(50, pdfThresholds).letter, 'E');
  assert.equal(resolveGrade(0, pdfThresholds).letter, 'E');

  const lines = formatGradeLegendLines(pdfThresholds, 100);
  assert.deepEqual(lines, [
    'A: 80 < N <= 100 (Sangat Baik)',
    'B: 70 < N <= 80 (Baik)',
    'C: 60 < N <= 70 (Cukup)',
    'D: 50 < N <= 60 (Kurang)',
    'E: N <= 50 (Sangat Kurang)',
  ]);
});

test('calculateSupervisorAverages computes multi-supervisor Nilai Akhir with strict PDF grades', () => {
  const pdfThresholds = [
    { letter: 'A', label: 'Sangat Baik', minScore: 80, exclusiveMin: true, tone: 'emerald' as const },
    { letter: 'B', label: 'Baik', minScore: 70, exclusiveMin: true, tone: 'sky' as const },
    { letter: 'C', label: 'Cukup', minScore: 60, exclusiveMin: true, tone: 'amber' as const },
    { letter: 'D', label: 'Kurang', minScore: 50, exclusiveMin: true, tone: 'rose' as const },
    { letter: 'E', label: 'Sangat Kurang', minScore: 0, tone: 'rose' as const },
  ];

  const recaps = calculateSupervisorAverages([
    {
      id: 1,
      submissionCode: 'LAP-1',
      rubricId: 10,
      rubricCode: 'OPREC-ACARA',
      rubricTitle: 'Divisi Acara',
      committeeName: 'Open Recruitment x Open House',
      assessorName: 'Nadia',
      assessmentDate: '2026-12-22',
      finalScore: 80,
      scaleMax: 100,
      passingScore: 70,
      gradeThresholds: pdfThresholds,
      gradeLetter: 'B',
      gradeLabel: 'Baik',
      canOpen: true,
    },
    {
      id: 2,
      submissionCode: 'LAP-2',
      rubricId: 10,
      rubricCode: 'OPREC-ACARA',
      rubricTitle: 'Divisi Acara',
      committeeName: 'open recruitment x open house',
      assessorName: 'Raka',
      assessmentDate: '2026-12-22',
      finalScore: 90,
      scaleMax: 100,
      passingScore: 70,
      gradeThresholds: pdfThresholds,
      gradeLetter: 'A',
      gradeLabel: 'Sangat Baik',
      canOpen: false,
    },
    {
      id: 3,
      submissionCode: 'LAP-3',
      rubricId: 11,
      rubricCode: 'OPREC-KONS',
      rubricTitle: 'Divisi Konsumsi',
      committeeName: 'Open Recruitment x Open House',
      assessorName: 'Siti',
      assessmentDate: '2026-12-22',
      finalScore: 80,
      scaleMax: 100,
      passingScore: 70,
      gradeThresholds: pdfThresholds,
      gradeLetter: 'B',
      gradeLabel: 'Baik',
      canOpen: true,
    },
  ]);

  assert.equal(recaps.length, 2);

  const acara = recaps.find((r) => r.rubricCode === 'OPREC-ACARA')!;
  assert.equal(acara.supervisorCount, 2);
  assert.equal(acara.sumScores, 170);
  assert.equal(acara.averageScore, 85);
  assert.equal(acara.gradeLetter, 'A');
  assert.equal(acara.formulaText, '(80 + 90) ÷ 2 = 85');

  const kons = recaps.find((r) => r.rubricCode === 'OPREC-KONS')!;
  assert.equal(kons.supervisorCount, 1);
  assert.equal(kons.averageScore, 80);
  // Exact 80 must be B under strict PDF rules
  assert.equal(kons.gradeLetter, 'B');
  assert.equal(kons.formulaText, '80 ÷ 1 = 80');
});

test('calculateEvaluatedPeopleSummary scores each added person and computes average', () => {
  const pdfThresholds = [
    { letter: 'A', label: 'Sangat Baik', minScore: 80, exclusiveMin: true, tone: 'emerald' as const },
    { letter: 'B', label: 'Baik', minScore: 70, exclusiveMin: true, tone: 'sky' as const },
    { letter: 'C', label: 'Cukup', minScore: 60, exclusiveMin: true, tone: 'amber' as const },
    { letter: 'D', label: 'Kurang', minScore: 50, exclusiveMin: true, tone: 'rose' as const },
    { letter: 'E', label: 'Sangat Kurang', minScore: 0, tone: 'rose' as const },
  ];

  const rubric = {
    formulaType: 'sum_max' as const,
    customFormula: null,
    scaleMax: 100,
    passingScore: 70,
    gradeThresholds: pdfThresholds,
    components: [
      {
        code: 'K1',
        title: 'Divisi Acara',
        description: '',
        weight: 100,
        sortOrder: 0,
        items: [
          { id: 1, code: '1', indicator: 'A', guidance: '', inputType: 'scale_1_4' as const, minScore: 1, maxScore: 4, weight: 1, isRequired: true, sortOrder: 0 },
          { id: 2, code: '2', indicator: 'B', guidance: '', inputType: 'scale_1_4' as const, minScore: 1, maxScore: 4, weight: 1, isRequired: true, sortOrder: 1 },
          { id: 3, code: '3', indicator: 'C', guidance: '', inputType: 'scale_1_4' as const, minScore: 1, maxScore: 4, weight: 1, isRequired: true, sortOrder: 2 },
          { id: 4, code: '4', indicator: 'D', guidance: '', inputType: 'scale_1_4' as const, minScore: 1, maxScore: 4, weight: 1, isRequired: true, sortOrder: 3 },
          { id: 5, code: '5', indicator: 'E', guidance: '', inputType: 'scale_1_4' as const, minScore: 1, maxScore: 4, weight: 1, isRequired: true, sortOrder: 4 },
        ],
      },
    ],
  };

  // Person 1: 16/20 = 80 (strict B)
  // Person 2: 18/20 = 90 (strict A)
  // Combined average = (80 + 90) / 2 = 85 (strict A)
  const summary = calculateEvaluatedPeopleSummary(rubric, [
    { id: 'p1', name: 'Budi', roleLabel: 'MC', scores: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 3 }, itemNotes: {} },
    { id: 'p2', name: 'Siti', roleLabel: 'Operator', scores: { '1': 4, '2': 4, '3': 4, '4': 3, '5': 3 }, itemNotes: {} },
  ]);

  assert.equal(summary.personCount, 2);
  assert.equal(summary.peopleResults[0].finalScore, 80);
  assert.equal(summary.peopleResults[0].gradeLetter, 'B');
  assert.equal(summary.peopleResults[1].finalScore, 90);
  assert.equal(summary.peopleResults[1].gradeLetter, 'A');
  assert.equal(summary.averageScore, 85);
  assert.equal(summary.gradeLetter, 'A');
  assert.equal(summary.formulaSummary, '(80 + 90) ÷ 2 = 85');
  assert.equal(summary.incompletePeople.length, 0);

  // Incomplete person tracked accurately and excluded from live average until scored
  const partial = calculateEvaluatedPeopleSummary(rubric, [
    { id: 'p1', name: 'Nadia', scores: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 3 }, itemNotes: {} },
    { id: 'p2', name: 'Raka', scores: {}, itemNotes: {} },
  ]);
  assert.equal(partial.incompletePeople.length, 1);
  assert.equal(partial.incompletePeople[0].name, 'Raka');
  assert.equal(partial.incompletePeople[0].missingCount, 5);
  assert.equal(partial.scoredCount, 1);
  assert.equal(partial.averageScore, 80);

  // Mix of rubric-indicator supervisor + direct score supervisor 2 + direct score supervisor 3 (with signatures)
  const mixed = calculateEvaluatedPeopleSummary(rubric, [
    {
      id: 'p1',
      name: 'Nadia',
      entryMode: 'rubric',
      signatureDataUrl: 'data:image/png;base64,SIG1',
      scores: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 3 },
      itemNotes: {},
    }, // 80 (B)
    {
      id: 'p2',
      name: 'Raka',
      entryMode: 'direct',
      directScore: 90,
      signatureDataUrl: 'data:image/png;base64,SIG2',
      scores: {},
      itemNotes: {},
    }, // 90 (A)
    {
      id: 'p3',
      name: 'Dina',
      entryMode: 'direct',
      directScore: 70,
      scores: {},
      itemNotes: {},
    }, // 70 (C)
  ]);
  assert.equal(mixed.personCount, 3);
  assert.equal(mixed.scoredCount, 3);
  assert.equal(mixed.sumScores, 240);
  assert.equal(mixed.averageScore, 80);
  assert.equal(mixed.gradeLetter, 'B'); // exact 80 is B under strict PDF rules
  assert.equal(mixed.formulaSummary, '(80 + 90 + 70) ÷ 3 = 80');
  assert.equal(mixed.incompletePeople.length, 0);
  assert.equal(mixed.peopleResults[0].signatureDataUrl, 'data:image/png;base64,SIG1');
  assert.equal(mixed.peopleResults[1].entryMode, 'direct');
  assert.equal(mixed.peopleResults[1].finalScore, 90);
  assert.equal(mixed.peopleResults[1].gradeLetter, 'A');
  assert.equal(mixed.peopleResults[1].signatureDataUrl, 'data:image/png;base64,SIG2');
  assert.equal(mixed.peopleResults[2].signatureDataUrl, '');

  // Direct score missing or out of range is flagged incomplete
  const invalidDirect = calculateEvaluatedPeopleSummary(rubric, [
    { id: 'p2', name: 'Raka', entryMode: 'direct', directScore: null, scores: {}, itemNotes: {} },
    { id: 'p3', name: 'Dina', entryMode: 'direct', directScore: 120, scores: {}, itemNotes: {} },
  ]);
  assert.equal(invalidDirect.incompletePeople.length, 2);
  assert.equal(invalidDirect.scoredCount, 0);
});
