# Prompt bertahap: POS ORTUKILL + WhatsApp

Cara pakai: kirim **PROMPT DASAR** sekali, lalu satu fase per giliran. Lanjut hanya kalau tes fasenya lolos.

---

## PROMPT DASAR (kirim di awal)

Kamu melanjutkan repo POS yang sudah berjalan: React 19 + Vite + HeroUI + PWA, `server.ts` (Express, sinkron antar perangkat via SSE), dan Google Sheets lewat Apps Script.

Tujuan: admin tidak perlu keluar aplikasi untuk chat WhatsApp, cek stok, membuat order, dan mengirim nota. Kurir hanya melihat order miliknya dan menekan tombol status.

Aturan:
1. Kerjakan HANYA fase yang kuminta. Jelaskan file yang akan diubah sebelum mengubah.
2. Pakai ulang yang sudah ada: `OrderDeliveryView`, `PasteOrderModal`, `utils/parseWhatsAppOrder.ts` (`matchProductFromCatalog`), `customerBookService`, render nota PNG di `ReceiptModal`, `broadcastDataChange` + `/api/sync/stream`.
3. Jangan ubah struktur sheet. Penjualan ditulis ke `LOG_PENJUALAN` dengan Harga Biasa; ongkir ke `LAIN-LAIN`. Stok di dashboard dihitung dari log, jadi JANGAN potong stok secara manual.
4. Tidak ada blast/broadcast massal. Pesan hanya ke chat yang sedang dilayani.
5. Jangan menulis URL, kunci, atau sesi WhatsApp ke repo.
6. Server produksi jalan di PC/laptop milik toko (`npm run build && npm start`), bukan Cloud Run, dan semua harus gratis. Jangan pakai layanan berbayar. Pilih library yang mudah dipasang di Windows. Koneksi WhatsApp dites di PC itu, bukan di preview AI Studio.
7. Setiap fase diakhiri `npm run lint`, `npm run build`, dan langkah tes manual.

---

## FASE 0: Amankan dulu

- Tambah login PIN per pengguna dengan peran `admin` dan `kurir`. Semua `/api/*` kecuali health wajib login, dan peran dicek di server.
- Apps Script: `doGet` dan `doPost` menolak request tanpa secret (disimpan di Script Properties). Secret hanya diketahui server (env).
- Browser tidak boleh memanggil Apps Script langsung. Semua lewat server.
- Hapus URL Apps Script yang tertulis di `server.ts`, `gasApiService.ts`, `gas_config.json`, `.env.example`. Baca dari env.

Tes: request tanpa login atau tanpa secret ditolak; transaksi normal tetap masuk Sheets.

## FASE 1: Inbox WhatsApp

- Tambah Baileys di server (modul terpisah, `src/server/whatsapp/`). Tautkan lewat QR di halaman admin, auto-reconnect, sesi disimpan di disk permanen (di-gitignore).
- Simpan chat dan pesan di SQLite. Kirim pembaruan ke app lewat SSE yang sudah ada.
- Tab **Chat** (mobile-first): daftar chat, isi chat (teks, gambar, lokasi), balas.
- Hanya admin yang bisa mengakses.

Tes: pesan dari HP lain muncul di app, balasan sampai, sesi tetap hidup setelah server restart.

## FASE 2: Stok, order, nota di samping chat

- Panel **Cek Stok** di layar chat: cari nama/varian, tampilkan stok dan harga. Tombol **Kirim ke chat** dan **+ Order**. Kalau habis, sarankan produk sekategori yang masih ada.
- Tombol **Kirim Menu** (link menu dari pengaturan).
- **Buat Order** dari chat memakai alur transaksi yang sudah ada: pilih barang, alamat, ongkir, metode bayar.
- **Kirim Total** (teks) dan **Kirim Nota** (PNG nota yang sudah ada, plus caption berisi link ulasan Google). Tanpa download.
- Nota diterbitkan sebelum kurir berangkat. ID transaksi menjadi ID order. Order yang sama tidak boleh tercatat dua kali.
- Pindahkan buku pelanggan dari localStorage ke server, dikaitkan dengan nomor WA.

Tes: satu order dari chat sampai nota terkirim; cek satu baris per barang di `LOG_PENJUALAN`.

## FASE 3: Layar kurir

- Admin menugaskan order ke kurir.
- Kurir hanya melihat order miliknya: barang, total, alamat, tombol buka Maps. Tanpa akses chat bebas.
- Status: Antre, Jalan (OTW), Di Depan, Selesai. Tiap tombol mengirim pesan siap pakai ke pelanggan, teksnya bisa diubah di pengaturan.
- Catat jam tiap status. Setelah Selesai, kirim ucapan terima kasih sekali saja.

Tes: kurir A tidak bisa melihat order kurir B, termasuk lewat API.

## FASE 4: Otomatisasi

- Share location dari pelanggan menjadi jarak dari toko. Aturan ongkir gratis dibuat sebagai pengaturan (batas km dan minimal botol), jangan ditanam di kode.
- Saran barang otomatis dari teks chat memakai `matchProductFromCatalog`. Admin tetap harus mengonfirmasi.
