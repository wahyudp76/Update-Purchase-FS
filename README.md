# Monitor Order PR & PO — Purchase Dashboard

[Dashboard FS](https://wahyudp76.github.io/Update-Purchase-FS/) · GitHub Pages, HTML/CSS/JavaScript tanpa build. `index.html` membaca tab **Response** pada spreadsheet **Data Reservasi PR dan PO** lewat Google Visualization (GViz). `Code.gs` adalah backend terpisah untuk menulis data.

## Membaca indikator

Satu order = satu baris setelah deduplikasi isi identik, bukan jumlah barang atau nomor PO unik. Satu baris dapat berisi banyak item. Nomor PO yang sama bisa mencakup beberapa order.

| Tipe | Identitas awal wajib | Urutan proses berikutnya |
| --- | --- | --- |
| PR MANUAL | Nomor PR | Approval 1 → Approval 2 → Penawaran → PO |
| MO | Nomor Reservasi | Approval 1 → Approval 2 → PR → Penawaran → PO |
| CAPEX | NO CAPEX dari budgeting | Approval 1 → Approval 2 → PR → Penawaran → PO |

- **Overview** dan **Status & Approval** membagi seluruh hasil filter menjadi empat tahap: menunggu PR, menunggu approval, siap penawaran, PO terbit. Urutan pemeriksaan mengikuti tipe. **PO Terbit** mensyaratkan PR, kedua approval, dan PO; bukan bukti penerimaan barang.
- **Kartu alur per tipe** menghitung satu titik tertahan per order aktif. Barang diterima dan order batal tidak perlu ditindaklanjuti. Barang sebagian masih aktif. Setelah PO terbit, tindak lanjutnya adalah kedatangan. MO lama tanpa reservasi tetapi sudah memiliki PR atau Approval 1 tidak dianggap tertahan di reservasi.
- **Jenis Order** menganalisis barang dan kuantitas, **Tipe Order** membandingkan mekanisme pengadaan, **Per Divisi** membandingkan PG2/FM4/OP2. Keperluan Order adalah kategori penggunaan barang, bukan tipe pengadaan.
- Filter global (tombol Filter di setiap halaman kecuali Kualitas Data): divisi, status kedatangan, keperluan, tipe, periode. Klik kartu atau grafik interaktif untuk daftar order. **Tabel Detail** menambahkan pencarian, filter lokal, pengurutan dan paginasi. CSV dari tab ini memuat semua halaman hasil pencarian (14 kolom); dari Follow-up Center mengikuti pencarian dan filter daftar aktif, dari tab lain mengikuti filter global.
- **Kualitas Data** memeriksa seluruh data, terlepas dari filter Overview. Jumlah temuan berbeda dari jumlah baris terdampak. Error, warning, dan info perlu ditinjau; misalnya umur >90 hari adalah informasi operasional, bukan otomatis kesalahan input. Tidak ada koreksi data otomatis.

### Phase 1 · Follow-up Center

Halaman Overview menampilkan empat KPI, progres pengadaan, umur order aktif dan lima prioritas berdasarkan umur, diikuti grafik analisis. **Lihat semua** membuka [Follow-up Center](https://wahyudp76.github.io/Update-Purchase-FS/?tab=follow). Urutan ini tidak mengukur urgensi operasional atau keterlambatan terhadap ETA. Umur tak diketahui ditempatkan terakhir. Chip aging menghitung order aktif dalam filter global, sedangkan jumlah hasil daftar juga mengikuti pencarian dan kendala. **Reset daftar** tidak menghapus filter global.

- Buka nama barang, tombol **Detail** atau ikon mata untuk melihat nomor, status, timeline, daftar barang dan keterangan. Timeline mencerminkan kelengkapan saat ini, bukan histori bertanggal. Penerimaan sebagian memprioritaskan pemeriksaan sisa pengiriman.
- Tekan nomor untuk menyalin atau pilih **Salin detail**. Pesan follow-up dapat disunting dan disalin; catatan internal tidak disertakan otomatis. **Buka WhatsApp** menyerahkan teks yang tampil ke WhatsApp melalui tautan. Periksa informasi sebelum membuka tautan, lalu pilih penerima dan kirim secara manual. Draf tidak disimpan.
- Pada HP gunakan navigasi bawah dan **Menu** untuk modul lainnya. Di Tabel Detail, **Tampilkan tabel** mengembalikan tampilan kolom dan pengurutan. CSS responsif berada di `phase.css`; samakan versi URL stylesheet di `index.html` dan `sw.js` saat mengubahnya.
- Tidak ada penambahan kolom, login maupun perubahan Apps Script 3.3 untuk fase ini.

### Aging Order

Umur = hari sejak Tanggal Input Reservasi (cadangan: Timestamp), bukan lama di tahap saat ini. Default aman 0–13 hari, warning 14–29, kritis ≥30. Ubah ambang 1–365 hari di Aging Order; tersimpan di `localStorage` per perangkat. Jika ambang sama, langsung masuk kritis. Overview menjumlahkan warning dan kritis, sedangkan grafik dan tab Aging memisahkan keduanya. Umur tidak diketahui tidak dihitung aman. Filter divisi lokal Aging tidak mengubah Overview. Opsi menampilkan barang datang tidak memasukkannya ke warning/kritis.

**Durasi antar tahap (opsional).** Untuk menampilkan rata-rata dan jumlah sampel pada Aging, gunakan kolom tanggal aktual `dd/mm/yyyy` berikut di Response: `Tanggal Reservasi` (MO), `Tanggal Approval 1`, `Tanggal Approval 2`, `Tanggal PR`, `Tanggal PO`, `Tanggal Kedatangan`. Awal = `Tanggal Input Reservasi`. Dashboard membaca pasangan tahap berurutan sesuai tipe dengan dua tanggal valid, tidak terbalik dan tidak di masa depan. Contoh: PR 05/10 dan PO 10/10 pada MO menghasilkan 5 hari PR → PO. Aktifkan **Tampilkan yang sudah datang** untuk menyertakan riwayat penerimaan. Tanpa pasangan valid panel disembunyikan. Kolom ini dibaca saja; tidak ada pencatatan otomatis atau pengisian mundur. Interval menuju PO mencakup proses penawaran, bukan waktu vendor secara terpisah.

## Data dan sinkronisasi

13 header utama (pemetaan berdasarkan nama, bukan urutan):

- `Tanggal Input Reservasi` (dd/mm/yyyy), `Divisi`, `Jenis Order` (satu item per baris), `Keperluan Order`, `Tipe Order`.
- `Nomor Reservasi`, `Nomor PR`, `NO CAPEX`, `Nomor PO`. Kewajiban nomor awal mengikuti tabel alur.
- `Approval 1`, `Approval 2` (Sudah/Belum), `Status Kedatangan` (Sudah/Proses/Belum), `Keterangan`. Nilai historis di luar pilihan ditampilkan saat edit. `Timestamp` opsional untuk data lama.

Baca saat halaman dibuka, saat Sync dan setelah simpan/hapus. **Tidak ada polling lima menit.** Batas waktu baca 20 detik, tulis 30 detik. Saat gagal, tampilan mempertahankan data terakhir atau snapshot tertanam. Edit/hapus membutuhkan data live; jika lebih dari 60 detik disinkronkan ulang. Jika data berubah, tutup form dan pilih ulang setelah Sync.

**Batas privasi:** GViz harus dapat dibaca browser tanpa login. Snapshot yang tertanam dalam HTML juga dapat dibaca publik. Untuk data internal, gunakan layanan baca terautentikasi dan hilangkan snapshot sensitif sebelum publikasi. Jangan menyimpan rahasia dalam repo, URL, atau HTML.

## Deployment

1. **Frontend**: GitHub Pages dari `main` / root. `manifest.webmanifest`, `icons/`, `browserconfig.xml` dan `sw.js` mendukung instalasi PWA. Halaman network-first, aset cache-first, data spreadsheet tidak di-cache oleh service worker. Naikkan versi `CACHE` saat merilis perubahan. Untuk preview lokal: `python3 -m http.server 8000`. Halaman lokal tetap mengarah ke produksi; jangan uji tulis pada data asli.
2. **Backend terpisah**: publikasi GitHub Pages tidak memperbarui Apps Script. Di proyek Apps Script yang sudah terhubung, salin `Code.gs`.
3. Pilih **Deploy → Manage deployments → Edit → New version → Deploy** pada deployment yang sama agar URL tetap. Pastikan akun eksekusi hanya memiliki akses yang dibutuhkan dan batasi akses web app sesuai kebijakan organisasi. Cek GET URL deployment menunjukkan versi `3.3`. Tidak perlu menjalankan migrasi. Nonaktifkan deployment lama yang tidak lagi digunakan.
Backend membatasi tujuan, nama kolom dan referensi baris. Penggantian tujuan lewat parameter URL tidak didukung. Jika pindah sumber, sesuaikan `SHEET_ID`, `SHEET_NAME`, `DEFAULT_SCRIPT_URL` di frontend dan pasangan `SHEET_ID_FALLBACK`, `SHEET_NAME_FALLBACK` di backend.

## Pengujian

`node --test` (Node.js 20+, tanpa dependensi). Pengujian memakai data simulasi dan snapshot lokal tanpa memanggil spreadsheet. Untuk uji integrasi tulis, pakai spreadsheet salinan dan deployment Apps Script pengujian.
