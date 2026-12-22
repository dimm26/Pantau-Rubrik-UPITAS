import type { GradeThreshold, RubricDraft, RubricItem } from '../lib/types.js';

export const HMPGSD_GRADE_THRESHOLDS: GradeThreshold[] = [
  { letter: 'A', label: 'Sangat Baik', minScore: 80, exclusiveMin: true, tone: 'emerald' },
  { letter: 'B', label: 'Baik', minScore: 70, exclusiveMin: true, tone: 'sky' },
  { letter: 'C', label: 'Cukup', minScore: 60, exclusiveMin: true, tone: 'amber' },
  { letter: 'D', label: 'Kurang', minScore: 50, exclusiveMin: true, tone: 'rose' },
  { letter: 'E', label: 'Sangat Kurang', minScore: 0, tone: 'rose' },
];

export const OFFICIAL_EVENT_NAME = 'Open Recruitment x Open House';

/**
 * Legacy demo/sample rubric codes from earlier versions.
 * These are safely removed on boot if they have zero submissions,
 * or deactivated (isActive = false) if referenced by existing archive records.
 */
export const LEGACY_DEMO_RUBRIC_CODES: string[] = [
  'RUB-A',
  'RUB-B',
  'RUB-C',
  'MAKRAB-KP',
  'MAKRAB-WKP',
  'MAKRAB-SEK',
  'MAKRAB-BEN',
  'MAKRAB-ACARA',
  'MAKRAB-LOG',
  'LKM-KP',
  'LKM-WKP',
  'LKM-SEK',
  'LKM-BEN',
  'LKM-ACARA',
  'LKM-PDD',
  'MABIM-KP',
  'MABIM-WKP',
  'MABIM-SEK',
  'MABIM-BEN',
  'MABIM-ACARA',
  'MABIM-PDD',
  'MABIM-KONS',
  'MABIM-LOG',
];

function scaleItem(
  code: string,
  indicator: string,
  guidance: string,
  sortOrder: number,
): RubricItem {
  return {
    code,
    indicator,
    guidance,
    inputType: 'scale_1_4',
    minScore: 1,
    maxScore: 4,
    weight: 1,
    isRequired: true,
    sortOrder,
  };
}

function makePositionRubric(params: {
  code: string;
  position: string;
  description: string;
  items: RubricItem[];
}): RubricDraft {
  return {
    code: params.code,
    title: params.position,
    description: params.description,
    category: OFFICIAL_EVENT_NAME,
    formulaType: 'sum_max',
    customFormula: '',
    scaleMax: 100,
    passingScore: 70,
    gradeThresholds: HMPGSD_GRADE_THRESHOLDS.map((t) => ({ ...t })),
    isActive: true,
    components: [
      {
        code: 'K1',
        title: params.position,
        description: `Indikator pengawasan ${params.position} pada kegiatan ${OFFICIAL_EVENT_NAME}.`,
        weight: 100,
        sortOrder: 0,
        items: params.items,
      },
    ],
  };
}

export const SEED_RUBRICS: RubricDraft[] = [
  // 1. Penanggung Jawab
  makePositionRubric({
    code: 'OPREC-PJ',
    position: 'Penanggung Jawab',
    description:
      'Rubrik pengawasan Penanggung Jawab Open Rekrutmen dan Open House.',
    items: [
      scaleItem(
        '1',
        'Ketepatan waktu kehadiran',
        '1. 0 - 25% panitia hadir tepat waktu sesuai waktu briefing panitia\n2. 26 - 50% panitia hadir tepat waktu sesuai waktu briefing panitia\n3. 51 - 75% panitia hadir tepat waktu sesuai waktu briefing panitia\n4. 76 - 100% panitia hadir tepat waktu sesuai waktu briefing panitia',
        0,
      ),
      scaleItem(
        '2',
        'Penampilan dan Kelengkapan Identitas Penanggung jawab\na. Berpakaian sopan\nb. Identitas/atribut lengkap\nc. Penggunaan identitas dengan baik\nd. Rapih dalam berpenampilan',
        '1. Jika hanya 1 sub terpenuhi\n2. Jika hanya 2 sub terpenuhi\n3. Jika hanya 3 sub terpenuhi\n4. Jika semua sub terpenuhi',
        1,
      ),
      scaleItem(
        '3',
        'Koordinasi dengan seluruh panitia, pihak luar, dan ketua pelaksana',
        '1. Jika koordinasi kurang\n2. Jika koordinasi cukup\n3. Jika koordinasi baik\n4. Jika koordinasi sangat baik',
        2,
      ),
      scaleItem(
        '4',
        'Kesigapan penanggung jawab dalam menghadapi hal-hal yang tak terduga',
        '1. >20 menit baru ditanggapi\n2. Jika dalam jangka waktu 15 menit baru ditanggapi\n3. Jika dalam jangka waktu 10 menit langsung ditanggapi\n4. Jika dalam jangka waktu 5 menit langsung ditanggapi',
        3,
      ),
      scaleItem(
        '5',
        'PJ bertanggung jawab atas pelaksanaan kegiatan',
        '1. Jika tidak bertanggung jawab\n2. Jika kurang bertanggung jawab\n3. Jika cukup bertanggung jawab\n4. Jika sangat bertanggung jawab',
        4,
      ),
      scaleItem(
        '6',
        'PJ memberi alternatif, solusi atas masalah yang ditemukan',
        '1. Jika tidak pernah sama sekali\n2. Jika masih kurang\n3. Jika sudah cukup\n4. Jika selalu memberi alternatif dan solusi',
        5,
      ),
    ],
  }),

  // 2. Steering Committee
  makePositionRubric({
    code: 'OPREC-SC',
    position: 'Steering Committee',
    description:
      'Rubrik pengawasan Steering Committee Open Rekrutmen dan Open House.',
    items: [
      scaleItem(
        '1',
        'Ketepatan waktu kehadiran',
        '1. 0 - 25% panitia hadir tepat waktu sesuai waktu briefing panitia\n2. 26 - 50% panitia hadir tepat waktu sesuai waktu briefing panitia\n3. 51 - 75% panitia hadir tepat waktu sesuai waktu briefing panitia\n4. 76 - 100% panitia hadir tepat waktu sesuai waktu briefing panitia',
        0,
      ),
      scaleItem(
        '2',
        'Koordinasi SC dengan seluruh panitia',
        '1. Jika koordinasi kurang\n2. Jika koordinasi cukup\n3. Jika koordinasi baik\n4. Jika koordinasi sangat baik',
        1,
      ),
      scaleItem(
        '3',
        'Penampilan dan Kelengkapan Identitas SC\na. Berpakaian sopan\nb. Identitas/atribut lengkap\nc. Penggunaan identitas dengan baik\nd. Rapih dalam berpenampilan',
        '1. Jika hanya 1 sub terpenuhi\n2. Jika hanya 2 sub terpenuhi\n3. Jika hanya 3 sub terpenuhi\n4. Jika semua sub terpenuhi',
        2,
      ),
      scaleItem(
        '4',
        'SC mengarahkan dan memberi pertimbangan dalam kegiatan',
        '1. Jika tidak pernah sama sekali\n2. Jika masih kurang\n3. Jika sudah cukup\n4. Jika selalu mengarahkan dan memberi pertimbangan',
        3,
      ),
      scaleItem(
        '5',
        'Kesigapan SC dalam menghadapi hal-hal yang tak terduga',
        '1. >20 menit baru ditanggapi\n2. Jika dalam jangka waktu 15 menit baru ditanggapi\n3. Jika dalam jangka waktu 10 menit langsung ditanggapi\n4. Jika dalam jangka waktu 5 menit langsung ditanggapi',
        4,
      ),
      scaleItem(
        '6',
        'SC memberi alternatif, solusi atas masalah yang ditemukan',
        '1. Jika tidak pernah sama sekali\n2. Jika masih kurang\n3. Jika sudah cukup\n4. Jika selalu memberi alternatif dan solusi',
        5,
      ),
    ],
  }),

  // 3. Ketua Pelaksana
  makePositionRubric({
    code: 'OPREC-KP',
    position: 'Ketua Pelaksana',
    description:
      'Rubrik pengawasan Ketua Pelaksana Open Recruitment dan Open House.',
    items: [
      scaleItem(
        '1',
        'Ketepatan waktu kehadiran Ketua Pelaksana',
        '1. 0 - 25% panitia hadir tepat waktu sesuai waktu briefing panitia\n2. 26 - 50% panitia hadir tepat waktu sesuai waktu briefing panitia\n3. 51 - 75% panitia hadir tepat waktu sesuai waktu briefing panitia\n4. 76 - 100% panitia hadir tepat waktu sesuai waktu briefing panitia',
        0,
      ),
      scaleItem(
        '2',
        'Koordinasi dan briefing persiapan Ketua Pelaksana\na. Pembukaan\nb. Absensi\nc. Penyampaian Informasi\nd. Penutup',
        '1. Jika hanya 1 sub briefing terpenuhi\n2. Jika hanya 2 sub briefing terpenuhi\n3. Jika hanya 3 sub briefing terpenuhi\n4. Jika semua sub briefing terpenuhi',
        1,
      ),
      scaleItem(
        '3',
        'Penampilan dan Kelengkapan Identitas Ketua Pelaksana\na. Berpakaian sopan\nb. Identitas/atribut lengkap\nc. Penggunaan identitas dengan baik\nd. Rapih dalam berpenampilan',
        '1. Jika hanya 1 sub terpenuhi\n2. Jika hanya 2 sub terpenuhi\n3. Jika hanya 3 sub terpenuhi\n4. Jika semua sub terpenuhi',
        2,
      ),
      scaleItem(
        '4',
        'Perlakuan Ketua Pelaksana terhadap peserta\na. Penggunaan bahasa yang baik dan sopan\nb. Tidak ada tindakan bullying\nc. Tidak ada perlakuan diskriminasi',
        '1. Jika tidak ada sub yang terpenuhi\n2. Jika hanya 1 sub terpenuhi\n3. Jika hanya 2 sub terpenuhi\n4. Jika semua sub terpenuhi',
        3,
      ),
      scaleItem(
        '5',
        'Kesigapan Ketua Pelaksana dalam menghadapi hal-hal yang tak terduga',
        '1. >20 menit baru ditanggapi\n2. Jika dalam jangka waktu 15 menit baru ditanggapi\n3. Jika dalam jangka waktu 10 menit langsung ditanggapi\n4. Jika dalam jangka waktu 5 menit langsung ditanggapi',
        4,
      ),
      scaleItem(
        '6',
        'Kerjasama dengan panitia lain',
        '1. >20 menit baru ditanggapi\n2. Jika dalam jangka waktu 15 menit baru ditanggapi\n3. Jika dalam jangka waktu 10 menit langsung ditanggapi\n4. Jika dalam jangka waktu 5 menit langsung ditanggapi',
        5,
      ),
    ],
  }),

  // 4. Sekretaris
  makePositionRubric({
    code: 'OPREC-SEK',
    position: 'Sekretaris',
    description:
      'Rubrik pengawasan Sekretaris Open Rekrutmen dan Open House.',
    items: [
      scaleItem(
        '1',
        'Kehadiran divisi sekretaris',
        '1. Jika kehadiran panitia < 40%\n2. Jika kehadiran panitia > 40-60%\n3. Jika kehadiran panitia > 60-80%\n4. Jika kehadiran panitia > 80-100%',
        0,
      ),
      scaleItem(
        '2',
        'Ketepatan waktu di awal acara',
        '1. Ketepatan kehadiran > 1 jam\n2. < 30 menit - 1 jam\n3. < 5 - 30 menit\n4. Tepat waktu',
        1,
      ),
      scaleItem(
        '3',
        'Notulensi kegiatan, presensi dan berita acara',
        '1. Bila kelengkapan dan ketepatan waktu penyebaran panitia tidak lengkap dan tidak tepat waktu lebih dari 1 jam atau jika lengkap tetapi tidak tepat waktu lebih dari 1 jam\n2. Jika lengkap, tetapi tidak tepat waktu antara 30 menit - 1 jam atau tidak lengkap tetapi tidak tepat waktu antara 30 menit - 1 jam\n3. Jika lengkap tetapi tidak tepat waktu antara 5-30 menit atau tidak lengkap tetapi tidak tepat waktu antara 5-30 menit\n4. Lengkap dan tepat waktu',
        2,
      ),
      scaleItem(
        '4',
        'Kerapihan administrasi\n- Arsip surat\n- Notulensi\n- Presensi rapat\n- Progress report',
        '1. Bila kelengkapan perapihan administrasi, jika tiga sub tidak terpenuhi\n2. Dua sub tidak terpenuhi\n3. Satu sub tidak terpenuhi\n4. Lengkap',
        3,
      ),
      scaleItem(
        '5',
        'Kerjasama sesama sekretaris',
        '1. Anggota divisi melaksanakan < 50%\n2. Anggota divisi melaksanakan 50% - 60%\n3. Anggota divisi melaksanakan 60% - 80%\n4. Anggota divisi melaksanakan > 90%',
        4,
      ),
      scaleItem(
        '6',
        'Pembagian tugas sekretaris',
        '1. Anggota divisi melaksanakan < 50%\n2. Anggota divisi melaksanakan 50% - 60%\n3. Anggota divisi melaksanakan 60% - 80%\n4. Anggota divisi melaksanakan > 90%',
        5,
      ),
    ],
  }),

  // 5. Bendahara
  makePositionRubric({
    code: 'OPREC-BEN',
    position: 'Bendahara',
    description:
      'Rubrik pengawasan Bendahara Open Rekrutmen dan Open House.',
    items: [
      scaleItem(
        '1',
        'Kehadiran divisi bendahara',
        '1. Jika kehadiran panitia < 40%\n2. Jika kehadiran panitia > 40-60%\n3. Jika kehadiran panitia > 60-80%\n4. Jika kehadiran panitia > 80-100%',
        0,
      ),
      scaleItem(
        '2',
        'Ketepatan dalam penggunaan dana',
        '1. <25% kesesuaian penggunaan dana dengan pagu\n2. 25%-49% kesesuaian penggunaan dana dengan pagu\n3. 50%-74% kesesuaian penggunaan dana dengan pagu\n4. 75%-100% kesesuaian penggunaan dana dengan pagu',
        1,
      ),
      scaleItem(
        '3',
        'Perapihan Keuangan:\na. Nota/bukti transaksi\nb. Berita acara pencairan dana\nc. Buku Besar\nd. Laporan Arus Kas',
        '1. Tiga sub tidak terpenuhi (hanya 1 sub)\n2. Dua sub tidak terpenuhi (hanya 2 sub)\n3. Satu sub tidak terpenuhi (hanya 3 sub)\n4. Lengkap (semua sub terpenuhi)',
        2,
      ),
      scaleItem(
        '4',
        'Kerjasama sesama bendahara',
        '1. Anggota divisi melaksanakan < 50%\n2. Anggota divisi melaksanakan 50% - 60%\n3. Anggota divisi melaksanakan 60% - 80%\n4. Anggota divisi melaksanakan > 90%',
        3,
      ),
      scaleItem(
        '5',
        'Pembagian tugas bendahara',
        '1. Anggota divisi melaksanakan < 50%\n2. Anggota divisi melaksanakan 50% - 60%\n3. Anggota divisi melaksanakan 60% - 80%\n4. Anggota divisi melaksanakan > 90%',
        4,
      ),
    ],
  }),

  // 6. Divisi Acara
  makePositionRubric({
    code: 'OPREC-ACARA',
    position: 'Divisi Acara',
    description:
      'Rubrik pengawasan Divisi Acara Open Rekrutmen dan Open House.',
    items: [
      scaleItem(
        '1',
        'Kehadiran divisi acara',
        '1. Presentasi kehadiran seluruh panitia divisi acara < 50%\n2. Presentasi kehadiran seluruh panitia divisi acara 50% - 60%\n3. Presentasi kehadiran seluruh panitia divisi acara 60% - 80%\n4. Presentasi kehadiran seluruh panitia divisi acara > 90%',
        0,
      ),
      scaleItem(
        '2',
        'MC menguasai audiens',
        '1. MC tidak melakukan kontak dengan peserta\n2. MC melakukan kontak langsung dengan peserta, namun lebih dari 50% peserta mengantuk dan mengobrol.\n3. MC melakukan kontak langsung dengan peserta dan kurang dari 50% peserta tidak mengantuk dan tidak mengobrol dan merespon perkataan MC.\n4. MC melakukan kontak langsung dengan peserta dan 50% peserta tidak mengantuk dan tidak mengobrol dan merespon perkataan MC.',
        1,
      ),
      scaleItem(
        '3',
        'MC memahami tema',
        '1. MC hanya menyebutkan tema acara satu kali diawal acara.\n2. MC hanya menyebutkan tema lebih dari satu kali.\n3. MC menyebutkan dan menjelaskan tema acara lebih dari satu kali.\n4. MC menyebutkan dan menjelaskan tema acara lebih dari satu kali serta meminta pendapat peserta tentang tema tersebut.',
        2,
      ),
      scaleItem(
        '4',
        'Materi sesuai TOR',
        '1. Point yang tersampaikan < 50%\n2. Point yang tersampaikan 50% - 60%\n3. Point yang tersampaikan 60% - 80%\n4. Point yang tersampaikan > 90%',
        3,
      ),
      scaleItem(
        '5',
        'Ketepatan waktu acara',
        "1. Keterlambatan acara > 60'\n2. Keterlambatan acara 30' < t < 60'\n3. Keterlambatan acara 20' < t < 30'\n4. Keterlambatan acara <= 20'",
        4,
      ),
      scaleItem(
        '6',
        'Kesesuaian acara dengan round down',
        '1. Point acara yang terlaksana < 50%\n2. Point acara yang terlaksana 50% - 60%\n3. Point acara yang terlaksana 60% - 80%\n4. Point acara yang terlaksana > 90%',
        5,
      ),
    ],
  }),

  // 7. Divisi Pubhum (Humas)
  makePositionRubric({
    code: 'OPREC-HUMAS',
    position: 'Divisi Pubhum',
    description:
      'Rubrik pengawasan Divisi Pubhum Open Rekrutmen dan Open House.',
    items: [
      scaleItem(
        '1',
        'Kehadiran divisi pubhum',
        '1. Presentasi kehadiran seluruh panitia divisi pubhum < 50%\n2. Presentasi kehadiran seluruh panitia divisi pubhum 50% - 60%\n3. Presentasi kehadiran seluruh panitia divisi pubhum 60% - 80%\n4. Presentasi kehadiran seluruh panitia divisi pubhum > 90%',
        0,
      ),
      scaleItem(
        '2',
        'Ketepatan waktu kehadiran humas',
        '1. Jika panitia hadir > 1 jam\n2. Jika panitia hadir < 30 menit - 1 jam\n3. Jika panitia hadir < 5 - 30 menit\n4. Tepat waktu',
        1,
      ),
      scaleItem(
        '3',
        'Komunikasi humas dengan pengisi acara',
        '1. Panitia humas tidak bisa memastikan waktu datangnya pemateri\n2. Panitia humas bisa memastikan pemateri datang meskipun pemateri telat dalam acara\n3. Panitia humas mampu memastikan pemateri datang pas acara\n4. Panitia humas dapat memastikan pemateri datang 30 menit sebelum acara',
        2,
      ),
      scaleItem(
        '4',
        'Penyebaran surat pada pihak terkait',
        '1. < 55% tersebarnya surat kepada seluruh pihak\n2. 55-69% tersebarnya surat kepada seluruh pihak\n3. 70-84% tersebarnya surat kepada seluruh pihak\n4. 85-100% tersebarnya surat kepada seluruh pihak',
        3,
      ),
      scaleItem(
        '5',
        'Penindaklanjutan surat yang sudah disebarkan kepada pihak terkait',
        '1. < 55% Surat sudah ditindak lanjuti\n2. 55-69% surat sudah ditindak lanjuti\n3. 70-84% surat sudah ditindak lanjuti\n4. 85-100% Surat sudah ditindak lanjuti',
        4,
      ),
      scaleItem(
        '6',
        'Pembagian tugas pubhum',
        '1. Anggota divisi melaksanakan < 50%\n2. Anggota divisi melaksanakan 50% - 60%\n3. Anggota divisi melaksanakan 60% - 80%\n4. Anggota divisi melaksanakan > 90%',
        5,
      ),
    ],
  }),

  // 8. Divisi Logistik
  makePositionRubric({
    code: 'OPREC-LOG',
    position: 'Divisi Logistik',
    description:
      'Rubrik pengawasan Divisi Logistik Open Rekrutmen dan Open House.',
    items: [
      scaleItem(
        '1',
        'Kehadiran divisi logistik',
        '1. Presentasi kehadiran seluruh panitia divisi logistik < 50%\n2. Presentasi kehadiran seluruh panitia divisi logistik 50% - 60%\n3. Presentasi kehadiran seluruh panitia divisi logistik 60% - 80%\n4. Presentasi kehadiran seluruh panitia divisi logistik > 90%',
        0,
      ),
      scaleItem(
        '2',
        'Ketepatan waktu di awal acara',
        '1. < 55% divisi logistik hadir setelah acara dimulai.\n2. 55 - 69% divisi logistik hadir 0 - 25 menit\n3. 70 - 85% divisi logistik hadir 30 menit\n4. 86 - 100% divisi logistik hadir 45 menit sebelum acara berlangsung',
        1,
      ),
      scaleItem(
        '3',
        'Kelengkapan data kebutuhan logistik',
        '1. Hanya 1 bidang/divisi/tim yang menyerahkan\n2. Hanya 3 bidang/divisi/tim yang menyerahkan\n3. Hanya 4 bidang/divisi/tim yang menyerahkan\n4. Semua bidang/divisi/tim',
        2,
      ),
      scaleItem(
        '4',
        'Ketersediaan peralatan dan perlengkapan yang diperlukan',
        '1. Kurangnya kebutuhan perlengkapan yang diperlukan > 4 bidang/divisi/tim\n2. Kurangnya kebutuhan perlengkapan yang diperlukan maks 4 bidang/divisi/tim\n3. Kurangnya kebutuhan perlengkapan yang diperlukan maks 2 bidang/divisi/tim\n4. Terpenuhinya semua kebutuhan perlengkapan dalam list bidang/divisi/tim',
        3,
      ),
      scaleItem(
        '5',
        'Kesigapan divisi logistik terhadap permasalahan terkait peralatan dan perlengkapan',
        '1. Telat >20 Menit dalam mempersiapkan keperluan\n2. Telat 20 Menit dalam mempersiapkan keperluan\n3. Telat 10 Menit dalam mempersiapkan keperluan\n4. Semua perlengkapan tersedia saat kegiatan berlangsung',
        4,
      ),
    ],
  }),

  // 9. Divisi PDD
  makePositionRubric({
    code: 'OPREC-PDD',
    position: 'Divisi PDD',
    description:
      'Rubrik pengawasan Divisi PDD Open Rekrutmen dan Open House.',
    items: [
      scaleItem(
        '1',
        'Kehadiran divisi D2',
        '1. Jika kehadiran panitia < 40%\n2. Jika kehadiran panitia > 40-60%\n3. Jika kehadiran panitia > 60-80%\n4. Jika kehadiran panitia > 80-100%',
        0,
      ),
      scaleItem(
        '2',
        'Penempatan kerja panitia',
        '1. 0-24% staff ditempatkan sesuai dengan kemampuan dan peralatan yang dimiliki\n2. 25-49% staff ditempatkan sesuai dengan kemampuan dan peralatan yang dimiliki\n3. 50-74% staff ditempatkan sesuai dengan kemampuan dan peralatan yang dimiliki\n4. 75% atau lebih staff ditempatkan sesuai dengan kemampuan dan peralatan yang dimiliki',
        1,
      ),
      scaleItem(
        '3',
        'Kesesuaian disain dengan konsep dan tema',
        '1. Desain tidak sesuai dengan konsep atau tema dan tidak menarik\n2. Desain sesuai dengan konsep atau tema tetapi tidak menarik\n3. Desain sesuai dengan konsep atau tema serta menarik\n4. Desain sesuai dengan konsep dan tema serta menarik',
        2,
      ),
      scaleItem(
        '4',
        'Pengarsipan dokumentasi',
        '1. Pengarsipan dokumentasi tersentralisasi pada 1 orang\n2. Pengarsipan dokumentasi tersentralisasi pada kurang dari 5 orang\n3. Pengarsipan dokumentasi tersentralisasi pada lebih 10 orang\n4. Pengarsipan dokumentasi tersentralisasi pada cukup banyak orang',
        3,
      ),
      scaleItem(
        '5',
        'Efektifitas dan efisiensi media web',
        '1. Penggunaan media kurang tepat sasaran, kurang menarik dan tidak diperbaharui sesuai kegiatan yang dilaksanakan\n2. Penggunaan media kurang tepat sasaran, kurang menarik tetapi diperbaharui sesuai kegiatan yang dilaksanakan\n3. Penggunaan media tepat sasaran, menarik tetapi tidak diperbaharui sesuai kegiatan yang dilaksanakan\n4. Penggunaan media tepat sasaran, menarik dan diperbaharui sesuai kegiatan yang dilaksanakan',
        4,
      ),
      scaleItem(
        '6',
        'Kesigapan panitia',
        '1. 0-24% permasalahan dapat diselesaikan\n2. 25-49% permasalahan dapat diselesaikan\n3. 50-74% permasalahan dapat diselesaikan\n4. 75% atau lebih permasalahan dapat diselesaikan',
        5,
      ),
    ],
  }),

  // 10. Divisi Konsumsi
  makePositionRubric({
    code: 'OPREC-KONS',
    position: 'Divisi Konsumsi',
    description:
      'Rubrik pengawasan Divisi Konsumsi Open Rekrutmen dan Open House.',
    items: [
      scaleItem(
        '1',
        'Kehadiran divisi konsumsi',
        '1. Jika kehadiran panitia < 40%\n2. Jika kehadiran panitia > 40-60%\n3. Jika kehadiran panitia > 60-80%\n4. Jika kehadiran panitia > 80-100%',
        0,
      ),
      scaleItem(
        '2',
        'Ketepatan dalam penggunaan biaya konsumsi',
        '1. <25% Kesesuaian penggunaan biaya dengan pagu\n2. 25%-49% Kesesuaian penggunaan biaya dengan pagu\n3. 50%-74% Kesesuaian penggunaan biaya dengan pagu\n4. 75%-100% Kesesuaian penggunaan biaya dengan pagu',
        1,
      ),
      scaleItem(
        '3',
        'Persiapan dan pengaturan menu makanan serta penjadwalannya',
        '1. Bila persiapan dan pengaturan menu makanan sesuai dan penjadwalan yang tepat waktu, jika tidak lengkap dan tidak tepat waktu lebih dari 1 jam atau jika lengkap tetapi tidak tepat waktu lebih dari 1 jam\n2. Jika lengkap, tetapi tidak tepat waktu antara 30 menit - 1 jam atau tidak lengkap tetapi tidak tepat waktu antara 30 menit - 1 jam\n3. Jika lengkap tetapi tidak tepat waktu antara 5-30 menit atau tidak lengkap tetapi tidak tepat waktu antara 5-30 menit\n4. Lengkap dan tepat waktu',
        2,
      ),
      scaleItem(
        '4',
        'Kerjasama sesama anggota',
        '1. Anggota divisi melaksanakan < 50%\n2. Anggota divisi melaksanakan 50% - 60%\n3. Anggota divisi melaksanakan 60% - 80%\n4. Anggota divisi melaksanakan > 90%',
        3,
      ),
      scaleItem(
        '5',
        'Pembagian tugas antar anggota',
        '1. Anggota divisi melaksanakan < 50%\n2. Anggota divisi melaksanakan 50% - 60%\n3. Anggota divisi melaksanakan 60% - 80%\n4. Anggota divisi melaksanakan > 90%',
        4,
      ),
    ],
  }),
];
