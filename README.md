<div align="center">

# PantauRubrik

**Platform Pengawasan Kepanitiaan Mahasiswa — Universitas Pendidikan Indonesia**

Pengisian rubrik dinamis, perhitungan skor otomatis, lampiran dokumentasi, tanda tangan digital, pengarsipan terpusat, dan ekspor laporan PDF resmi bernuansa merah, putih, dan emas.

[![Live Demo](https://img.shields.io/badge/Live-Vercel-B91C1C?style=for-the-badge&logo=vercel&logoColor=white)](https://pantau-rubrik-upitas.vercel.app)
[![React](https://img.shields.io/badge/React-19-1B1314?style=for-the-badge&logo=react&logoColor=61DAFB)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Supabase-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white)](https://supabase.com)

</div>

---

## Ringkasan

**PantauRubrik** dirancang untuk memudahkan proses pengawasan kepanitiaan mahasiswa UPI dari laptop maupun ponsel. Pengelola dapat menambah, mengedit, menonaktifkan, atau menghapus jenis rubrik beserta komponen, indikator, dan rumus penilaian secara langsung melalui antarmuka web tanpa mengubah kode. Pengawas cukup memilih rubrik, mengisi identitas dan skor, mengunggah bukti dokumentasi, menuliskan temuan evaluasi, membubuhkan tanda tangan digital, lalu menyimpan arsip sekaligus mengunduh laporan PDF siap cetak.

---

## Fitur Utama

- **Pengelolaan Rubrik Dinamis (Admin/Pengelola)**
  - Tambah, ubah, aktifkan/nonaktifkan, dan hapus jenis rubrik (contoh bawaan: Rubrik A, B, dan C).
  - Setiap rubrik mendukung banyak komponen, indikator, bobot, jenis input (`scale_1_4`, `scale_1_5`, `numeric`, `checkbox`), panduan penilaian, batas lulus, dan rentang predikat.
  - Pilihan rumus otomatis: **Rata-rata Berbobot per Komponen**, **Skor Berbobot per Butir**, **Akumulasi Total / Skor Maksimal**, **Rata-rata Sederhana**, serta **Ekspresi Kustom** dengan parser aritmatika aman (tanpa `eval`).
- **Pengisian & Perhitungan Otomatis**
  - Kolom identitas wajib: Nama lengkap pengisi, NIM, tanggal pengisian, serta nama kepanitiaan/kegiatan.
  - Perhitungan nilai akhir, rincian per komponen, progres kelengkapan, dan predikat diperbarui secara langsung saat skor diisi.
- **Dokumentasi, Catatan & Tanda Tangan Digital**
  - Unggah bukti foto atau PDF pendukung (JPEG, PNG, WebP, PDF) beserta keterangan singkat.
  - Kolom catatan umum, temuan lapangan, saran/rekomendasi, serta catatan per butir indikator.
  - Kanvas tanda tangan digital responsif (mouse & layar sentuh) yang otomatis tertanam ke dokumen laporan dan PDF.
- **Arsip Laporan & Ekspor PDF**
  - Hasil pengisian tersimpan rapi dengan *snapshot* rubrik saat pengisian sehingga perubahan rubrik di masa depan tidak merusak laporan lama.
  - Pencarian dan filter arsip berdasarkan kata kunci maupun jenis rubrik.
  - Pratinjau laporan resmi dan ekspor PDF otomatis (`jsPDF` + `jsPDF-AutoTable`).
- **Antarmuka Bernuansa UPI, Mode Gelap & Animasi**
  - Palet merah, putih, dan emas dengan latar pola geometris serta fotografi **Gedung Bumi Siliwangi (Villa Isola)** dan arsitektur pelataran kampus.
  - Toggle **Mode Gelap / Terang** tersimpan otomatis di browser (`localStorage`).
  - Animasi halus berbasis **`motion/react`**: efek 3D tilt (maks. 8°), parallax kursor & scroll, pantulan cahaya emas pada foto Gedung Isola, animasi judul per kata, angka statistik menghitung naik, tombol utama *magnetic*, kartu rubrik interaktif, dan garis bawah navigasi bergeser halus. Efek kursor otomatis dimatikan di perangkat sentuh dan menghormati `prefers-reduced-motion`.
- **Autentikasi & Hak Akses**
  - Masuk menggunakan akun Google melalui Firebase Authentication.
  - Verifikasi token JWT (RS256) di sisi server menggunakan modul bawaan **`node:crypto`** dan sertifikat publik resmi Google (tanpa ketergantungan runtime `firebase-admin` / `jose`).
  - Pemisahan peran **`admin`** (mengelola seluruh rubrik dan melihat/menghapus seluruh arsip) dan **`pengawas`** (mengisi rubrik dan mengelola arsip milik sendiri).

---

## Tools & Teknologi yang Digunakan

### Frontend & UI
| Teknologi | Versi | Fungsi |
| :--- | :---: | :--- |
| **React** & **React DOM** | `^19.0.1` | Library antarmuka berbasis komponen dan hooks |
| **TypeScript** | `^7.0.2` | Keamanan tipe statis untuk frontend & backend |
| **Vite** | `^8.3.0` | Bundler dan development server cepat |
| **Tailwind CSS** (`@tailwindcss/vite`) | `^4.3.3` | Styling utility-first, dukungan mode gelap `@custom-variant dark` |
| **Motion** (`motion/react`) | `^15.0.3` | Animasi 3D tilt, parallax scroll/kursor, *layoutId*, *spring*, dan *scroll reveal* |
| **Lucide React** | `^0.546.0` | Ikon antarmuka yang ringan dan konsisten |
| **jsPDF** & **jsPDF-AutoTable** | `^4.2.1` / `^5.0.9` | Pembuatan laporan pengawasan dalam format PDF langsung di browser |

### Backend, API & Validasi
| Teknologi | Versi | Fungsi |
| :--- | :---: | :--- |
| **Express.js** | `^4.21.2` | Routing REST API (`/api/*`) bersama untuk server lokal maupun serverless Vercel |
| **Vercel Serverless Functions** | Native ESM | Menjalankan backend Express di produksi melalui `/api/index.ts` dan `vercel.json` |
| **Zod** | `^4.6.7` | Validasi skema payload request untuk rubrik, laporan, dan lampiran |
| **Node.js `node:crypto`** | Built-in | Verifikasi kriptografi RS256 token ID Firebase terhadap sertifikat X.509 Google |
| **tsx** | `^4.21.0` | Menjalankan server TypeScript (`server.ts`) dan unit test (`node:test`) |
| **dotenv** | `^17.2.3` | Memuat variabel lingkungan dari file `.env` saat pengembangan |

### Database & Autentikasi
| Teknologi | Versi | Fungsi |
| :--- | :---: | :--- |
| **PostgreSQL** (`pg`) | `^8.23.1` | Basis data relasional (Supabase PostgreSQL / Cloud SQL PostgreSQL) |
| **Drizzle ORM** & **Drizzle Kit** | `^0.45.4` / `^0.31.11` | Definisi skema tipe-aman, relasi, kueri SQL, dan sinkronisasi skema (`db:push`) |
| **Firebase Authentication** (`firebase`) | `^13.5.1` | Login Google (OAuth popup) di sisi klien |

### Pengujian & Deployment
| Tool | Fungsi |
| :--- | :--- |
| **Node Test Runner** (`node:test` + `tsx`) | Unit test logika perhitungan skor (`scoring.test.ts`) dan verifikasi JWT (`firebase-admin.test.ts`) |
| **GitHub** | Version control dan sumber deployment otomatis |
| **Vercel** | Hosting frontend statis (`dist/`) dan API serverless (`/api/index.ts`) |
| **Supabase** | Penyedia database PostgreSQL eksternal (via *Session pooler* IPv4/SSL) |
| **Google Cloud SQL** | Dukungan database bawaan ketika dijalankan di lingkungan AI Studio / Cloud Run |

---

## Struktur Proyek

```text
├── api/
│   └── index.ts                  # Entrypoint Vercel Serverless Function (re-export apiApp)
├── public/
│   └── assets/aistudio/          # Pola geometris latar belakang
├── src/
│   ├── apiApp.ts                 # Definisi seluruh endpoint REST API Express
│   ├── App.tsx                   # Shell navigasi, mode gelap, beranda, dan routing tampilan
│   ├── index.css                 # Konfigurasi Tailwind v4, palet UPI, pola latar, dan CSS cetak
│   ├── main.tsx                  # Titik masuk React
│   ├── assets/images/            # Foto Gedung Bumi Siliwangi (Villa Isola) & pelataran kampus
│   ├── components/
│   │   ├── ArchiveList.tsx       # Daftar, pencarian, dan filter arsip laporan
│   │   ├── InteractiveCard.tsx   # Kartu rubrik dengan efek hover lift, 3D tilt, & spotlight
│   │   ├── RubricBuilder.tsx     # Editor dinamis kelola rubrik, komponen, butir, & rumus
│   │   ├── RubricFiller.tsx      # Formulir pengisian rubrik & kalkulator nilai real-time
│   │   ├── SignaturePad.tsx      # Kanvas tanda tangan digital
│   │   ├── SubmissionReportView.tsx # Pratinjau dokumen laporan resmi & tombol cetak/PDF
│   │   └── motion/
│   │       ├── MotionPrimitives.tsx # Komponen motion/react (Isola showcase, parallax, magnetic, dll.)
│   │       └── useFinePointer.ts # Deteksi pointer desktop untuk mematikan efek kursor di HP
│   ├── db/
│   │   ├── drizzle.config.ts     # Konfigurasi Drizzle Kit (DATABASE_URL atau Cloud SQL)
│   │   ├── index.ts              # Pool PostgreSQL lazy + deteksi SSL otomatis
│   │   ├── queries.ts            # Operasi CRUD database, seed otomatis, & daftar admin
│   │   ├── schema.ts             # Skema 6 tabel PostgreSQL & relasi Drizzle
│   │   └── seedData.ts           # Data awal Rubrik A, B, dan C
│   ├── lib/
│   │   ├── fileUtils.ts          # Pembacaan dan validasi file lampiran
│   │   ├── firebase.ts           # Inisialisasi Firebase Client Auth
│   │   ├── firebase-admin.ts     # Verifikasi JWT Firebase RS256 berbasis node:crypto
│   │   ├── firebase-admin.test.ts# Unit test verifikasi token Firebase
│   │   ├── pdfExport.ts          # Generator laporan PDF (jsPDF + AutoTable)
│   │   ├── scoring.ts            # Mesin hitung skor & parser rumus aman
│   │   ├── scoring.test.ts       # Unit test mesin perhitungan skor
│   │   └── types.ts              # Tipe TypeScript bersama
│   └── middleware/
│       └── auth.ts               # Middleware autentikasi Bearer token
├── server.ts                     # Server lokal/AI Studio (Express + Vite middleware)
├── vercel.json                   # Konfigurasi rewrite API & SPA di Vercel
├── vite.config.ts                # Konfigurasi Vite + salin aset src/assets ke dist
├── .env.example                  # Contoh variabel lingkungan (tanpa rahasia)
└── package.json                  # Dependensi dan skrip proyek
```

---

## Ringkasan API

| Method | Endpoint | Akses | Deskripsi |
| :---: | :--- | :---: | :--- |
| `GET` | `/api/health` | Publik | Cek status server & status koneksi database (tanpa mengekspos kredensial) |
| `GET` | `/api/stats` | Publik | Jumlah rubrik aktif, butir indikator, dan laporan terarsip |
| `GET` | `/api/rubrics` | Publik | Daftar rubrik lengkap (auto-seed Rubrik A/B/C saat database masih kosong) |
| `GET` | `/api/rubrics/:id` | Publik | Detail satu rubrik beserta komponen dan indikator |
| `POST` | `/api/rubrics` | Admin | Menambahkan jenis rubrik baru |
| `PUT` | `/api/rubrics/:id` | Admin | Memperbarui rubrik beserta komponen dan indikator |
| `DELETE` | `/api/rubrics/:id` | Admin | Menghapus rubrik (ditolak jika sudah memiliki arsip laporan) |
| `GET` | `/api/me` | Login | Sinkronisasi dan pengambilan profil pengguna serta peran |
| `GET` | `/api/submissions` | Login | Daftar arsip (admin melihat semua, pengawas melihat milik sendiri) |
| `POST` | `/api/submissions` | Login | Menyimpan laporan baru (skor dihitung ulang di server untuk integritas data) |
| `GET` | `/api/submissions/:id` | Login | Detail lengkap laporan beserta lampiran dan tanda tangan |
| `DELETE` | `/api/submissions/:id` | Login | Menghapus laporan sesuai hak akses |

---

## Skema Database (6 Tabel PostgreSQL)

1. **`users`** — profil pengguna terautentikasi dan peran (`admin` / `pengawas`).
2. **`rubrics`** — metadata rubrik, rumus perhitungan, batas lulus, dan rentang predikat.
3. **`rubric_components`** — pengelompokan komponen dan bobot dalam setiap rubrik.
4. **`rubric_items`** — butir indikator, panduan, jenis input, skor min/maks, dan bobot.
5. **`submissions`** — hasil pengisian, *snapshot* rubrik, nilai akhir, catatan, dan tanda tangan digital.
6. **`submission_attachments`** — bukti foto atau file pendukung yang terhubung ke laporan.

---

## Menjalankan di Lokal

1. **Pasang dependensi**
   ```bash
   npm install
   ```
2. **Atur variabel lingkungan** (buat file `.env` berdasarkan `.env.example`):
   ```env
   DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/postgres?sslmode=require"
   ```
3. **Dorong skema tabel ke PostgreSQL**
   ```bash
   npm run db:push
   ```
4. **Jalankan server pengembangan**
   ```bash
   npm run dev
   ```
   Buka `http://localhost:3000`. Data awal Rubrik A, B, dan C akan terisi otomatis saat pertama kali diakses.

### Skrip Tersedia

| Perintah | Keterangan |
| :--- | :--- |
| `npm run dev` | Menjalankan server pengembangan (`tsx server.ts` + Vite middleware) |
| `npm run build` | Membangun aset produksi frontend ke `dist/` |
| `npm run start` | Menjalankan server Express produksi |
| `npm run lint` | Pemeriksaan tipe TypeScript (`tsc --noEmit`) |
| `npm run db:push` | Menerapkan skema `src/db/schema.ts` ke database PostgreSQL |
| `npx tsx --test src/lib/*.test.ts` | Menjalankan unit test perhitungan skor dan verifikasi token |

---

## Deployment ke Vercel + Supabase

1. **Database (Supabase)**
   - Buat project PostgreSQL baru di Supabase.
   - Jalankan `npm run db:push` (atau buat tabel melalui **SQL Editor** Supabase sesuai `src/db/schema.ts`).
   - Klik **Connect → Connection string → Method: Session pooler**, lalu salin URL `postgresql://...` dan ganti `[YOUR-PASSWORD]` dengan password database asli.
2. **Variabel Lingkungan (Vercel)**
   - Buka **Project Settings → Environment Variables**, tambahkan:
     - `DATABASE_URL` (wajib) — URL *Session pooler* dari Supabase.
     - *(Opsional, jika memakai proyek Firebase sendiri)*: `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`, serta `FIREBASE_PROJECT_ID`.
   - Deploy atau **Redeploy** dari GitHub.
3. **Domain Login Google (Firebase)**
   - Buka **Firebase Console → Authentication → tab Settings → Authorized domains → Add domain**.
   - Tambahkan domain Vercel Anda (contoh: `pantau-rubrik-upitas.vercel.app`, tanpa `https://`).
4. **Verifikasi**
   - Kunjungi `/api/health` untuk memastikan respons `{"ok":true,"dbConfigured":true,"dbMode":"database_url"}`.

---

## Catatan Keamanan & Pengoperasian

- Seluruh impor relatif internal backend menggunakan ekstensi `.js` agar kompatibel dengan runtime **Node.js ESM** di Vercel.
- Jangan pernah menyimpan `DATABASE_URL`, password database, atau kredensial privat di dalam repository GitHub.
- Pada paket Hobby/Pro Vercel, batas ukuran body request API adalah sekitar **4,5 MB**, sehingga disarankan mengunggah lampiran foto berukuran wajar/terkompresi.

---

<div align="center">
  Dibuat untuk mendukung pengawasan kepanitiaan mahasiswa <strong>Universitas Pendidikan Indonesia</strong>.
</div>
