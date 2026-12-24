import type { Rubric } from './types.ts';

export const CORE_EVENT_ORDER = [
  'Open Recruitment x Open House',
];

export const CORE_EVENT_DESCRIPTIONS: Record<string, string> = {
  'Open Recruitment x Open House':
    '10 rubrik pengawasan resmi HMPGSD untuk seluruh posisi inti dan divisi Open Rekrutmen & Open House.',
};

const CORE_POSITION_ORDER = [
  'Penanggung Jawab',
  'Steering Committee',
  'Ketua Pelaksana',
  'Sekretaris',
  'Bendahara',
  'Divisi Acara',
  'Divisi Pubhum',
  'Divisi Logistik',
  'Divisi PDD',
  'Divisi Konsumsi',
];

export interface EventRubricGroup {
  name: string;
  displayName: string;
  description: string;
  isCore: boolean;
  monogram: string;
  rubrics: Rubric[];
  totalIndicators: number;
  accent: 'teal' | 'rose';
}

export function getEventDisplayName(eventName: string): string {
  const clean = eventName.trim();
  if (!clean) return 'Rubrik Kegiatan Lainnya';
  return clean.toLowerCase().startsWith('rubrik ') ? clean : `Rubrik ${clean}`;
}

export function getPositionMonogram(positionTitle: string): string {
  const clean = positionTitle.trim();
  if (!clean) return 'R';
  if (clean.toLowerCase().startsWith('divisi ')) {
    return clean.slice(7).trim().charAt(0).toUpperCase() || 'D';
  }
  return clean.charAt(0).toUpperCase();
}

export function isCoreCommitteePosition(title: string): boolean {
  const lower = title.toLowerCase();
  return (
    lower.includes('penanggung jawab') ||
    lower.includes('steering') ||
    lower.includes('ketua') ||
    lower.includes('sekretaris') ||
    lower.includes('bendahara')
  );
}

export function sortPositions(rubrics: Rubric[]): Rubric[] {
  return [...rubrics].sort((a, b) => {
    const ia = CORE_POSITION_ORDER.findIndex(
      (p) => p.toLowerCase() === a.title.trim().toLowerCase(),
    );
    const ib = CORE_POSITION_ORDER.findIndex(
      (p) => p.toLowerCase() === b.title.trim().toLowerCase(),
    );
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.title.localeCompare(b.title, 'id-ID');
  });
}

export function groupRubricsByEvent(rubrics: Rubric[]): EventRubricGroup[] {
  const map = new Map<string, Rubric[]>();
  for (const r of rubrics) {
    const key = (r.category || 'Lainnya').trim();
    const list = map.get(key) ?? [];
    list.push(r);
    map.set(key, list);
  }

  const orderedNames = [...map.keys()].sort((a, b) => {
    const ia = CORE_EVENT_ORDER.findIndex((e) => e.toLowerCase() === a.toLowerCase());
    const ib = CORE_EVENT_ORDER.findIndex((e) => e.toLowerCase() === b.toLowerCase());
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b, 'id-ID');
  });

  return orderedNames.map((name, idx) => {
    const items = sortPositions(map.get(name) ?? []);
    const totalIndicators = items.reduce(
      (sum, r) => sum + r.components.reduce((cs, c) => cs + c.items.length, 0),
      0,
    );
    const isCore = CORE_EVENT_ORDER.some((e) => e.toLowerCase() === name.toLowerCase());
    const description =
      CORE_EVENT_DESCRIPTIONS[name] ||
      `Rubrik pengawasan kepanitiaan untuk kegiatan ${name} (${items.length} posisi tersedia).`;
    const monogram = name.trim().charAt(0).toUpperCase() || 'R';
    return {
      name,
      displayName: getEventDisplayName(name),
      description,
      isCore,
      monogram,
      rubrics: items,
      totalIndicators,
      accent: idx % 2 === 0 ? 'teal' : 'rose',
    };
  });
}
