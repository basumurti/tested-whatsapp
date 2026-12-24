Buka lagi repo POS lama `basumurti/ortukill-orang-tua-keliling-` dan jadikan itu BASIS. `basumurti/tested-whatsapp` hanya sumber potongan kode WhatsApp, login, chat, dan kurir. Jangan menulis ulang POS.

ATURAN
- Kerjakan SATU langkah per giliran, lalu berhenti dan tunggu aku.
- Server jalan di PC Windows toko, bukan Cloud Run. Semua gratis. `npm install` harus berhasil tanpa flag tambahan.
- Tidak ada blast massal.
- Jangan menulis URL Apps Script, secret, sesi WhatsApp, atau database ke repo.
- Tes pakai SALINAN Google Sheets dan nomor WA tes.

LANGKAH 1: Login dan peran
Pindahkan login PIN (admin/kurir) ke repo lama. Semua /api wajib login, peran dicek di server. Fitur lama (Kasir, Stok, Laporan, Buku Kas, Nota, Shift, Promo, Harga Merah, offline, PWA) harus tetap jalan.

LANGKAH 2: Apps Script milikku
JANGAN pakai docs/apps-script-secure.gs: susunan kolomnya salah. Apps Script yang kupakai isinya sama dengan hasil `generateEnhancedGoogleAppsScriptCode()` di `src/services/gasCodeGenerator.ts` repo lama (sudah dicek), jadi ubah di generator itu. Pertahankan semua fungsi, nama sheet, dan kolomnya. Cukup tambahkan pengecekan secret (Script Properties) di doGet dan doPost, dan sesuaikan server supaya mengirim secret itu. Hapus URL yang tertulis di kode; browser tidak boleh memanggil Apps Script langsung. Kalau ada perbedaan antara script-ku dan aplikasi, laporkan dulu sebelum mengubah.

LANGKAH 3: WhatsApp
Masukkan `@whiskeysockets/baileys` ke dependencies di package.json. Pindahkan modul WhatsApp dan tab Chat. Pesan yang gagal terkirim harus terlihat jelas dan bisa dikirim ulang. Tampilkan teks, lokasi, dan gambar masuk.

LANGKAH 4: Stok, order, nota, rekomendasi di chat
Stok dan harga WAJIB dari Google Sheets (alur sinkron lama), bukan katalog contoh di SQLite. Order dari chat memakai alur transaksi lama, nota memakai ReceiptModal lama.

Rekomendasi produk saat admin menambah barang ke order:
- Kalau barang habis: tampilkan maksimal 3 pengganti yang stoknya ada, sekategori, ukuran dan harga paling dekat.
- Kalau barang ada: tampilkan maksimal 3 "sering dibeli bareng" dari riwayat penjualan. Kalau datanya belum cukup, tampilkan yang paling laris di kategori itu.
- Hanya terlihat oleh admin. Tidak otomatis masuk order atau terkirim ke pelanggan; admin yang menekan "+ Order" atau "Kirim ke chat".

LANGKAH 5: Kurir
Pindahkan layar kurir. Kurir hanya melihat order miliknya, dengan tombol OTW, Di Depan, Selesai yang mengirim pesan siap pakai.

SETIAP LANGKAH: jalankan lint dan build, sebutkan file yang berubah, dan beri langkah tes manual. Jangan bilang fitur jalan kalau belum dites.
