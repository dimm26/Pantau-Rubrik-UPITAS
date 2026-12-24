import {
  DEFAULT_GRADE_THRESHOLDS,
  type ComponentResult,
  type EvaluatedPersonInput,
  type EvaluatedPersonResult,
  type GradeThreshold,
  type GradeTone,
  type Rubric,
  type RubricComponent,
  type RubricItem,
  type ScoringResult,
  type SupervisorRecap,
  type SupervisorRecapEntry,
} from './types.js';

/**
 * Generates a consistent lookup key for an item score map.
 * Uses database ID if present, otherwise item code (fallback).
 */
export function getItemScoreKey(item: Pick<RubricItem, 'id' | 'code'>): string {
  return item.id !== undefined && item.id !== null ? String(item.id) : item.code;
}

/**
 * Returns the score value for an item from a score dictionary, checking both
 * numeric id string and code fallback for snapshot compatibility.
 */
export function getItemScoreValue(
  item: Pick<RubricItem, 'id' | 'code'>,
  scores: Record<string, number | string | null | undefined>,
): number | null {
  const byId = item.id !== undefined && item.id !== null ? scores[String(item.id)] : undefined;
  const raw = byId !== undefined ? byId : scores[item.code];
  if (raw === undefined || raw === null || raw === '') {
    return null;
  }
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function clamp(n: number, min: number, max: number): number {
  if (n < min) return min;
  if (n > max) return max;
  return n;
}

/**
 * Safe recursive-descent arithmetic expression parser.
 * Supports: numbers, decimals, +, -, *, /, parentheses, unary minus/plus,
 * and named lowercase/underscore variables. Zero eval / Function usage.
 */
export function evaluateSafeExpression(
  expression: string,
  variables: Record<string, number>,
): { value: number; error?: string } {
  const cleaned = expression.trim();
  if (!cleaned) {
    return { value: 0, error: 'Rumus kustom masih kosong.' };
  }

  type Token =
    | { type: 'num'; value: number }
    | { type: 'ident'; value: string }
    | { type: 'op'; value: string }
    | { type: 'paren'; value: '(' | ')' };

  const tokens: Token[] = [];
  let i = 0;

  while (i < cleaned.length) {
    const ch = cleaned[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ type: 'paren', value: ch });
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let buf = '';
      let dotCount = 0;
      while (i < cleaned.length && /[0-9.]/.test(cleaned[i])) {
        if (cleaned[i] === '.') dotCount++;
        buf += cleaned[i];
        i++;
      }
      if (dotCount > 1 || buf === '.') {
        return { value: 0, error: `Angka tidak valid di rumus: "${buf}"` };
      }
      tokens.push({ type: 'num', value: Number(buf) });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let buf = '';
      while (i < cleaned.length && /[a-zA-Z0-9_]/.test(cleaned[i])) {
        buf += cleaned[i];
        i++;
      }
      tokens.push({ type: 'ident', value: buf.toLowerCase() });
      continue;
    }
    return { value: 0, error: `Karakter tidak dikenali di rumus: "${ch}"` };
  }

  let pos = 0;

  function peek(): Token | undefined {
    return tokens[pos];
  }

  function consume(): Token | undefined {
    return tokens[pos++];
  }

  function parseExpression(): number {
    let left = parseTerm();
    while (true) {
      const tok = peek();
      if (tok && tok.type === 'op' && (tok.value === '+' || tok.value === '-')) {
        consume();
        const right = parseTerm();
        left = tok.value === '+' ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  }

  function parseTerm(): number {
    let left = parseUnary();
    while (true) {
      const tok = peek();
      if (tok && tok.type === 'op' && (tok.value === '*' || tok.value === '/')) {
        consume();
        const right = parseUnary();
        if (tok.value === '/') {
          if (right === 0) {
            throw new Error('Pembagian dengan nol pada rumus kustom.');
          }
          left = left / right;
        } else {
          left = left * right;
        }
      } else {
        break;
      }
    }
    return left;
  }

  function parseUnary(): number {
    const tok = peek();
    if (tok && tok.type === 'op' && tok.value === '-') {
      consume();
      return -parseUnary();
    }
    if (tok && tok.type === 'op' && tok.value === '+') {
      consume();
      return parseUnary();
    }
    return parsePrimary();
  }

  function parsePrimary(): number {
    const tok = consume();
    if (!tok) {
      throw new Error('Rumus kustom tidak lengkap.');
    }
    if (tok.type === 'num') {
      return tok.value;
    }
    if (tok.type === 'ident') {
      if (!(tok.value in variables)) {
        throw new Error(`Variabel "${tok.value}" tidak dikenal dalam rumus.`);
      }
      return variables[tok.value];
    }
    if (tok.type === 'paren' && tok.value === '(') {
      const val = parseExpression();
      const close = consume();
      if (!close || close.type !== 'paren' || close.value !== ')') {
        throw new Error('Tanda kurung tutup ")" tidak ditemukan.');
      }
      return val;
    }
    throw new Error('Susunan rumus kustom tidak valid.');
  }

  try {
    const result = parseExpression();
    if (pos < tokens.length) {
      return { value: 0, error: 'Terdapat operator atau angka berlebih pada rumus kustom.' };
    }
    if (!Number.isFinite(result)) {
      return { value: 0, error: 'Hasil rumus kustom tidak berupa angka valid.' };
    }
    return { value: result };
  } catch (err) {
    return {
      value: 0,
      error: err instanceof Error ? err.message : 'Rumus kustom gagal dihitung.',
    };
  }
}

export function resolveGrade(
  score: number,
  thresholds: GradeThreshold[] | undefined,
): GradeThreshold {
  const list =
    thresholds && thresholds.length > 0
      ? [...thresholds].sort((a, b) => b.minScore - a.minScore)
      : [...DEFAULT_GRADE_THRESHOLDS].sort((a, b) => b.minScore - a.minScore);

  for (const tier of list) {
    const matched = tier.exclusiveMin ? score > tier.minScore : score >= tier.minScore;
    if (matched) {
      return tier;
    }
  }
  return list[list.length - 1];
}

export function calculateRubricScore(
  rubric: Pick<
    Rubric,
    'formulaType' | 'customFormula' | 'scaleMax' | 'passingScore' | 'gradeThresholds' | 'components'
  >,
  scores: Record<string, number | string | null | undefined>,
): ScoringResult {
  const scaleMax = rubric.scaleMax > 0 ? rubric.scaleMax : 100;
  const components: RubricComponent[] = rubric.components ?? [];

  let totalItems = 0;
  let answeredItems = 0;
  let globalRaw = 0;
  let globalMax = 0;
  let normalizedItemSum = 0;
  let totalItemWeight = 0;
  let weightedItemSum = 0;
  const requiredMissing: string[] = [];

  const totalComponentWeight = components.reduce((acc, c) => acc + Math.max(0, c.weight || 0), 0);

  const componentResults: ComponentResult[] = components.map((comp) => {
    const items = comp.items ?? [];
    let compRaw = 0;
    let compMax = 0;
    let compAnswered = 0;
    let compNormWeightedSum = 0;
    let compItemWeightSum = 0;

    for (const item of items) {
      totalItems++;
      const maxScore = item.maxScore > 0 ? item.maxScore : 1;
      const minScore = Number.isFinite(item.minScore) ? item.minScore : 0;
      const itemWeight = item.weight > 0 ? item.weight : 1;
      compMax += maxScore;
      globalMax += maxScore;
      totalItemWeight += itemWeight;

      const entered = getItemScoreValue(item, scores);
      if (entered === null) {
        if (item.isRequired) {
          requiredMissing.push(item.code || item.indicator);
        }
        continue;
      }

      const clamped = clamp(entered, minScore, maxScore);
      answeredItems++;
      compAnswered++;
      compRaw += clamped;
      globalRaw += clamped;

      const ratio = maxScore > 0 ? clamped / maxScore : 0;
      normalizedItemSum += ratio * scaleMax;
      compNormWeightedSum += ratio * itemWeight;
      compItemWeightSum += itemWeight;
      weightedItemSum += ratio * itemWeight;
    }

    let compNormalized = 0;
    if (compMax > 0 && items.length > 0) {
      if (rubric.formulaType === 'weighted_item' && compItemWeightSum > 0) {
        compNormalized = (compNormWeightedSum / compItemWeightSum) * scaleMax;
      } else {
        compNormalized = (compRaw / compMax) * scaleMax;
      }
    }

    const effectiveWeight =
      totalComponentWeight > 0
        ? (Math.max(0, comp.weight || 0) / totalComponentWeight) * 100
        : components.length > 0
          ? 100 / components.length
          : 0;

    const weightedContribution = (compNormalized * effectiveWeight) / 100;

    return {
      componentCode: comp.code,
      componentTitle: comp.title,
      weight: round2(comp.weight || 0),
      rawTotal: round2(compRaw),
      maxTotal: round2(compMax),
      normalizedScore: round2(compNormalized),
      weightedContribution: round2(weightedContribution),
      answeredCount: compAnswered,
      totalCount: items.length,
    };
  });

  let finalScore = 0;
  let formulaSummary = '';
  let formulaError: string | undefined;

  const weightedCompTotal = componentResults.reduce((acc, c) => acc + c.weightedContribution, 0);
  const simpleAverageScore = totalItems > 0 ? normalizedItemSum / totalItems : 0;
  const sumMaxScore = globalMax > 0 ? (globalRaw / globalMax) * scaleMax : 0;
  const weightedItemScore =
    totalItemWeight > 0 ? (weightedItemSum / totalItemWeight) * scaleMax : 0;

  switch (rubric.formulaType) {
    case 'weighted_component': {
      finalScore = weightedCompTotal;
      formulaSummary = `Σ (Nilai Komponen × Bobot%) = ${round2(finalScore)}`;
      break;
    }
    case 'weighted_item': {
      // If item weights naturally sum to scaleMax (e.g., 100), use direct sum,
      // otherwise normalize across totalItemWeight.
      const weightsMatchScale = Math.abs(totalItemWeight - scaleMax) < 0.01;
      finalScore = weightsMatchScale ? weightedItemSum : weightedItemScore;
      formulaSummary = weightsMatchScale
        ? `Σ ((Skor ÷ Skor Maks) × Bobot Butir) = ${round2(finalScore)}`
        : `Σ ((Skor ÷ Skor Maks) × Bobot) ÷ ${round2(totalItemWeight)} × ${scaleMax} = ${round2(finalScore)}`;
      break;
    }
    case 'sum_max': {
      finalScore = sumMaxScore;
      formulaSummary = `(${round2(globalRaw)} ÷ ${round2(globalMax)}) × ${scaleMax} = ${round2(finalScore)}`;
      break;
    }
    case 'simple_average': {
      finalScore = simpleAverageScore;
      formulaSummary = `Rata-rata ${totalItems} butir (skala ${scaleMax}) = ${round2(finalScore)}`;
      break;
    }
    case 'custom_expression': {
      const vars: Record<string, number> = {
        total_skor: globalRaw,
        skor_maksimal: globalMax,
        rata_rata: simpleAverageScore,
        skor_terbobot: weightedCompTotal,
        jumlah_butir: totalItems,
        jumlah_terisi: answeredItems,
        skala_maks: scaleMax,
      };
      for (const comp of componentResults) {
        const key = comp.componentCode.toLowerCase().replace(/[^a-z0-9_]/g, '_');
        if (key) {
          vars[key] = comp.normalizedScore;
          vars[`${key}_raw`] = comp.rawTotal;
          vars[`${key}_bobot`] = comp.weight;
        }
      }
      const evaluated = evaluateSafeExpression(rubric.customFormula ?? '', vars);
      if (evaluated.error) {
        formulaError = evaluated.error;
        finalScore = 0;
        formulaSummary = `Rumus belum valid: ${evaluated.error}`;
      } else {
        finalScore = clamp(evaluated.value, 0, scaleMax * 1.5);
        formulaSummary = `Rumus: ${rubric.customFormula} = ${round2(finalScore)}`;
      }
      break;
    }
  }

  const roundedFinal = round2(finalScore);
  const percentage = round2(scaleMax > 0 ? clamp((roundedFinal / scaleMax) * 100, 0, 100) : 0);
  const grade = resolveGrade(roundedFinal, rubric.gradeThresholds);
  const passed = roundedFinal >= (rubric.passingScore ?? 70);

  return {
    componentResults,
    rawScore: round2(globalRaw),
    maxPossibleScore: round2(globalMax),
    finalScore: roundedFinal,
    percentage,
    answeredItems,
    totalItems,
    requiredMissing,
    gradeLabel: grade.label,
    gradeLetter: grade.letter,
    gradeTone: grade.tone,
    passed,
    formulaSummary,
    formulaError,
  };
}

export function validateRubricDraft(draft: {
  code: string;
  title: string;
  formulaType: string;
  customFormula?: string;
  components: Array<{
    code: string;
    title: string;
    weight: number;
    items: Array<{
      code: string;
      indicator: string;
      minScore: number;
      maxScore: number;
      weight: number;
    }>;
  }>;
}): string[] {
  const errors: string[] = [];
  if (!draft.code.trim()) errors.push('Kode rubrik wajib diisi.');
  if (!draft.title.trim()) errors.push('Nama rubrik wajib diisi.');
  if (!draft.components.length) errors.push('Minimal harus ada 1 komponen penilaian.');

  draft.components.forEach((comp, cIdx) => {
    if (!comp.title.trim()) {
      errors.push(`Judul komponen #${cIdx + 1} wajib diisi.`);
    }
    if (!comp.items.length) {
      errors.push(`Komponen "${comp.title || cIdx + 1}" minimal memiliki 1 butir penilaian.`);
    }
    comp.items.forEach((item, iIdx) => {
      if (!item.indicator.trim()) {
        errors.push(`Indikator butir #${iIdx + 1} di komponen "${comp.title || cIdx + 1}" wajib diisi.`);
      }
      if (item.maxScore <= item.minScore) {
        errors.push(`Skor maksimum butir "${item.code || item.indicator}" harus lebih besar dari skor minimum.`);
      }
    });
  });

  if (draft.formulaType === 'weighted_component') {
    const sumW = draft.components.reduce((acc, c) => acc + (Number(c.weight) || 0), 0);
    if (sumW <= 0) {
      errors.push('Total bobot komponen harus lebih dari 0%.');
    }
  }

  if (draft.formulaType === 'custom_expression') {
    const sampleVars: Record<string, number> = {
      total_skor: 80,
      skor_maksimal: 100,
      rata_rata: 80,
      skor_terbobot: 80,
      jumlah_butir: 1,
      jumlah_terisi: 1,
      skala_maks: 100,
    };
    for (const comp of draft.components) {
      const key = comp.code.toLowerCase().replace(/[^a-z0-9_]/g, '_');
      if (key) {
        sampleVars[key] = 80;
        sampleVars[`${key}_raw`] = 80;
        sampleVars[`${key}_bobot`] = comp.weight || 0;
      }
    }
    const testEval = evaluateSafeExpression(draft.customFormula ?? '', sampleVars);
    if (testEval.error) {
      errors.push(`Rumus kustom tidak valid: ${testEval.error}`);
    }
  }

  return errors;
}

export function formatScore(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, '');
}

export function formatDateId(isoDate: string): string {
  if (!isoDate) return '-';
  const parsed = new Date(isoDate.length === 10 ? `${isoDate}T00:00:00` : isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function buildSubmissionCode(dateStr: string, seq: number): string {
  const cleanDate = (dateStr || new Date().toISOString().slice(0, 10)).replace(/[^0-9]/g, '').slice(0, 8);
  return `LAP-${cleanDate}-${String(seq).padStart(4, '0')}`;
}

export interface SupervisorSubmissionInput {
  id: number;
  submissionCode: string;
  rubricId: number;
  rubricCode: string;
  rubricTitle: string;
  committeeName: string;
  assessorName: string;
  assessmentDate: string;
  finalScore: number;
  scaleMax: number;
  passingScore: number;
  gradeThresholds: GradeThreshold[];
  gradeLetter: string;
  gradeLabel: string;
  canOpen: boolean;
}

/**
 * Computes multi-supervisor average final scores ("Nilai Akhir = Σ Nilai ÷ Σ Pengawas")
 * grouped by rubricId and normalized committeeName (case-insensitive).
 */
export function calculateSupervisorAverages(
  rows: SupervisorSubmissionInput[],
): SupervisorRecap[] {
  const groups = new Map<
    string,
    {
      rubricId: number;
      rubricCode: string;
      rubricTitle: string;
      committeeName: string;
      scaleMax: number;
      passingScore: number;
      gradeThresholds: GradeThreshold[];
      entries: SupervisorRecapEntry[];
    }
  >();

  for (const row of rows) {
    const committeeDisplay = row.committeeName.trim() || 'Umum';
    const key = `${row.rubricId}::${committeeDisplay.toLowerCase()}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        rubricId: row.rubricId,
        rubricCode: row.rubricCode,
        rubricTitle: row.rubricTitle,
        committeeName: committeeDisplay,
        scaleMax: row.scaleMax > 0 ? row.scaleMax : 100,
        passingScore: Number.isFinite(row.passingScore) ? row.passingScore : 70,
        gradeThresholds: row.gradeThresholds,
        entries: [],
      };
      groups.set(key, group);
    }
    group.entries.push({
      submissionId: row.id,
      submissionCode: row.submissionCode,
      assessorName: row.assessorName,
      assessmentDate: row.assessmentDate,
      finalScore: round2(row.finalScore),
      gradeLetter: row.gradeLetter,
      gradeLabel: row.gradeLabel,
      canOpen: row.canOpen,
    });
  }

  const results: SupervisorRecap[] = [];
  for (const group of groups.values()) {
    const supervisorCount = group.entries.length;
    if (supervisorCount === 0) continue;
    const sumScores = round2(group.entries.reduce((acc, e) => acc + e.finalScore, 0));
    const averageScore = round2(sumScores / supervisorCount);
    const grade = resolveGrade(averageScore, group.gradeThresholds);
    const passed = averageScore >= group.passingScore;
    const terms = group.entries.map((e) => formatScore(e.finalScore)).join(' + ');
    const formulaText =
      supervisorCount > 1
        ? `(${terms}) ÷ ${supervisorCount} = ${formatScore(averageScore)}`
        : `${terms} ÷ 1 = ${formatScore(averageScore)}`;

    results.push({
      rubricId: group.rubricId,
      rubricCode: group.rubricCode,
      rubricTitle: group.rubricTitle,
      committeeName: group.committeeName,
      scaleMax: group.scaleMax,
      passingScore: group.passingScore,
      gradeThresholds: group.gradeThresholds,
      supervisorCount,
      sumScores,
      averageScore,
      gradeLetter: grade.letter,
      gradeLabel: grade.label,
      gradeTone: grade.tone,
      passed,
      formulaText,
      entries: group.entries,
    });
  }

  return results.sort((a, b) => a.rubricCode.localeCompare(b.rubricCode) || a.committeeName.localeCompare(b.committeeName));
}

export interface EvaluatedPeopleSummary {
  peopleResults: EvaluatedPersonResult[];
  personCount: number;
  scoredCount: number;
  sumScores: number;
  averageRawScore: number;
  maxPossibleScore: number;
  averageScore: number;
  gradeLetter: string;
  gradeLabel: string;
  gradeTone: GradeTone;
  passed: boolean;
  formulaSummary: string;
  totalAnsweredItems: number;
  totalExpectedItems: number;
  incompletePeople: Array<{ id: string; name: string; missingCount: number; missingCodes: string[] }>;
  formulaError?: string;
}

/**
 * Scores each manually added supervisor/evaluator (either by filling rubric indicators
 * or entering a direct final score) and computes Nilai Akhir = Σ Nilai ÷ Σ Pengawas.
 */
export function calculateEvaluatedPeopleSummary(
  rubric: Pick<
    Rubric,
    'formulaType' | 'customFormula' | 'scaleMax' | 'passingScore' | 'gradeThresholds' | 'components'
  >,
  people: EvaluatedPersonInput[],
): EvaluatedPeopleSummary {
  const scaleMax = rubric.scaleMax > 0 ? rubric.scaleMax : 100;
  const passingScore = rubric.passingScore ?? 70;
  const defaultMaxRaw = rubric.components.reduce(
    (sum, comp) => sum + comp.items.reduce((s, item) => s + (item.maxScore || 0), 0),
    0,
  );

  const peopleResults: EvaluatedPersonResult[] = people.map((person) => {
    const mode: 'rubric' | 'direct' = person.entryMode === 'direct' ? 'direct' : 'rubric';

    if (mode === 'direct') {
      const hasValidNumber =
        typeof person.directScore === 'number' &&
        Number.isFinite(person.directScore) &&
        person.directScore >= 0 &&
        person.directScore <= scaleMax;

      const finalScore = hasValidNumber ? round2(person.directScore as number) : 0;
      const grade = resolveGrade(finalScore, rubric.gradeThresholds);
      return {
        id: person.id,
        name: person.name.trim(),
        roleLabel: (person.roleLabel || '').trim(),
        entryMode: 'direct',
        directScore: hasValidNumber ? finalScore : null,
        signatureDataUrl: person.signatureDataUrl || '',
        scores: person.scores || {},
        itemNotes: person.itemNotes || {},
        componentResults: [],
        rawScore: 0,
        maxPossibleScore: defaultMaxRaw || scaleMax,
        finalScore,
        gradeLetter: grade.letter,
        gradeLabel: grade.label,
        gradeTone: grade.tone,
        passed: finalScore >= passingScore,
        answeredItems: hasValidNumber ? 1 : 0,
        totalItems: 1,
        requiredMissing: hasValidNumber ? [] : ['NILAI'],
        formulaSummary: hasValidNumber
          ? `Nilai langsung: ${formatScore(finalScore)}`
          : `Masukkan nilai antara 0–${formatScore(scaleMax)}`,
      };
    }

    const res = calculateRubricScore(rubric, person.scores);
    return {
      id: person.id,
      name: person.name.trim(),
      roleLabel: (person.roleLabel || '').trim(),
      entryMode: 'rubric',
      directScore: null,
      signatureDataUrl: person.signatureDataUrl || '',
      scores: person.scores,
      itemNotes: person.itemNotes,
      componentResults: res.componentResults,
      rawScore: res.rawScore,
      maxPossibleScore: res.maxPossibleScore,
      finalScore: res.finalScore,
      gradeLetter: res.gradeLetter,
      gradeLabel: res.gradeLabel,
      gradeTone: res.gradeTone,
      passed: res.passed,
      answeredItems: res.answeredItems,
      totalItems: res.totalItems,
      requiredMissing: res.requiredMissing,
      formulaSummary: res.formulaSummary,
      formulaError: res.formulaError,
    };
  });

  const personCount = peopleResults.length;
  const scoredResults = peopleResults.filter((p) => p.answeredItems > 0);
  const scoredCount = scoredResults.length;
  const rubricScoredResults = scoredResults.filter((p) => p.entryMode === 'rubric');
  const maxPossibleScore =
    peopleResults.find((p) => p.entryMode === 'rubric')?.maxPossibleScore ?? defaultMaxRaw ?? 0;

  const sumScores = round2(scoredResults.reduce((acc, p) => acc + p.finalScore, 0));
  const sumRaw = rubricScoredResults.reduce((acc, p) => acc + p.rawScore, 0);
  const averageScore = scoredCount > 0 ? round2(sumScores / scoredCount) : 0;
  const averageRawScore =
    rubricScoredResults.length > 0 ? round2(sumRaw / rubricScoredResults.length) : 0;
  const grade = resolveGrade(averageScore, rubric.gradeThresholds);
  const passed = averageScore >= passingScore;

  const terms = scoredResults.map((p) => formatScore(p.finalScore)).join(' + ');
  const formulaSummary =
    scoredCount > 1
      ? `(${terms}) ÷ ${scoredCount} = ${formatScore(averageScore)}`
      : scoredCount === 1
        ? scoredResults[0].entryMode === 'direct'
          ? `${formatScore(averageScore)} ÷ 1 = ${formatScore(averageScore)}`
          : scoredResults[0].formulaSummary
        : '';

  const totalAnsweredItems = peopleResults.reduce((acc, p) => acc + p.answeredItems, 0);
  const totalExpectedItems = peopleResults.reduce((acc, p) => acc + p.totalItems, 0);
  const incompletePeople = peopleResults
    .filter((p) => p.requiredMissing.length > 0)
    .map((p) => ({
      id: p.id,
      name: p.name || 'Tanpa Nama',
      missingCount: p.requiredMissing.length,
      missingCodes: p.requiredMissing,
    }));
  const formulaError = peopleResults.find((p) => p.formulaError)?.formulaError;

  return {
    peopleResults,
    personCount,
    scoredCount,
    sumScores,
    averageRawScore,
    maxPossibleScore,
    averageScore,
    gradeLetter: grade.letter,
    gradeLabel: grade.label,
    gradeTone: grade.tone,
    passed,
    formulaSummary,
    totalAnsweredItems,
    totalExpectedItems,
    incompletePeople,
    formulaError,
  };
}
