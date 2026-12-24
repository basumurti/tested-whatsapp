# Perbaikan POS ORTUKILL (urut dari yang paling penting)

Basis: repo POS lama `basumurti/ortukill-orang-tua-keliling-`. Repo `basumurti/tested-whatsapp` hanya sumber potongan kode WhatsApp, login, chat, dan kurir. Jangan menulis ulang POS.

## ATURAN
- Kerjakan SATU langkah per giliran, lalu berhenti dan tunggu aku.
- Server jalan di PC Windows toko, bukan Cloud Run. Semua gratis. `npm install` harus berhasil tanpa flag tambahan.
- Tidak ada blast massal.
- Jangan menulis URL Apps Script, secret, sesi WhatsApp, atau database ke repo.
- Tes pakai SALINAN Google Sheets dan nomor WA tes.
- Setiap langkah: jalankan lint dan build, sebutkan file yang berubah, beri langkah tes manual. Jangan bilang fitur jalan kalau belum dites.

## SUDAH ADA (pertahankan, jangan dibuat ulang)
Kasir dan keranjang, Harga Merah, promo, tempel order WA, buku pelanggan, order & kirim, nota PNG, edit/void nota, stok, restock, opname, audit stok, laporan dan target, buku kas, tutup shift, ekspor CSV, antrean offline, sinkron antar perangkat, PWA.

## PRIORITAS 1: Wajib
LANGKAH 1: Login PIN dan peran admin/kurir. Semua /api wajib login, peran dicek di server.

LANGKAH 2: Kunci Apps Script. Script yang kupakai sama dengan hasil `generateEnhancedGoogleAppsScriptCode()` di `src/services/gasCodeGenerator.ts` (sudah dicek). JANGAN pakai docs/apps-script-secure.gs, kolomnya salah. Pertahankan semua fungsi, sheet, dan kolom. Tambah pengecekan secret (Script Properties) di doGet dan doPost, server mengirim secret itu, hapus URL dari kode, browser tidak memanggil Apps Script langsung.

LANGKAH 3: WhatsApp. Tambahkan `@whiskeysockets/baileys` ke dependencies. Tab Chat: teks, lokasi, gambar masuk; balas; pesan gagal terlihat jelas dan bisa dikirim ulang.

LANGKAH 4: Cek stok, buat order, Kirim Total, Kirim Nota, dan Kirim Menu di samping chat. Stok dan harga WAJIB dari Google Sheets. Pakai alur transaksi dan ReceiptModal lama. Order yang sama tidak boleh tercatat dua kali.

## PRIORITAS 2: Operasional kurir
LANGKAH 5: Layar kurir, hanya order miliknya. Tombol OTW, Di Depan, Selesai mengirim pesan siap pakai dan mencatat jam.

LANGKAH 6: Pendapatan kurir dan kantor (kartu terpisah, per hari dan per kurir).
- Kurir mendapat potongan Rp5.000 per botol dari toko.
- Anggur, vodka botol besar, whisky, rum, soju: selisih (Harga Merah - Harga Biasa) untuk kurir.
- Bir, semua RTD, dan arak: selisih untuk kantor, cukup tampil di aplikasi.
- Yang ditulis ke LOG_PENJUALAN tetap Harga Biasa.
- Sebelum mengerjakan, TANYA aku: apakah Rp5.000 per botol juga berlaku untuk bir, RTD, dan arak?

## PRIORITAS 3: Kenyamanan
LANGKAH 7: Alarm order/chat baru yang berulang sampai ditekan "Terima" (durasi, nada, volume, getar, tombol tes). Hanya berbunyi selama aplikasi terbuka, jelaskan itu di layar.

LANGKAH 8: Pengaturan per tab: Toko (alamat dan titik Kediri, link menu dan ulasan), Jam & Ongkir (jam buka, balasan otomatis, tarif per km, syarat gratis ongkir), Pesan Otomatis, Pengguna, Koneksi & Backup database.

LANGKAH 9: Rekomendasi produk (hanya terlihat admin). Habis: maksimal 3 pengganti sekategori yang stoknya ada. Ada: maksimal 3 "sering dibeli bareng" dari riwayat penjualan.

## PRIORITAS 4: Nanti
LANGKAH 10: Jarak otomatis dari share location, saran barang dari teks chat (admin tetap konfirmasi).

LANGKAH 11: Rapikan kerumitan tanpa mengubah perilaku: pecah file yang sangat besar, satukan render nota dan teks nota yang dobel, satukan tampilan laporan/arus kas yang tumpang tindih. Satu file per giliran.
