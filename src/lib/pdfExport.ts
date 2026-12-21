import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatDateId, formatScore, getItemScoreValue } from './scoring.ts';
import { FORMULA_LABELS, type SubmissionDetail } from './types.ts';

interface AutoTableDoc extends jsPDF {
  lastAutoTable?: { finalY: number };
}

export async function downloadSubmissionPdf(submission: SubmissionDetail): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }) as AutoTableDoc;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;
  const crimson: [number, number, number] = [153, 27, 27];
  const gold: [number, number, number] = [184, 134, 11];
  const navy: [number, number, number] = crimson;
  const ink: [number, number, number] = [27, 19, 20];
  const muted: [number, number, number] = [98, 86, 85];
  const border: [number, number, number] = [230, 221, 216];

  const ensureSpace = (neededMm: number, currentY: number): number => {
    if (currentY + neededMm > pageHeight - 18) {
      doc.addPage();
      return 18;
    }
    return currentY;
  };

  // Header Banner (Merah + Gold heritage rule)
  doc.setFillColor(...crimson);
  doc.rect(margin, 14, contentWidth * 0.82, 2.4, 'F');
  doc.setFillColor(...gold);
  doc.rect(margin + contentWidth * 0.82, 14, contentWidth * 0.18, 2.4, 'F');

  doc.setTextColor(...ink);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('LAPORAN HASIL PENGAWASAN KEPANITIAAN', margin, 24);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(...muted);
  doc.text(
    `${submission.rubricSnapshot.code} — ${submission.rubricSnapshot.title}`,
    margin,
    29.5,
    { maxWidth: contentWidth - 42 },
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...navy);
  doc.text(submission.submissionCode, pageWidth - margin, 24, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...muted);
  doc.text(
    `Dicetak ${new Date().toLocaleDateString('id-ID')}`,
    pageWidth - margin,
    29,
    { align: 'right' },
  );

  let y = 36;
  doc.setDrawColor(...border);
  doc.setLineWidth(0.3);
  doc.line(margin, y, pageWidth - margin, y);
  y += 6;

  // Identity + Final Score Box
  const identityWidth = contentWidth * 0.62;
  const scoreBoxX = margin + identityWidth + 4;
  const scoreBoxW = contentWidth - identityWidth - 4;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: pageWidth - margin - identityWidth },
    theme: 'plain',
    styles: {
      fontSize: 9,
      cellPadding: { top: 1.5, bottom: 1.5, left: 0, right: 2 },
      textColor: ink,
    },
    columnStyles: {
      0: { fontStyle: 'bold', textColor: muted, cellWidth: 34 },
      1: { cellWidth: identityWidth - 34 },
    },
    body: [
      ['Nama Pengawas', `: ${submission.assessorName}`],
      ['NIM', `: ${submission.assessorNim}`],
      ['Tanggal Pengisian', `: ${formatDateId(submission.assessmentDate)}`],
      ['Kepanitiaan', `: ${submission.committeeName || '-'}`],
      [
        'Metode Hitung',
        `: ${FORMULA_LABELS[submission.rubricSnapshot.formulaType]?.name || submission.rubricSnapshot.formulaType}`,
      ],
    ],
  });

  const afterIdY = doc.lastAutoTable?.finalY ?? y + 30;
  const scoreBoxH = Math.max(29, afterIdY - y);

  doc.setFillColor(246, 248, 250);
  doc.setDrawColor(...border);
  doc.roundedRect(scoreBoxX, y, scoreBoxW, scoreBoxH, 2, 2, 'FD');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...muted);
  doc.text('NILAI AKHIR PENGAWASAN', scoreBoxX + scoreBoxW / 2, y + 6.5, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(...navy);
  doc.text(
    `${formatScore(submission.finalScore)}`,
    scoreBoxX + scoreBoxW / 2,
    y + 16,
    { align: 'center' },
  );

  doc.setFontSize(8.5);
  doc.setTextColor(...ink);
  doc.text(
    `Skala ${submission.rubricSnapshot.scaleMax} · Predikat ${submission.gradeLetter} (${submission.gradeLabel})`,
    scoreBoxX + scoreBoxW / 2,
    y + 22,
    { align: 'center' },
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(submission.passed ? 15 : 185, submission.passed ? 118 : 28, submission.passed ? 110 : 28);
  doc.text(
    submission.passed ? 'Status: Memenuhi Standar' : 'Status: Perlu Tindak Lanjut',
    scoreBoxX + scoreBoxW / 2,
    y + 26.5,
    { align: 'center' },
  );

  y = Math.max(afterIdY, y + scoreBoxH) + 8;

  // Component Summary Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...ink);
  doc.text('1. Ringkasan Nilai per Komponen', margin, y);
  y += 3;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [['Kode', 'Komponen Penilaian', 'Skor Mentah', 'Nilai Skala', 'Bobot', 'Kontribusi']],
    body: submission.componentResults.map((c) => [
      c.componentCode,
      c.componentTitle,
      `${formatScore(c.rawTotal)} / ${formatScore(c.maxTotal)}`,
      formatScore(c.normalizedScore),
      `${formatScore(c.weight)}%`,
      formatScore(c.weightedContribution),
    ]),
    headStyles: {
      fillColor: navy,
      textColor: [255, 255, 255],
      fontSize: 8.5,
      fontStyle: 'bold',
      cellPadding: 2.5,
    },
    bodyStyles: {
      fontSize: 8.5,
      textColor: ink,
      cellPadding: 2.2,
    },
    columnStyles: {
      0: { cellWidth: 16, fontStyle: 'bold' },
      2: { halign: 'right', cellWidth: 26 },
      3: { halign: 'right', cellWidth: 22 },
      4: { halign: 'right', cellWidth: 18 },
      5: { halign: 'right', cellWidth: 22 },
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    tableLineColor: border,
    tableLineWidth: 0.2,
  });

  y = (doc.lastAutoTable?.finalY ?? y + 20) + 8;

  // Detailed Indicator Table
  y = ensureSpace(28, y);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...ink);
  doc.text('2. Rincian Penilaian Indikator', margin, y);
  y += 3;

  const detailRows: string[][] = [];
  for (const comp of submission.rubricSnapshot.components) {
    for (const item of comp.items) {
      const score = getItemScoreValue(item, submission.scores);
      const note =
        (item.id !== undefined ? submission.itemNotes[String(item.id)] : undefined) ??
        submission.itemNotes[item.code] ??
        '';
      detailRows.push([
        item.code,
        comp.title,
        note ? `${item.indicator}\nCatatan: ${note}` : item.indicator,
        score !== null ? `${formatScore(score)} / ${formatScore(item.maxScore)}` : '-',
      ]);
    }
  }

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [['Kode', 'Komponen', 'Indikator Penilaian & Catatan', 'Nilai']],
    body: detailRows,
    headStyles: {
      fillColor: navy,
      textColor: [255, 255, 255],
      fontSize: 8.5,
      fontStyle: 'bold',
      cellPadding: 2.5,
    },
    bodyStyles: {
      fontSize: 8,
      textColor: ink,
      cellPadding: 2.2,
      valign: 'top',
    },
    columnStyles: {
      0: { cellWidth: 14, fontStyle: 'bold' },
      1: { cellWidth: 36, textColor: muted },
      3: { halign: 'right', cellWidth: 20, fontStyle: 'bold' },
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    tableLineColor: border,
    tableLineWidth: 0.2,
  });

  y = (doc.lastAutoTable?.finalY ?? y + 30) + 8;

  // Notes, Findings, Recommendations
  y = ensureSpace(40, y);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...ink);
  doc.text('3. Catatan, Temuan & Evaluasi', margin, y);
  y += 3;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: 'grid',
    styles: {
      fontSize: 8.5,
      textColor: ink,
      cellPadding: 3,
      lineColor: border,
      lineWidth: 0.2,
    },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [246, 248, 250], cellWidth: 42 },
    },
    body: [
      ['Temuan / Kendala', submission.findings || 'Tidak ada catatan temuan khusus.'],
      ['Masukan / Rekomendasi', submission.recommendations || 'Tidak ada rekomendasi tambahan.'],
      ['Catatan Umum Pengawas', submission.generalNotes || '-'],
    ],
  });

  y = (doc.lastAutoTable?.finalY ?? y + 24) + 8;

  // Documentation Attachments
  if (submission.attachments.length > 0) {
    y = ensureSpace(32, y);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...ink);
    doc.text(`4. Lampiran Dokumentasi (${submission.attachments.length} file)`, margin, y);
    y += 5;

    const imageAtts = submission.attachments.filter((a) => a.mimeType.startsWith('image/'));
    const otherAtts = submission.attachments.filter((a) => !a.mimeType.startsWith('image/'));

    if (imageAtts.length > 0) {
      const colW = (contentWidth - 6) / 2;
      const imgH = 44;
      for (let idx = 0; idx < imageAtts.length; idx += 2) {
        y = ensureSpace(imgH + 14, y);
        for (let col = 0; col < 2; col++) {
          const att = imageAtts[idx + col];
          if (!att) continue;
          const x = margin + col * (colW + 6);
          doc.setDrawColor(...border);
          doc.rect(x, y, colW, imgH + 9);
          try {
            const format = att.mimeType.includes('png') ? 'PNG' : att.mimeType.includes('webp') ? 'WEBP' : 'JPEG';
            doc.addImage(att.dataBase64, format, x + 1.5, y + 1.5, colW - 3, imgH - 2, undefined, 'FAST');
          } catch {
            doc.setFontSize(8);
            doc.setTextColor(...muted);
            doc.text('Pratinjau gambar tidak tersedia', x + colW / 2, y + imgH / 2, { align: 'center' });
          }
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7.5);
          doc.setTextColor(...ink);
          const label = att.caption ? `${att.caption} (${att.fileName})` : att.fileName;
          doc.text(doc.splitTextToSize(label, colW - 4)[0] || att.fileName, x + 2, y + imgH + 5);
        }
        y += imgH + 13;
      }
    }

    if (otherAtts.length > 0) {
      y = ensureSpace(16, y);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(...muted);
      for (const att of otherAtts) {
        doc.text(`• Dokumen pendukung: ${att.fileName}${att.caption ? ` — ${att.caption}` : ''}`, margin, y);
        y += 5;
      }
      y += 3;
    }
  }

  // Digital Signature Block
  y = ensureSpace(46, y);
  const sigBoxX = pageWidth - margin - 68;
  doc.setDrawColor(...border);
  doc.line(margin, y, pageWidth - margin, y);
  y += 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...muted);
  doc.text('Pengesahan Digital Pengawas', margin, y + 4);
  doc.setFontSize(8);
  doc.text(
    'Dokumen ini ditandatangani secara digital melalui platform PantauRubrik\ndan sah sebagai arsip hasil pengawasan kepanitiaan.',
    margin,
    y + 10,
  );

  doc.setFontSize(9);
  doc.setTextColor(...ink);
  doc.text(formatDateId(submission.assessmentDate), sigBoxX + 34, y + 4, { align: 'center' });
  doc.setFontSize(8.5);
  doc.setTextColor(...muted);
  doc.text('Pengawas Kepanitiaan,', sigBoxX + 34, y + 9, { align: 'center' });

  try {
    doc.addImage(submission.signatureDataUrl, 'PNG', sigBoxX + 7, y + 11, 54, 20, undefined, 'FAST');
  } catch {
    // Fallback space if image invalid
  }

  doc.setDrawColor(...ink);
  doc.setLineWidth(0.3);
  doc.line(sigBoxX + 4, y + 32, sigBoxX + 64, y + 32);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...ink);
  doc.text(submission.assessorName, sigBoxX + 34, y + 36.5, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...muted);
  doc.text(`NIM. ${submission.assessorNim}`, sigBoxX + 34, y + 40.5, { align: 'center' });

  // Page Numbers Footer
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...muted);
    doc.text(
      `${submission.submissionCode} · PantauRubrik`,
      margin,
      pageHeight - 8,
    );
    doc.text(`Halaman ${p} dari ${totalPages}`, pageWidth - margin, pageHeight - 8, {
      align: 'right',
    });
  }

  const cleanFileName = `${submission.submissionCode}_${submission.assessorNim.replace(/[^a-zA-Z0-9]/g, '') || 'laporan'}.pdf`;
  doc.save(cleanFileName);
}
