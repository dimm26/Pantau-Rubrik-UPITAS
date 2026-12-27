export type FormulaType =
  | 'weighted_component'
  | 'weighted_item'
  | 'sum_max'
  | 'simple_average'
  | 'custom_expression';

export type ItemInputType = 'numeric' | 'scale_1_4' | 'scale_1_5' | 'checkbox';

export type GradeTone = 'emerald' | 'sky' | 'amber' | 'rose';

export interface GradeThreshold {
  label: string;
  letter: string;
  minScore: number;
  /** When true, uses strict lower bound (N > minScore) instead of inclusive (N >= minScore). */
  exclusiveMin?: boolean;
  tone: GradeTone;
}

export interface RubricItem {
  id?: number;
  clientKey?: string;
  code: string;
  indicator: string;
  guidance: string;
  inputType: ItemInputType;
  minScore: number;
  maxScore: number;
  weight: number;
  isRequired: boolean;
  sortOrder: number;
}

export interface RubricComponent {
  id?: number;
  clientKey?: string;
  code: string;
  title: string;
  description: string;
  weight: number;
  sortOrder: number;
  items: RubricItem[];
}

export interface Rubric {
  id: number;
  code: string;
  title: string;
  description: string;
  category: string;
  formulaType: FormulaType;
  customFormula: string | null;
  scaleMax: number;
  passingScore: number;
  gradeThresholds: GradeThreshold[];
  isActive: boolean;
  components: RubricComponent[];
  createdAt?: string;
  updatedAt?: string;
}

export interface RubricDraft {
  code: string;
  title: string;
  description: string;
  category: string;
  formulaType: FormulaType;
  customFormula: string;
  scaleMax: number;
  passingScore: number;
  gradeThresholds: GradeThreshold[];
  isActive: boolean;
  components: RubricComponent[];
}

export interface ComponentResult {
  componentCode: string;
  componentTitle: string;
  weight: number;
  rawTotal: number;
  maxTotal: number;
  normalizedScore: number; // 0..scaleMax
  weightedContribution: number;
  answeredCount: number;
  totalCount: number;
}

export interface ScoringResult {
  componentResults: ComponentResult[];
  rawScore: number;
  maxPossibleScore: number;
  finalScore: number; // rounded to 2 decimals
  percentage: number; // 0..100
  answeredItems: number;
  totalItems: number;
  requiredMissing: string[];
  gradeLabel: string;
  gradeLetter: string;
  gradeTone: GradeTone;
  passed: boolean;
  formulaSummary: string;
  formulaError?: string;
}

export interface SubmissionAttachment {
  id?: number;
  fileName: string;
  mimeType: string;
  fileSize: number;
  dataBase64: string;
  caption: string;
  createdAt?: string;
}

export interface SubmissionSummary {
  id: number;
  submissionCode: string;
  rubricId: number;
  rubricCode: string;
  rubricTitle: string;
  assessorName: string;
  assessorNim: string;
  assessmentDate: string;
  committeeName: string;
  finalScore: number;
  scaleMax: number;
  gradeLabel: string;
  gradeLetter: string;
  passed: boolean;
  attachmentCount: number;
  supervisorCount?: number;
  createdAt: string;
}

export interface CollabStatus {
  enabled: boolean;
  createdAt: string;
  expiresAt: string;
  expired: boolean;
  entryCount: number;
}

export interface CollabParticipantSummary {
  name: string;
  roleLabel?: string;
  entryMode: 'rubric' | 'direct';
  finalScore: number;
  gradeLetter: string;
  hasSignature: boolean;
  isPrimary: boolean;
  isSelf?: boolean;
}

export interface CollabInviteView {
  submissionCode: string;
  committeeName: string;
  assessmentDate: string;
  primaryAssessorName: string;
  rubric: Rubric;
  participants: CollabParticipantSummary[];
  averageScore: number;
  gradeLetter: string;
  gradeLabel: string;
  expiresAt: string;
  expired: boolean;
  selfEntry?: {
    name: string;
    roleLabel?: string;
    scores: Record<string, number>;
    itemNotes: Record<string, string>;
    signatureDataUrl?: string;
  } | null;
}

export interface SupervisorRecapEntry {
  submissionId: number;
  submissionCode: string;
  assessorName: string;
  assessmentDate: string;
  finalScore: number;
  gradeLetter: string;
  gradeLabel: string;
  canOpen: boolean;
}

export interface SupervisorRecap {
  rubricId: number;
  rubricCode: string;
  rubricTitle: string;
  committeeName: string;
  scaleMax: number;
  passingScore: number;
  gradeThresholds: GradeThreshold[];
  supervisorCount: number;
  sumScores: number;
  averageScore: number;
  gradeLetter: string;
  gradeLabel: string;
  gradeTone: GradeTone;
  passed: boolean;
  formulaText: string;
  entries: SupervisorRecapEntry[];
}

export interface EvaluatedPersonInput {
  id: string;
  name: string;
  roleLabel?: string;
  entryMode?: 'rubric' | 'direct';
  directScore?: number | null;
  signatureDataUrl?: string;
  scores: Record<string, number>;
  itemNotes: Record<string, string>;
}

export interface EvaluatedPersonResult extends EvaluatedPersonInput {
  entryMode: 'rubric' | 'direct';
  componentResults: ComponentResult[];
  rawScore: number;
  maxPossibleScore: number;
  finalScore: number;
  gradeLetter: string;
  gradeLabel: string;
  gradeTone: GradeTone;
  passed: boolean;
  answeredItems: number;
  totalItems: number;
  requiredMissing: string[];
  formulaSummary: string;
  formulaError?: string;
}

export interface SubmissionDetail {
  id: number;
  submissionCode: string;
  rubricId: number;
  rubricSnapshot: Rubric;
  assessorName: string;
  assessorNim: string;
  assessmentDate: string;
  committeeName: string;
  scores: Record<string, number>;
  itemNotes: Record<string, string>;
  componentResults: ComponentResult[];
  rawScore: number;
  finalScore: number;
  gradeLabel: string;
  gradeLetter: string;
  passed: boolean;
  generalNotes: string;
  findings: string;
  recommendations: string;
  signatureDataUrl: string;
  attachments: SubmissionAttachment[];
  evaluatedPeople?: EvaluatedPersonResult[];
  supervisorRecap?: SupervisorRecap | null;
  collabStatus?: CollabStatus | null;
  canManage?: boolean;
  createdAt: string;
}

export interface AuthUserProfile {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  role: 'admin' | 'pengawas';
}

export const DEFAULT_GRADE_THRESHOLDS: GradeThreshold[] = [
  { label: 'Sangat Baik', letter: 'A', minScore: 85, tone: 'emerald' },
  { label: 'Baik', letter: 'B', minScore: 75, tone: 'sky' },
  { label: 'Cukup', letter: 'C', minScore: 60, tone: 'amber' },
  { label: 'Perlu Pembinaan', letter: 'D', minScore: 0, tone: 'rose' },
];

export const FORMULA_LABELS: Record<FormulaType, { name: string; description: string }> = {
  weighted_component: {
    name: 'Rata-rata Berbobot per Komponen',
    description:
      'Setiap komponen memiliki bobot (%). Nilai tiap komponen dinormalisasi ke skala akhir lalu dikalikan bobot komponennya.',
  },
  weighted_item: {
    name: 'Skor Berbobot per Butir',
    description:
      'Setiap butir indikator memiliki bobot sendiri. Nilai akhir dihitung dari jumlah (skor / skor maks) × bobot butir.',
  },
  sum_max: {
    name: 'Akumulasi Total / Skor Maksimal',
    description:
      'Seluruh skor butir dijumlahkan lalu dibagi total skor maksimal dan dikalikan skala nilai akhir.',
  },
  simple_average: {
    name: 'Rata-rata Sederhana',
    description:
      'Nilai tiap butir dinormalisasi ke persentase lalu diambil rata-rata dari seluruh butir yang dinilai.',
  },
  custom_expression: {
    name: 'Rumus Kustom (Ekspresi Matematika)',
    description:
      'Gunakan rumus aritmatika aman dengan variabel total_skor, skor_maksimal, rata_rata, skor_terbobot, atau kode komponen (mis. k1, k2).',
  },
};
