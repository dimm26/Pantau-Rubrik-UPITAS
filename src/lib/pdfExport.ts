import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatDateId, formatScore, getItemScoreValue } from './scoring.ts';
import type { GradeThreshold, RubricItem, SubmissionDetail } from './types.ts';

interface AutoTableDoc extends jsPDF {
  lastAutoTable?: { finalY: number };
}

export interface PdfBuildOptions {
  /** Optional pre-loaded PNG data URL for the HMPGSD logo (used in headless tests). */
  logoDataUrl?: string | null;
  /** Skip browser Image() dimension lookup when running outside the DOM. */
  skipImageMeasure?: boolean;
}

const KOP_ORG_LINES = [
  'HIMPUNAN MAHASISWA PENDIDIKAN GURU SEKOLAH DASAR',
  'DEWAN LEGISLATIF HMPGSD XIII',
  'UNIVERSITAS PENDIDIKAN INDONESIA',
  'KAMPUS TASIKMALAYA',
];
const KOP_ADDRESS = 'Sekretariat: Gedung PKM Jalan Dadaha 18 Kota Tasikmalaya';
const LOGO_PUBLIC_PATH = '/assets/hmpgsd-logo.png';

/** Format date as Indonesian weekday + day month year, e.g. "Senin, 21 Desember 2026". */
export function formatDayDateId(isoDate: string): string {
  if (!isoDate) return '-';
  const parsed = new Date(isoDate.length === 10 ? `${isoDate}T00:00:00` : isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(parsed);
}

/** Build accurate, non-overlapping grade range strings from rubric thresholds. */
export function formatGradeLegendLines(
  thresholds: GradeThreshold[] | undefined,
  scaleMax: number,
): string[] {
  const source =
    thresholds && thresholds.length > 0
      ? thresholds
      : [
          { letter: 'A', label: 'Sangat Baik', minScore: 85, tone: 'emerald' as const },
          { letter: 'B', label: 'Baik', minScore: 75, tone: 'sky' as const },
          { letter: 'C', label: 'Cukup', minScore: 60, tone: 'amber' as const },
          { letter: 'D', label: 'Perlu Pembinaan', minScore: 0, tone: 'rose' as const },
        ];
  const sorted = [...source].sort((a, b) => b.minScore - a.minScore);
  return sorted.map((tier, idx) => {
    const min = formatScore(tier.minScore);
    const labelSuffix = tier.label ? ` (${tier.label})` : '';
    const isStrict = Boolean(tier.exclusiveMin);
    if (idx === 0) {
      return isStrict
        ? `${tier.letter}: ${min} < N <= ${formatScore(scaleMax)}${labelSuffix}`
        : `${tier.letter}: ${min} <= N <= ${formatScore(scaleMax)}${labelSuffix}`;
    }
    const prevTier = sorted[idx - 1];
    const upper = formatScore(prevTier.minScore);
    const upperIsStrict = Boolean(prevTier.exclusiveMin);
    if (tier.minScore <= 0 && idx === sorted.length - 1) {
      return upperIsStrict
        ? `${tier.letter}: N <= ${upper}${labelSuffix}`
        : `${tier.letter}: N < ${upper}${labelSuffix}`;
    }
    const lowerOp = isStrict ? '<' : '<=';
    const upperOp = upperIsStrict ? '<=' : '<';
    return `${tier.letter}: ${min} ${lowerOp} N ${upperOp} ${upper}${labelSuffix}`;
  });
}

function getKopActivityLine(committeeName: string): string {
  const clean = committeeName.trim().toUpperCase();
  if (!clean) return 'KEPENGAWASAN KEGIATAN KEPANITIAAN';
  return clean.startsWith('KEPENGAWASAN') ? clean : `KEPENGAWASAN ${clean}`;
}

function detectScaleColumns(items: RubricItem[]): number[] | null {
  if (items.length === 0) return [1, 2, 3, 4];
  const allScale4 = items.every(
    (it) => it.inputType === 'scale_1_4' || (it.minScore >= 0 && it.minScore <= 1 && it.maxScore === 4),
  );
  if (allScale4) return [1, 2, 3, 4];
  const allScale5 = items.every(
    (it) => it.inputType === 'scale_1_5' || (it.minScore >= 0 && it.minScore <= 1 && it.maxScore === 5),
  );
  if (allScale5) return [1, 2, 3, 4, 5];
  return null;
}

async function fetchLogoAsDataUrl(): Promise<string | null> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return null;
  try {
    const res = await fetch(LOGO_PUBLIC_PATH);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

async function measureImageSize(
  dataUrl: string,
  skip?: boolean,
): Promise<{ width: number; height: number } | null> {
  if (skip || typeof Image === 'undefined') return null;
  return await new Promise((resolve) => {
    const img = new Image();
    img.onload = () =>
      resolve(img.naturalWidth > 0 && img.naturalHeight > 0 ? { width: img.naturalWidth, height: img.naturalHeight } : null);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function imageFormatFromMime(mimeType: string): 'PNG' | 'JPEG' | 'WEBP' {
  if (mimeType.includes('png')) return 'PNG';
  if (mimeType.includes('webp')) return 'WEBP';
  return 'JPEG';
}

function drawCheckmark(doc: jsPDF, cx: number, cy: number): void {
  doc.saveGraphicsState();
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.55);
  doc.setLineCap('round');
  doc.setLineJoin('round');
  doc.line(cx - 1.5, cy + 0.1, cx - 0.35, cy + 1.35);
  doc.line(cx - 0.35, cy + 1.35, cx + 1.7, cy - 1.35);
  doc.restoreGraphicsState();
}

function drawKopHeader(
  doc: jsPDF,
  pageWidth: number,
  marginX: number,
  activityLine: string,
  logoDataUrl: string | null,
): void {
  const contentWidth = pageWidth - marginX * 2;
  const centerX = pageWidth / 2;

  // Logo on the left (matching attached HMPGSD official layout)
  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'PNG', marginX + 7, 11.5, 25, 25, undefined, 'FAST');
    } catch {
      // Skip logo cleanly if image bytes fail to decode
    }
  }

  // Official centered Times New Roman kop surat lines
  doc.setTextColor(0, 0, 0);
  doc.setFont('times', 'bold');
  doc.setFontSize(10.5);

  const lines = [activityLine, ...KOP_ORG_LINES];
  let lineY = 15.5;
  for (const line of lines) {
    const fitted = doc.splitTextToSize(line, contentWidth - 70);
    doc.text(fitted[0] || line, centerX, lineY, { align: 'center' });
    lineY += 4.3;
  }

  doc.setFont('times', 'normal');
  doc.setFontSize(9.5);
  doc.text(KOP_ADDRESS, centerX, lineY + 0.4, { align: 'center' });

  // Classic thick + thin double horizontal line
  const ruleY = 40.5;
  doc.setFillColor(0, 0, 0);
  doc.rect(marginX, ruleY, contentWidth, 0.95, 'F');
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.25);
  doc.line(marginX, ruleY + 1.85, pageWidth - marginX, ruleY + 1.85);
}

function buildImportantNotesLines(submission: SubmissionDetail): Array<{ label?: string; text: string }> {
  const blocks: Array<{ label?: string; text: string }> = [];
  if (submission.generalNotes?.trim()) {
    blocks.push({ text: submission.generalNotes.trim() });
  }
  if (submission.findings?.trim()) {
    blocks.push({ label: 'Temuan / Kendala:', text: submission.findings.trim() });
  }
  if (submission.recommendations?.trim()) {
    blocks.push({ label: 'Masukan / Rekomendasi:', text: submission.recommendations.trim() });
  }
  return blocks;
}

/**
 * Generates the official Landscape A4 HMPGSD UPI Kampus Tasikmalaya PDF document.
 * Separated from doc.save() so automated verification can render and inspect output pages.
 */
export async function buildSubmissionPdfDoc(
  submission: SubmissionDetail,
  options: PdfBuildOptions = {},
): Promise<jsPDF> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' }) as AutoTableDoc;
  const pageWidth = doc.internal.pageSize.getWidth(); // 297mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 210mm
  const marginX = 24;
  const contentWidth = pageWidth - marginX * 2; // 249mm
  const kopBottomStart = 48;
  const bottomLimit = pageHeight - 14;

  const logoDataUrl =
    options.logoDataUrl !== undefined ? options.logoDataUrl : await fetchLogoAsDataUrl();
  const activityLine = getKopActivityLine(submission.committeeName);

  const ensureSpace = (neededMm: number, currentY: number): number => {
    if (currentY + neededMm > bottomLimit) {
      doc.addPage();
      return kopBottomStart;
    }
    return currentY;
  };

  // Page 1 Title & Identity Block (below kop surat)
  let y = 49;
  doc.setTextColor(0, 0, 0);
  doc.setFont('times', 'bold');
  doc.setFontSize(11);
  doc.text('RUBRIK PENGAWASAN', pageWidth / 2, y, { align: 'center' });
  y += 4.8;

  const rubricTitleUpper = submission.rubricSnapshot.title.trim().toUpperCase();
  const titleLines = doc.splitTextToSize(rubricTitleUpper, contentWidth - 16);
  doc.text(titleLines, pageWidth / 2, y, { align: 'center' });
  y += titleLines.length * 4.8 + 1.5;

  // Identity rows matching sample PDF
  doc.setFont('times', 'normal');
  doc.setFontSize(10.5);
  const labelX = marginX;
  const colonX = marginX + 36;
  const valueX = marginX + 39;

  doc.text('Nama Pengawas', labelX, y);
  doc.text(':', colonX, y);
  doc.text(submission.assessorName || '-', valueX, y);
  y += 6;

  doc.text('Hari, Tanggal', labelX, y);
  doc.text(':', colonX, y);
  doc.text(formatDayDateId(submission.assessmentDate), valueX, y);
  y += 4.5;

  // Gather all items and choose table layout
  const components = submission.rubricSnapshot.components ?? [];
  const allItems: RubricItem[] = components.flatMap((c) => c.items ?? []);
  const scaleCols = detectScaleColumns(allItems);
  const showCompHeaders = components.length > 1;

  // Column widths summing strictly to contentWidth (249mm)
  const noW = 11;
  const indW = scaleCols ? (scaleCols.length === 5 ? 62 : 64) : 72;
  const scoreColW = scaleCols ? (scaleCols.length === 5 ? 7 : 7.5) : 22;
  const totalScoreW = scaleCols ? scaleCols.length * scoreColW : scoreColW;
  const descW = scaleCols ? (scaleCols.length === 5 ? 86 : 88) : 88;
  const ketW = contentWidth - noW - indW - totalScoreW - descW; // ~55–56mm

  const totalCols = scaleCols ? 2 + scaleCols.length + 2 : 5;

  type CheckmarkMeta = { chosenColValue: number | null; rawScore: number | null };
  const rowMeta = new Map<number, CheckmarkMeta>();
  const bodyRows: Array<Array<string | { content: string; colSpan?: number; styles?: Record<string, unknown> }>> = [];

  let itemCounter = 0;
  for (const comp of components) {
    if (showCompHeaders) {
      bodyRows.push([
        {
          content: `${comp.code}. ${comp.title}${comp.weight > 0 ? ` (Bobot ${formatScore(comp.weight)}%)` : ''}`,
          colSpan: totalCols,
          styles: {
            fontStyle: 'bold',
            fillColor: [245, 245, 245],
            halign: 'left',
            cellPadding: { top: 2, bottom: 2, left: 2.5, right: 2.5 },
          },
        },
      ]);
    }
    for (const item of comp.items ?? []) {
      itemCounter++;
      const score = getItemScoreValue(item, submission.scores);
      const note =
        (item.id !== undefined ? submission.itemNotes[String(item.id)] : undefined) ??
        submission.itemNotes[item.code] ??
        '';
      const noteParts: string[] = [];
      if (scaleCols && score !== null && !Number.isInteger(score)) {
        noteParts.push(`Skor: ${formatScore(score)}`);
      }
      if (note.trim()) {
        noteParts.push(note.trim());
      }

      const rowIndex = bodyRows.length;
      if (scaleCols) {
        const rounded = score !== null ? Math.round(score) : null;
        rowMeta.set(rowIndex, { chosenColValue: rounded, rawScore: score });
        bodyRows.push([
          `${itemCounter}.`,
          item.indicator,
          ...scaleCols.map(() => ''),
          item.guidance || '-',
          noteParts.join('\n'),
        ]);
      } else {
        rowMeta.set(rowIndex, { chosenColValue: null, rawScore: score });
        bodyRows.push([
          `${itemCounter}.`,
          item.indicator,
          score !== null ? `${formatScore(score)} / ${formatScore(item.maxScore)}` : '-',
          item.guidance || '-',
          noteParts.join('\n'),
        ]);
      }
    }
  }

  const headRows = scaleCols
    ? [
        [
          { content: 'No', rowSpan: 2, styles: { valign: 'middle' as const } },
          { content: 'Indikator', rowSpan: 2, styles: { valign: 'middle' as const } },
          { content: 'Nilai', colSpan: scaleCols.length, styles: { valign: 'middle' as const } },
          { content: 'Deskripsi', rowSpan: 2, styles: { valign: 'middle' as const } },
          { content: 'Keterangan', rowSpan: 2, styles: { valign: 'middle' as const } },
        ],
        scaleCols.map((n) => ({ content: String(n), styles: { valign: 'middle' as const } })),
      ]
    : [['No', 'Indikator', 'Skor', 'Deskripsi', 'Keterangan']];

  const columnStyles: Record<number, { cellWidth: number; halign?: 'left' | 'center' | 'right' }> = {
    0: { cellWidth: noW, halign: 'center' },
    1: { cellWidth: indW, halign: 'left' },
  };
  if (scaleCols) {
    scaleCols.forEach((_, idx) => {
      columnStyles[2 + idx] = { cellWidth: scoreColW, halign: 'center' };
    });
    columnStyles[2 + scaleCols.length] = { cellWidth: descW, halign: 'left' };
    columnStyles[3 + scaleCols.length] = { cellWidth: ketW, halign: 'left' };
  } else {
    columnStyles[2] = { cellWidth: scoreColW, halign: 'center' };
    columnStyles[3] = { cellWidth: descW, halign: 'left' };
    columnStyles[4] = { cellWidth: ketW, halign: 'left' };
  }

  autoTable(doc, {
    startY: y,
    margin: { top: kopBottomStart, left: marginX, right: marginX, bottom: 16 },
    head: headRows,
    body: bodyRows,
    showHead: 'everyPage',
    rowPageBreak: 'avoid',
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: 9.5,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      fillColor: [255, 255, 255],
      cellPadding: { top: 2.2, bottom: 2.2, left: 2.2, right: 2.2 },
      valign: 'top',
      overflow: 'linebreak',
    },
    headStyles: {
      font: 'times',
      fontSize: 10,
      fontStyle: 'bold',
      textColor: [0, 0, 0],
      fillColor: [255, 255, 255],
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      halign: 'center',
      valign: 'middle',
      cellPadding: { top: 2, bottom: 2, left: 1.5, right: 1.5 },
    },
    columnStyles,
    didDrawCell: (data) => {
      if (data.section !== 'body' || !scaleCols) return;
      const colIdx = data.column.index;
      if (colIdx < 2 || colIdx >= 2 + scaleCols.length) return;
      const meta = rowMeta.get(data.row.index);
      if (!meta || meta.chosenColValue === null) return;
      const colVal = scaleCols[colIdx - 2];
      if (meta.chosenColValue === colVal) {
        drawCheckmark(
          doc,
          data.cell.x + data.cell.width / 2,
          data.cell.y + Math.min(data.cell.height / 2, 6),
        );
      }
    },
  });

  // Summary Formula Row (matching Page 2 bottom of sample PDF)
  y = doc.lastAutoTable?.finalY ?? y + 20;
  const formulaRowH = 20;
  const leftZoneW = noW + indW;
  const scoreZoneX = marginX + leftZoneW;
  const descZoneX = scoreZoneX + totalScoreW;
  const ketZoneX = descZoneX + descW;

  if (y + formulaRowH > bottomLimit) {
    doc.addPage();
    y = kopBottomStart;
  }

  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.25);
  doc.rect(marginX, y, leftZoneW, formulaRowH);
  doc.rect(scoreZoneX, y, totalScoreW, formulaRowH);
  doc.rect(descZoneX, y, descW, formulaRowH);
  doc.rect(ketZoneX, y, ketW, formulaRowH);

  // Left cell: fraction formula matching attached sample
  const rubric = submission.rubricSnapshot;
  doc.setTextColor(0, 0, 0);
  if (rubric.formulaType === 'sum_max' && scaleCols) {
    const maxPerItem = scaleCols[scaleCols.length - 1];
    doc.setFont('times', 'italic');
    doc.setFontSize(9.5);
    doc.text('Nilai (N)', marginX + 6, y + 6.5);
    doc.text('= (', marginX + 5.5, y + 12.8);

    const numStr = 'Total skor';
    const denStr = `Jumlah indikator x ${maxPerItem}`;
    const fracX = marginX + 12.2;
    const fracW = 33;
    doc.text(numStr, fracX + fracW / 2, y + 10.6, { align: 'center' });
    doc.setLineWidth(0.25);
    doc.line(fracX, y + 11.9, fracX + fracW, y + 11.9);
    doc.text(denStr, fracX + fracW / 2, y + 15.6, { align: 'center' });

    doc.text(`) x ${formatScore(rubric.scaleMax)}`, fracX + fracW + 1.5, y + 12.8);
  } else {
    doc.setFont('times', 'italic');
    doc.setFontSize(9.5);
    doc.text('Nilai (N)', marginX + 4, y + 6.5);
    doc.setFont('times', 'normal');
    doc.setFontSize(8.5);
    const descFormula =
      rubric.formulaType === 'weighted_component'
        ? 'Jumlah (Nilai Komponen x Bobot%)'
        : rubric.formulaType === 'weighted_item'
          ? 'Jumlah ((Skor / Skor Maks) x Bobot Butir)'
          : rubric.formulaType === 'custom_expression'
            ? rubric.customFormula || 'Rumus Kustom'
            : `Rata-rata ${allItems.length} indikator (skala ${formatScore(rubric.scaleMax)})`;
    doc.text(doc.splitTextToSize(descFormula, leftZoneW - 8), marginX + 4, y + 11.2);
  }

  // Middle cell: computed score
  doc.setFont('times', 'bold');
  doc.setFontSize(12);
  doc.text(
    formatScore(submission.finalScore),
    scoreZoneX + totalScoreW / 2,
    y + formulaRowH / 2 + 1.5,
    { align: 'center' },
  );

  // Deskripsi cell: raw score summary
  doc.setFont('times', 'normal');
  doc.setFontSize(9);
  const rawMax = allItems.reduce((acc, it) => acc + (it.maxScore > 0 ? it.maxScore : 1), 0);
  doc.text(
    `Total skor mentah: ${formatScore(submission.rawScore)} / ${formatScore(rawMax)}`,
    descZoneX + 3,
    y + 8,
  );
  doc.text(
    `Jumlah indikator: ${allItems.length} butir`,
    descZoneX + 3,
    y + 13,
  );

  // Right cell (Keterangan): Huruf Mata Kegiatan / Kriteria
  doc.setFont('times', 'bold');
  doc.setFontSize(9.5);
  doc.text('Huruf Mata', ketZoneX + 3, y + 6.5);
  doc.text('Kegiatan', ketZoneX + 3, y + 10.7);
  doc.setFont('times', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    `Kriteria: ${submission.gradeLetter} (${submission.gradeLabel})`,
    ketZoneX + 6,
    y + 15.8,
  );

  y += formulaRowH + 7;

  // Final Score + Grade Criteria Legend Row (matching Page 3 top of sample PDF)
  const legendLines = formatGradeLegendLines(rubric.gradeThresholds, rubric.scaleMax);
  const finalBoxH = Math.max(24, legendLines.length * 4.4 + 6);
  y = ensureSpace(finalBoxH + 8, y);

  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.25);
  doc.rect(marginX, y, contentWidth, finalBoxH);
  doc.line(scoreZoneX, y, scoreZoneX, y + finalBoxH);
  doc.line(descZoneX, y, descZoneX, y + finalBoxH);
  if (scaleCols) {
    for (let i = 1; i < scaleCols.length; i++) {
      const gx = scoreZoneX + i * scoreColW;
      doc.line(gx, y, gx, y + finalBoxH);
    }
  }

  // Left: Nilai Akhir fraction label + computed value (matches PDF: Σ Nilai pengawas / Σ Pengawas)
  const inlinePeople =
    submission.evaluatedPeople && submission.evaluatedPeople.length > 1
      ? submission.evaluatedPeople
      : null;
  const recap = submission.supervisorRecap;
  const finalAvgScore = inlinePeople ? submission.finalScore : recap ? recap.averageScore : submission.finalScore;
  const finalAvgLetter = inlinePeople ? submission.gradeLetter : recap ? recap.gradeLetter : submission.gradeLetter;
  const finalAvgPassed = inlinePeople ? submission.passed : recap ? recap.passed : submission.passed;
  const finalSumScores = inlinePeople
    ? inlinePeople.reduce((s, p) => s + p.finalScore, 0)
    : recap
      ? recap.sumScores
      : submission.finalScore;
  const finalSupCount = inlinePeople ? inlinePeople.length : recap ? recap.supervisorCount : 1;
  const hasMultiSummary = Boolean(inlinePeople) || Boolean(recap && recap.supervisorCount > 1);

  doc.setFont('times', 'italic');
  doc.setFontSize(9.5);
  doc.text('Nilai Akhir', marginX + 6, y + 6.5);
  doc.text('=', marginX + 5, y + 13.3);
  const fnX = marginX + 10;
  const fnW = 48;
  doc.setFontSize(8.8);
  doc.text('Σ Nilai dari setiap pengawas', fnX + fnW / 2, y + 10.9, { align: 'center' });
  doc.line(fnX, y + 12.2, fnX + fnW, y + 12.2);
  doc.text('Σ Pengawas', fnX + fnW / 2, y + 15.9, {
    align: 'center',
  });

  doc.setFont('times', 'bold');
  doc.setFontSize(9.8);
  const summaryRightText = hasMultiSummary
    ? `= ${formatScore(finalSumScores)} / ${finalSupCount} = ${formatScore(finalAvgScore)} (${finalAvgLetter})`
    : `= ${formatScore(finalAvgScore)} (${finalAvgLetter})`;
  doc.text(summaryRightText, marginX + leftZoneW - 3, y + finalBoxH - 3.2, {
    align: 'right',
  });

  // Right zone (spans Deskripsi + Keterangan): Grade legend (matching sample PDF right alignment)
  doc.setFont('times', 'normal');
  doc.setFontSize(9.2);
  let legY = y + 6;
  const legX = pageWidth - marginX - 58;
  // Status label on left of right zone
  doc.setFont('times', 'bold');
  doc.text(
    finalAvgPassed ? 'Status: Memenuhi Standar' : 'Status: Perlu Tindak Lanjut',
    descZoneX + 4,
    y + 8,
  );
  doc.setFont('times', 'normal');
  doc.setFontSize(8.8);
  doc.text(
    hasMultiSummary
      ? `Rekap: ${finalSupCount} pengawas · Batas lulus: ${formatScore(rubric.passingScore)}`
      : `Batas lulus: ${formatScore(rubric.passingScore)}`,
    descZoneX + 4,
    y + 13.2,
  );
  if (submission.committeeName) {
    const kLine = doc.splitTextToSize(`Kegiatan: ${submission.committeeName}`, descW - 4);
    doc.text(kLine, descZoneX + 4, y + 18.2);
  }

  doc.setFontSize(9);
  for (const line of legendLines) {
    doc.text(line, legX, legY);
    legY += 4.3;
  }

  y += finalBoxH + 8;

  // Multi-supervisor Evaluation Recap table (when added manually via + Tambah Pengawas)
  if (submission.evaluatedPeople && submission.evaluatedPeople.length > 0) {
    y = ensureSpace(28, y);
    doc.setFont('times', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    doc.text(
      `Rekap Nilai Pengawas (${submission.evaluatedPeople.length} Pengawas)`,
      marginX,
      y + 2,
    );
    y += 5;

    const peopleBody = submission.evaluatedPeople.map((p, idx) => [
      `${idx + 1}.`,
      p.name,
      p.roleLabel || '-',
      p.entryMode === 'direct'
        ? 'Nilai Langsung'
        : `Indikator (${formatScore(p.rawScore)}/${formatScore(p.maxPossibleScore)})`,
      formatScore(p.finalScore),
      `${p.gradeLetter} (${p.gradeLabel})`,
    ]);
    if (submission.evaluatedPeople.length > 1) {
      peopleBody.push([
        '',
        'Nilai Akhir (Σ Nilai ÷ Σ Pengawas)',
        '',
        '',
        formatScore(submission.finalScore),
        `${submission.gradeLetter} (${submission.gradeLabel})`,
      ]);
    }

    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX, top: kopBottomStart, bottom: 14 },
      tableWidth: contentWidth,
      head: [['No', 'Nama Pengawas', 'NIM / Peran', 'Metode', 'Nilai (N)', 'Predikat']],
      body: peopleBody,
      theme: 'grid',
      styles: {
        font: 'times',
        fontSize: 9.2,
        textColor: [0, 0, 0],
        lineColor: [0, 0, 0],
        lineWidth: 0.25,
        cellPadding: { top: 1.8, bottom: 1.8, left: 2.2, right: 2.2 },
      },
      headStyles: {
        font: 'times',
        fontSize: 9.5,
        fontStyle: 'bold',
        textColor: [0, 0, 0],
        fillColor: [255, 255, 255],
        lineColor: [0, 0, 0],
        lineWidth: 0.25,
        halign: 'center',
      },
      columnStyles: {
        0: { cellWidth: 12, halign: 'center' },
        1: { cellWidth: 75 },
        2: { cellWidth: 46 },
        3: { cellWidth: 38, halign: 'center' },
        4: { cellWidth: 28, halign: 'center', fontStyle: 'bold' },
        5: { cellWidth: 50, halign: 'center' },
      },
    });
    y = (doc.lastAutoTable?.finalY ?? y + 20) + 7;
  }

  // Foto Bersama Box (matching Page 3 framed rectangle)
  const imageAtts = submission.attachments.filter((a) => a.mimeType.startsWith('image/'));
  const otherAtts = submission.attachments.filter((a) => !a.mimeType.startsWith('image/'));

  if (imageAtts.length === 0) {
    y = ensureSpace(28, y);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.25);
    doc.rect(marginX, y, contentWidth, 24);
    doc.setFont('times', 'normal');
    doc.setFontSize(10);
    doc.text('Foto Bersama :', marginX + 3, y + 5.5);
    y += 31;
  } else {
    const cols = imageAtts.length === 1 ? 1 : 2;
    const padX = 5;
    const gapX = 5;
    const slotW = (contentWidth - padX * 2 - gapX * (cols - 1)) / cols;
    const slotImgH = cols === 1 ? 66 : 48;
    const captionH = 6;
    const slotTotalH = slotImgH + captionH;

    // Group images into rows so we can neatly paginate multi-row photo grids
    const rows: typeof imageAtts[] = [];
    for (let i = 0; i < imageAtts.length; i += cols) {
      rows.push(imageAtts.slice(i, i + cols));
    }

    for (let rIdx = 0; rIdx < rows.length; rIdx++) {
      const row = rows[rIdx];
      const boxHeaderH = rIdx === 0 ? 8 : 4;
      const boxH = boxHeaderH + slotTotalH + 4;
      y = ensureSpace(boxH + 4, y);

      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.25);
      doc.rect(marginX, y, contentWidth, boxH);
      doc.setFont('times', 'normal');
      doc.setFontSize(10);
      doc.text(rIdx === 0 ? 'Foto Bersama :' : 'Foto Bersama (lanjutan) :', marginX + 3, y + 5.5);

      const imgTopY = y + boxHeaderH;
      for (let cIdx = 0; cIdx < row.length; cIdx++) {
        const att = row[cIdx];
        const slotX = marginX + padX + cIdx * (slotW + gapX);
        const natural = await measureImageSize(att.dataBase64, options.skipImageMeasure);

        let drawW = slotW;
        let drawH = slotImgH;
        if (natural) {
          const ratio = Math.min(slotW / natural.width, slotImgH / natural.height);
          drawW = natural.width * ratio;
          drawH = natural.height * ratio;
        }
        const dx = slotX + (slotW - drawW) / 2;
        const dy = imgTopY + (slotImgH - drawH) / 2;

        try {
          doc.addImage(
            att.dataBase64,
            imageFormatFromMime(att.mimeType),
            dx,
            dy,
            drawW,
            drawH,
            undefined,
            'FAST',
          );
        } catch {
          doc.setFont('times', 'italic');
          doc.setFontSize(8.5);
          doc.text('Pratinjau gambar tidak tersedia', slotX + slotW / 2, imgTopY + slotImgH / 2, {
            align: 'center',
          });
        }

        doc.setFont('times', 'normal');
        doc.setFontSize(8.5);
        const caption = att.caption ? `${att.caption} (${att.fileName})` : att.fileName;
        const capText = doc.splitTextToSize(caption, slotW)[0] || att.fileName;
        doc.text(capText, slotX + slotW / 2, imgTopY + slotImgH + 4, { align: 'center' });
      }
      y += boxH + 4;
    }
    y += 3;
  }

  if (otherAtts.length > 0) {
    const lineCount = otherAtts.length + 1;
    const hNeeded = lineCount * 4.5 + 4;
    y = ensureSpace(hNeeded, y);
    doc.setFont('times', 'bold');
    doc.setFontSize(9.5);
    doc.text('Lampiran Dokumen Pendukung:', marginX, y + 3.5);
    y += 7.5;
    doc.setFont('times', 'normal');
    doc.setFontSize(9);
    for (const att of otherAtts) {
      doc.text(
        `- ${att.fileName}${att.caption ? ` (${att.caption})` : ''}`,
        marginX + 3,
        y,
      );
      y += 4.3;
    }
    y += 3;
  }

  // Catatan Penting Box (matching Page 3 framed rectangle)
  const noteBlocks = buildImportantNotesLines(submission);
  const renderedNoteLines: string[] = [];
  doc.setFont('times', 'normal');
  doc.setFontSize(10);
  for (const block of noteBlocks) {
    if (block.label) {
      renderedNoteLines.push(block.label);
    }
    const wrapped = doc.splitTextToSize(block.text, contentWidth - 8);
    renderedNoteLines.push(...wrapped);
    renderedNoteLines.push('');
  }
  while (renderedNoteLines.length > 0 && renderedNoteLines[renderedNoteLines.length - 1] === '') {
    renderedNoteLines.pop();
  }

  const noteBoxH = renderedNoteLines.length > 0 ? Math.max(22, 10 + renderedNoteLines.length * 4.6) : 22;
  y = ensureSpace(noteBoxH + 8, y);

  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.25);
  doc.rect(marginX, y, contentWidth, noteBoxH);
  doc.setFont('times', 'normal');
  doc.setFontSize(10);
  doc.text('Catatan Penting :', marginX + 3, y + 5.5);

  if (renderedNoteLines.length > 0) {
    let ny = y + 11;
    doc.setFontSize(9.5);
    for (const line of renderedNoteLines) {
      if (ny > y + noteBoxH - 2.5) break;
      doc.text(line, marginX + 4, ny);
      ny += 4.6;
    }
  }

  y += noteBoxH + 9;

  // Signature Block (single right-aligned or multi-supervisor grid of up to 3 per row)
  if (submission.evaluatedPeople && submission.evaluatedPeople.length > 1) {
    const signers = submission.evaluatedPeople;
    const perRow = Math.min(3, signers.length);
    const colW = contentWidth / perRow;
    const rowH = 42;

    y = ensureSpace(12 + rowH, y);
    doc.setTextColor(0, 0, 0);
    doc.setFont('times', 'normal');
    doc.setFontSize(10.5);
    doc.text(
      `Tasikmalaya, ${formatDateId(submission.assessmentDate)}`,
      pageWidth - marginX,
      y,
      { align: 'right' },
    );
    y += 7;

    for (let i = 0; i < signers.length; i += perRow) {
      const slice = signers.slice(i, i + perRow);
      if (i > 0) {
        y = ensureSpace(rowH + 4, y);
      }
      const rowOffsetX =
        slice.length < perRow ? (contentWidth - slice.length * colW) / 2 : 0;

      slice.forEach((person, colIdx) => {
        const globalIdx = i + colIdx;
        const centerX = marginX + rowOffsetX + colIdx * colW + colW / 2;
        const sigImg =
          person.signatureDataUrl || (globalIdx === 0 ? submission.signatureDataUrl : '');

        doc.setFont('times', 'normal');
        doc.setFontSize(10);
        doc.text(`Pengawas ${globalIdx + 1}`, centerX, y + 4, { align: 'center' });

        if (sigImg) {
          try {
            doc.addImage(sigImg, 'PNG', centerX - 22, y + 7, 44, 17, undefined, 'FAST');
          } catch {
            doc.text('Ttd', centerX, y + 17, { align: 'center' });
          }
        } else {
          doc.setFontSize(9);
          doc.text('Ttd', centerX, y + 17, { align: 'center' });
        }

        doc.setFontSize(10);
        doc.text(person.name || `Pengawas ${globalIdx + 1}`, centerX, y + 29, {
          align: 'center',
        });
        doc.setFontSize(9);
        const subText =
          person.roleLabel ||
          (globalIdx === 0 && submission.assessorNim ? `NIM. ${submission.assessorNim}` : '-');
        doc.text(subText, centerX, y + 34, { align: 'center' });
      });

      y += rowH;
    }
  } else {
    y = ensureSpace(46, y);
    const sigCenterX = pageWidth - marginX - 38;

    doc.setTextColor(0, 0, 0);
    doc.setFont('times', 'normal');
    doc.setFontSize(10.5);
    doc.text(`Tasikmalaya, ${formatDateId(submission.assessmentDate)}`, sigCenterX, y, {
      align: 'center',
    });
    doc.text('Pengawas Penanggung Jawab', sigCenterX, y + 6.5, { align: 'center' });

    if (submission.signatureDataUrl) {
      try {
        doc.addImage(
          submission.signatureDataUrl,
          'PNG',
          sigCenterX - 24,
          y + 9.5,
          48,
          18,
          undefined,
          'FAST',
        );
      } catch {
        doc.text('Ttd', sigCenterX, y + 20, { align: 'center' });
      }
    } else {
      doc.text('Ttd', sigCenterX, y + 20, { align: 'center' });
    }

    doc.setFont('times', 'normal');
    doc.setFontSize(10.5);
    doc.text(submission.assessorName || 'Nama Lengkap', sigCenterX, y + 32, { align: 'center' });
    doc.text(
      submission.assessorNim ? `NIM. ${submission.assessorNim}` : 'NIM',
      sigCenterX,
      y + 37,
      { align: 'center' },
    );
  }

  // Stamp official HMPGSD kop surat header + subtle page footer across ALL pages
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    drawKopHeader(doc, pageWidth, marginX, activityLine, logoDataUrl);

    doc.setFont('times', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(95, 95, 95);
    doc.text(
      `Kode Arsip: ${submission.submissionCode}`,
      marginX,
      pageHeight - 7.5,
    );
    doc.text(
      `Halaman ${p} dari ${totalPages}`,
      pageWidth - marginX,
      pageHeight - 7.5,
      { align: 'right' },
    );
  }

  return doc;
}

export async function downloadSubmissionPdf(submission: SubmissionDetail): Promise<void> {
  const doc = await buildSubmissionPdfDoc(submission);
  const cleanFileName = `${submission.submissionCode}_${submission.assessorNim.replace(/[^a-zA-Z0-9]/g, '') || 'laporan'}.pdf`;
  doc.save(cleanFileName);
}
