"""Data awal: 1 admin, 2 supir, 120 produk bermerek FIKTIF. Aman dijalankan ulang.

Cara pakai: python -m app.db.seed
"""
from argon2 import PasswordHasher

from app.config import pengaturan
from app.db import transaksi

# nama, merek, kategori, spesifikasi, kegunaan, satuan, berat_kg, harga, stok, stok_minimum
PRODUK = [
    ("Semen Portland 50 kg", "Garudaku", "semen", "Semen portland komposit, sak 50 kg", "Cor, pasangan bata, plester", "sak", 50, 68000, 200, 40),
    ("Semen Portland 50 kg", "Batukokoh", "semen", "Semen portland pozolan, sak 50 kg", "Pasangan bata, plester, acian", "sak", 50, 64000, 150, 40),
    ("Semen Portland 40 kg", "Garudaku", "semen", "Semen portland komposit, sak 40 kg", "Cor, pasangan bata, plester", "sak", 40, 56000, 120, 30),
    ("Semen Putih 40 kg", "Salju Jaya", "semen", "Semen putih, sak 40 kg", "Nat keramik dan acian dekoratif", "sak", 40, 98000, 30, 10),
    ("Perekat Bata Ringan 40 kg", "Rekatindo", "semen", "Mortar perekat tipis 3 mm, sak 40 kg", "Memasang bata ringan", "sak", 40, 82000, 60, 15),
    ("Bata Merah", "Tanah Priangan", "bata", "Ukuran sekitar 20x10x5 cm, dibakar", "Dinding", "buah", 1.5, 900, 10000, 2000),
    ("Bata Ringan 60x20x10", "Ringanblok", "bata", "Bata ringan AAC tebal 10 cm", "Dinding non-struktural", "buah", 7.5, 9500, 1200, 200),
    ("Batako Press 40x20x10", "Pressindo", "bata", "Batako semen press", "Dinding pagar", "buah", 10, 4500, 1500, 300),
    ("Pasir Pasang", "Kali Contoh", "agregat", "Pasir ayak halus", "Pasangan bata dan plester", "m3", 1400, 285000, 25, 5),
    ("Pasir Cor", "Kali Contoh", "agregat", "Pasir kasar", "Campuran beton", "m3", 1400, 310000, 25, 5),
    ("Batu Split 1-2 cm", "Gunung Contoh", "agregat", "Batu pecah 1-2 cm", "Campuran beton", "m3", 1450, 330000, 20, 5),
    ("Besi Beton Polos 8 mm", "Bajaraya", "besi", "Diameter 8 mm, panjang 12 m", "Begel dan plat ringan", "batang", 4.74, 52000, 300, 50),
    ("Besi Beton Polos 10 mm", "Bajaraya", "besi", "Diameter 10 mm, panjang 12 m", "Tulangan kolom praktis", "batang", 7.4, 79000, 250, 50),
    ("Besi Beton Ulir 13 mm", "Ulirkuat", "besi", "Diameter 13 mm, panjang 12 m, ulir", "Tulangan utama", "batang", 12.5, 138000, 150, 30),
    ("Kawat Bendrat 1 kg", "Bajaraya", "besi", "Kawat ikat diameter 1 mm", "Mengikat tulangan", "kg", 1, 24000, 80, 15),
    ("Paku Kayu 5 cm", "Tancap", "besi", "Paku baja 5 cm", "Rangka kayu dan bekisting", "kg", 1, 21000, 60, 10),
    ("Cat Tembok Interior 5 kg", "Warnaria", "cat", "Cat emulsi interior, putih, 5 kg", "Dinding dalam", "kaleng", 5, 135000, 40, 10),
    ("Cat Tembok Interior 5 kg", "Pelangiku", "cat", "Cat emulsi interior mudah dibersihkan, putih, 5 kg", "Dinding dalam", "kaleng", 5, 178000, 35, 10),
    ("Cat Tembok Eksterior 20 kg", "Warnaria", "cat", "Cat emulsi eksterior, putih, 20 kg", "Dinding luar", "pail", 20, 890000, 12, 4),
    ("Keramik Lantai 40x40", "Lantaindah", "keramik", "Keramik polos putih, 1 dus isi 1 m2", "Lantai dalam", "dus", 14, 62000, 180, 30),
    ("Keramik Lantai 40x40", "Granitama", "keramik", "Keramik motif batu, 1 dus isi 1 m2", "Lantai dalam dan teras", "dus", 15, 74000, 140, 30),
    ("Pipa PVC 1/2 inci", "Alirpipa", "pipa", "Tipe AW, panjang 4 m", "Air bersih bertekanan", "batang", 1.2, 28000, 100, 20),
    ("Pipa PVC 3 inci", "Alirpipa", "pipa", "Tipe D, panjang 4 m", "Air buangan", "batang", 3.6, 72000, 70, 15),
    ("Genteng Metal 80x100", "Atapjaya", "atap", "Baja lapis pasir, 0,25 mm", "Atap rumah", "lembar", 2.6, 48000, 260, 50),
    ("Triplek 9 mm", "Lapiskayu", "kayu", "122x244 cm, tebal 9 mm", "Bekisting dan furnitur", "lembar", 15, 118000, 55, 10),
    # Tambahan. Nama yang sama harus berukuran sama, dan kategori yang sama harus bisa saling menggantikan.
    ("Semen Instan Plester 40 kg", "Rekatindo", "semen plester", "Mortar siap pakai, sak 40 kg", "Plester dinding", "sak", 40, 72000, 70, 15),
    ("Semen Instan Acian 40 kg", "Rekatindo", "semen acian", "Mortar acian halus, sak 40 kg", "Acian dinding", "sak", 40, 96000, 50, 10),
    ("Perekat Keramik 25 kg", "Rekatindo", "perekat", "Mortar perekat keramik, sak 25 kg", "Memasang keramik lantai dan dinding", "sak", 25, 68000, 45, 10),
    ("Nat Keramik 1 kg", "Isinat", "nat", "Bubuk pengisi nat putih, 1 kg", "Mengisi celah keramik", "bungkus", 1, 17000, 90, 20),
    ("Bata Ringan 60x20x7,5", "Ringanblok", "bata", "Bata ringan AAC tebal 7,5 cm", "Dinding sekat", "buah", 5.6, 7300, 1400, 200),
    ("Roster Beton 20x20", "Pressindo", "roster", "Roster beton motif kotak, 20x20 cm", "Lubang angin dinding", "buah", 3.5, 12500, 220, 40),
    ("Paving Block 21x10,5x6", "Pressindo", "paving", "Paving bata tebal 6 cm", "Halaman dan jalan setapak", "buah", 2.8, 2300, 4000, 800),
    ("Batu Kali Belah", "Gunung Contoh", "batu kali", "Batu kali belah ukuran campur", "Pondasi rumah", "m3", 1500, 275000, 18, 4),
    ("Abu Batu", "Gunung Contoh", "abu batu", "Abu batu halus", "Alas paving dan urugan", "m3", 1400, 215000, 15, 4),
    ("Pasir Urug", "Kali Contoh", "pasir urug", "Pasir untuk urugan", "Urugan lantai", "m3", 1350, 190000, 20, 5),
    ("Besi Beton Polos 6 mm", "Bajaraya", "besi", "Diameter 6 mm, panjang 12 m", "Begel ringan", "batang", 2.66, 31000, 320, 60),
    ("Besi Beton Polos 12 mm", "Bajaraya", "besi", "Diameter 12 mm, panjang 12 m", "Tulangan kolom dan balok", "batang", 10.66, 115000, 180, 40),
    ("Besi Beton Ulir 10 mm", "Ulirkuat", "besi", "Diameter 10 mm, panjang 12 m, ulir", "Tulangan plat dan balok", "batang", 7.4, 84000, 200, 40),
    ("Besi Beton Ulir 16 mm", "Ulirkuat", "besi", "Diameter 16 mm, panjang 12 m, ulir", "Tulangan utama", "batang", 18.96, 212000, 80, 20),
    ("Wiremesh M6", "Bajaraya", "wiremesh", "Kawat 6 mm, lembar 2,1x5,4 m", "Tulangan lantai cor", "lembar", 33, 425000, 25, 6),
    ("Besi Hollow 4x4", "Bajaraya", "besi hollow", "Hollow galvanis 4x4 cm, tebal 1,2 mm, panjang 6 m", "Pagar dan kanopi", "batang", 8.6, 142000, 60, 15),
    ("Besi Siku 4x4", "Bajaraya", "besi siku", "Siku 4x4 cm, tebal 3 mm, panjang 6 m", "Rangka dan dudukan", "batang", 11, 158000, 40, 10),
    ("Paku Kayu 7 cm", "Tancap", "paku", "Paku baja 7 cm", "Rangka kayu dan bekisting", "kg", 1, 20500, 65, 10),
    ("Paku Kayu 10 cm", "Tancap", "paku", "Paku baja 10 cm", "Balok kayu", "kg", 1, 20000, 50, 10),
    ("Paku Beton 5 cm", "Tancap", "paku beton", "Paku baja keras 5 cm, 1 dus", "Memaku ke tembok", "dus", 0.5, 19000, 75, 15),
    ("Paku Payung 1 kg", "Tancap", "paku payung", "Paku kepala lebar untuk seng", "Memasang atap seng", "kg", 1, 32000, 6, 10),
    ("Sekrup Gypsum 1 inci", "Tancap", "sekrup", "Sekrup hitam 1 inci, dus isi 1000", "Memasang papan gypsum", "dus", 1.4, 58000, 40, 10),
    ("Sekrup Baja Ringan 2 cm", "Tancap", "sekrup baja ringan", "Sekrup kepala segi enam, dus isi 500", "Merakit rangka baja ringan", "dus", 1.5, 62000, 45, 10),
    ("Fisher Plastik S8", "Tancap", "fisher", "Fisher 8 mm, bungkus isi 100", "Dudukan sekrup di tembok", "bungkus", 0.2, 12000, 110, 20),
    ("Cat Tembok Interior 20 kg", "Warnaria", "cat", "Cat emulsi interior, putih, 20 kg", "Dinding dalam", "pail", 20, 495000, 18, 5),
    ("Cat Tembok Eksterior 5 kg", "Warnaria", "cat", "Cat emulsi eksterior, putih, 5 kg", "Dinding luar", "galon", 5, 245000, 28, 8),
    ("Cat Dasar Tembok 5 kg", "Warnaria", "cat dasar", "Cat dasar tahan alkali, 5 kg", "Lapisan pertama tembok baru", "galon", 5, 165000, 30, 8),
    ("Cat Kayu dan Besi 1 kg", "Pelangiku", "cat kayu besi", "Cat minyak mengkilap, putih, 1 kg", "Kusen, pintu, dan pagar besi", "kaleng", 1, 72000, 48, 12),
    ("Cat Anti Karat 1 kg", "Pelangiku", "cat anti karat", "Meni besi abu-abu, 1 kg", "Lapisan dasar besi", "kaleng", 1, 54000, 36, 10),
    ("Pelapis Anti Bocor 4 kg", "Tamengair", "anti bocor", "Pelapis elastis abu-abu, 4 kg", "Dak, talang, dan tembok rembes", "galon", 4, 198000, 26, 8),
    ("Pelapis Anti Bocor 1 kg", "Tamengair", "anti bocor", "Pelapis elastis abu-abu, 1 kg", "Tambalan retak kecil", "kaleng", 1, 56000, 42, 12),
    ("Thinner 1 liter", "Pelangiku", "pengencer", "Pengencer cat minyak, 1 liter", "Mengencerkan cat kayu dan besi", "kaleng", 0.85, 27000, 60, 15),
    ("Dempul Tembok 1 kg", "Warnaria", "dempul", "Dempul siap pakai, 1 kg", "Menutup retak rambut", "kaleng", 1, 29000, 34, 10),
    ("Kuas Cat 3 inci", "Sapurata", "kuas", "Kuas bulu halus 3 inci", "Mengecat sudut dan kusen", "buah", 0.1, 14000, 85, 20),
    ("Rol Cat 9 inci", "Sapurata", "rol cat", "Rol bulu 9 inci dengan gagang", "Mengecat dinding", "buah", 0.35, 32000, 50, 12),
    ("Amplas Lembar 120", "Sapurata", "alat cat", "Amplas grit 120, lembar", "Menghaluskan dempul dan kayu", "lembar", 0.03, 4500, 200, 40),
    ("Keramik Lantai 60x60", "Granitama", "keramik", "Keramik motif marmer, 1 dus isi 1,44 m2", "Lantai ruang tamu", "dus", 27, 148000, 90, 20),
    ("Keramik Dinding 25x40", "Lantaindah", "keramik dinding", "Keramik dinding putih, 1 dus isi 1 m2", "Dinding kamar mandi dan dapur", "dus", 13, 69000, 110, 25),
    ("Keramik Kamar Mandi 25x25", "Lantaindah", "keramik kasar", "Permukaan kasar, 1 dus isi 1 m2", "Lantai kamar mandi", "dus", 13.5, 66000, 95, 20),
    ("Pipa PVC 3/4 inci", "Alirpipa", "pipa", "Tipe AW, panjang 4 m", "Air bersih bertekanan", "batang", 1.6, 37000, 90, 20),
    ("Pipa PVC 1 inci", "Alirpipa", "pipa", "Tipe AW, panjang 4 m", "Air bersih bertekanan", "batang", 2.3, 52000, 65, 15),
    ("Pipa PVC 2 inci", "Alirpipa", "pipa", "Tipe D, panjang 4 m", "Air buangan", "batang", 2.2, 49000, 60, 15),
    ("Pipa PVC 4 inci", "Alirpipa", "pipa", "Tipe D, panjang 4 m", "Saluran kloset", "batang", 5.2, 108000, 45, 10),
    ("Elbow PVC 1/2 inci", "Alirpipa", "elbow pipa", "Sambungan siku tipe AW", "Belokan pipa air bersih", "buah", 0.04, 3500, 300, 50),
    ("Elbow PVC 3 inci", "Alirpipa", "elbow pipa besar", "Sambungan siku tipe D", "Belokan pipa buangan", "buah", 0.2, 11500, 90, 20),
    ("Tee PVC 1/2 inci", "Alirpipa", "tee pipa", "Sambungan cabang tiga tipe AW", "Cabang pipa air bersih", "buah", 0.05, 4500, 240, 40),
    ("Soket PVC 1/2 inci", "Alirpipa", "soket pipa", "Sambungan lurus tipe AW", "Menyambung pipa", "buah", 0.03, 3000, 260, 50),
    ("Lem Pipa PVC 400 gram", "Rekatindo", "lem", "Lem pipa kaleng 400 gram", "Menyambung pipa PVC", "kaleng", 0.45, 46000, 38, 10),
    ("Seal Tape", "Alirpipa", "seal tape", "Pita ulir keran, lebar 12 mm", "Mencegah bocor di ulir keran", "buah", 0.02, 4000, 180, 40),
    ("Keran Air 1/2 inci", "Tirtaku", "keran", "Keran tembok kuningan 1/2 inci", "Kamar mandi dan cuci", "buah", 0.3, 38000, 70, 15),
    ("Stop Kran 1/2 inci", "Tirtaku", "stop kran", "Katup putar PVC 1/2 inci", "Menutup aliran air", "buah", 0.1, 16500, 60, 15),
    ("Selang Air 1/2 inci", "Tirtaku", "selang", "Selang elastis, dijual per meter", "Menyiram dan mencuci", "meter", 0.12, 8500, 300, 50),
    ("Tandon Air 500 liter", "Tirtaku", "tandon", "Tandon plastik 500 liter", "Penampung air rumah", "buah", 12, 890000, 5, 2),
    ("Tandon Air 1000 liter", "Tirtaku", "tandon", "Tandon plastik 1000 liter", "Penampung air rumah", "buah", 21, 1490000, 1, 2),
    ("Kloset Jongkok", "Saniku", "sanitasi", "Keramik putih", "Kamar mandi", "buah", 11, 165000, 14, 4),
    ("Kloset Duduk", "Saniku", "sanitasi duduk", "Keramik putih, lengkap dengan tangki", "Kamar mandi", "set", 34, 1190000, 6, 2),
    ("Wastafel Gantung", "Saniku", "wastafel", "Keramik putih, tanpa keran", "Cuci tangan", "buah", 9, 245000, 9, 3),
    ("Bak Cuci Piring 1 Lubang", "Saniku", "bak cuci", "Baja tahan karat 50x40 cm", "Dapur", "buah", 2.5, 185000, 12, 3),
    ("Saringan Lantai Kamar Mandi", "Saniku", "saringan lantai", "Baja tahan karat 10x10 cm", "Lubang buangan lantai", "buah", 0.15, 22000, 65, 15),
    ("Pintu PVC Kamar Mandi", "Saniku", "pintu", "Pintu PVC 70x195 cm dengan kusen", "Kamar mandi", "set", 9, 265000, 4, 5),
    ("Genteng Tanah Liat", "Tanah Priangan", "genteng tanah liat", "Sekitar 25 buah per m2", "Atap rumah", "buah", 1.5, 3200, 5000, 1000),
    ("Genteng Beton", "Atapjaya", "genteng beton", "Sekitar 10 buah per m2", "Atap rumah", "buah", 4.2, 9800, 1600, 300),
    ("Seng Gelombang 180 cm", "Atapjaya", "seng", "Lebar 80 cm, tebal 0,2 mm", "Atap gudang dan kandang", "lembar", 2.3, 57000, 130, 30),
    ("Atap Semen Gelombang 180 cm", "Atapjaya", "atap semen", "Lembar semen bebas asbes, lebar 105 cm", "Atap teras dan gudang", "lembar", 14, 68000, 75, 15),
    ("Nok Genteng Metal", "Atapjaya", "aksesori atap", "Penutup bubungan, baja lapis pasir", "Puncak atap", "buah", 1.1, 29000, 85, 20),
    ("Baja Ringan Kanal C75", "Atapjaya", "baja ringan", "Kanal C75 tebal 0,75 mm, panjang 6 m", "Rangka atap", "batang", 5.6, 98000, 160, 30),
    ("Reng Baja Ringan", "Atapjaya", "reng baja", "Reng tebal 0,45 mm, panjang 6 m", "Dudukan genteng", "batang", 2.9, 46000, 210, 40),
    ("Triplek 3 mm", "Lapiskayu", "kayu", "122x244 cm, tebal 3 mm", "Pelapis dan plafon", "lembar", 5, 54000, 80, 15),
    ("Triplek 12 mm", "Lapiskayu", "kayu", "122x244 cm, tebal 12 mm", "Bekisting dan furnitur", "lembar", 20, 156000, 40, 10),
    ("Kayu Kaso 5x7", "Rimbajaya", "kayu balok", "Kayu campuran 5x7 cm, panjang 4 m", "Rangka atap dan bekisting", "batang", 9, 47000, 140, 30),
    ("Kayu Reng 3x4", "Rimbajaya", "kayu reng", "Kayu campuran 3x4 cm, panjang 4 m", "Dudukan genteng", "batang", 3, 17000, 220, 40),
    ("Papan Cor 2x20", "Rimbajaya", "papan", "Papan kayu 2x20 cm, panjang 4 m", "Cetakan cor", "lembar", 9.5, 44000, 95, 20),
    ("Papan Gypsum 9 mm", "Plafonindo", "plafon", "120x240 cm, tebal 9 mm", "Plafon dalam rumah", "lembar", 18, 69000, 85, 20),
    ("Rangka Hollow Plafon 4x4", "Plafonindo", "rangka plafon", "Hollow galvalum tebal 0,3 mm, panjang 4 m", "Rangka plafon", "batang", 1.6, 29000, 150, 30),
    ("Kompon Gypsum 20 kg", "Plafonindo", "kompon", "Bubuk penutup sambungan, sak 20 kg", "Sambungan papan gypsum", "sak", 20, 79000, 32, 8),
    ("Lis Gypsum 10 cm", "Plafonindo", "lis plafon", "Lis polos lebar 10 cm, panjang 2 m", "Tepi plafon", "batang", 1.5, 16000, 100, 20),
    ("Kabel Listrik 2x1,5", "Kawatindo", "kabel", "Kabel tembaga 2x1,5 mm2, rol 50 m", "Instalasi lampu", "rol", 5, 465000, 16, 4),
    ("Kabel Listrik 2x2,5", "Kawatindo", "kabel stop kontak", "Kabel tembaga 2x2,5 mm2, rol 50 m", "Instalasi stop kontak", "rol", 7.2, 720000, 3, 4),
    ("Stop Kontak Tanam", "Kawatindo", "listrik", "Satu lubang, 16 A", "Instalasi rumah", "buah", 0.1, 19500, 90, 20),
    ("Saklar Tunggal Tanam", "Kawatindo", "saklar", "Satu tombol, 10 A", "Instalasi lampu", "buah", 0.08, 16500, 95, 20),
    ("Lampu LED 12 watt", "Terangku", "lampu", "Cahaya putih, fitting E27", "Penerangan ruangan", "buah", 0.08, 27000, 120, 25),
    ("Fitting Lampu Plafon", "Terangku", "fitting", "Fitting E27 tempel plafon", "Dudukan lampu", "buah", 0.07, 9500, 130, 25),
    ("Isolasi Listrik", "Terangku", "isolasi", "Pita hitam, panjang 10 m", "Membungkus sambungan kabel", "buah", 0.05, 8000, 160, 30),
    ("Pipa Listrik PVC 5/8 inci", "Alirpipa", "pipa listrik", "Pipa pelindung kabel, panjang 3 m", "Jalur kabel di tembok", "batang", 0.4, 9500, 170, 30),
    ("Kunci Pintu Rumah", "Kuncindo", "kunci", "Satu set gagang dan silinder, 3 anak kunci", "Pintu utama dan kamar", "set", 1.2, 145000, 24, 6),
    ("Engsel Pintu 4 inci", "Kuncindo", "engsel", "Baja tahan karat 4 inci, isi 2", "Pintu rumah", "set", 0.4, 34000, 70, 15),
    ("Gembok 50 mm", "Kuncindo", "gembok", "Gembok kuningan 50 mm, 3 anak kunci", "Pagar dan gudang", "buah", 0.3, 48000, 33, 8),
    ("Cangkul", "Tukangku", "cangkul", "Mata cangkul baja dengan gagang kayu", "Menggali dan mengaduk", "buah", 2.2, 88000, 20, 5),
    ("Sekop Pasir", "Tukangku", "sekop", "Mata sekop baja dengan gagang kayu", "Memindah pasir dan split", "buah", 1.9, 74000, 22, 5),
    ("Sendok Semen", "Tukangku", "alat tukang", "Mata baja, gagang kayu", "Pasangan bata dan plester", "buah", 0.3, 24000, 55, 12),
    ("Ember Cor", "Tukangku", "ember", "Ember karet hitam, sekitar 10 liter", "Mengangkut adukan", "buah", 0.5, 11000, 140, 30),
    ("Gerobak Sorong", "Tukangku", "gerobak", "Bak baja, satu roda", "Mengangkut material", "buah", 14, 425000, 7, 2),
    ("Benang Bangunan", "Tukangku", "alat ukur", "Benang nilon, 1 gulung", "Meluruskan pasangan bata", "gulung", 0.05, 6500, 100, 20),
    ("Meteran 5 m", "Tukangku", "alat ukur", "Meteran gulung 5 meter", "Mengukur", "buah", 0.2, 26000, 45, 10),
    ("Terpal 4x6 m", "Tukangku", "terpal", "Terpal plastik 4x6 meter", "Menutup semen dan pasir", "lembar", 3.5, 135000, 18, 5),
]


def seed(password_admin: str, password_supir: str) -> None:
    if not password_admin or not password_supir:
        raise SystemExit("Isi ADMIN_PASSWORD dan SUPIR_PASSWORD di .env dulu.")
    hasher = PasswordHasher()
    with transaksi() as conn:
        for username, pw, role, nama, wa in [
            ("admin", password_admin, "admin", "Admin Contoh", pengaturan().admin_wa or None),
            ("supir1", password_supir, "supir", "Supir Satu", "6281200000001"),
            ("supir2", password_supir, "supir", "Supir Dua", "6281200000002"),
        ]:
            conn.execute(
                "INSERT INTO users (username, password_hash, role, nama, nomor_wa) "
                "VALUES (%s,%s,%s,%s,%s) ON CONFLICT (username) DO NOTHING",
                (username, hasher.hash(pw), role, nama, wa))
        for *kolom, stok, minimum in PRODUK:
            p = conn.execute(
                "INSERT INTO products (nama, merek, kategori, spesifikasi, kegunaan, satuan, berat_kg, harga) "
                "VALUES (%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT (nama, merek) DO NOTHING RETURNING id",
                kolom).fetchone()
            if p:  # produk lama tidak disentuh supaya stoknya tidak tertimpa
                conn.execute("INSERT INTO stocks (product_id, jumlah_fisik, stok_minimum) VALUES (%s,%s,%s)",
                             (p["id"], stok, minimum))
                conn.execute("INSERT INTO stock_movements (product_id, jenis, jumlah, ref_type, catatan) "
                             "VALUES (%s,'masuk',%s,'seed','Stok awal (data contoh)')", (p["id"], stok))


if __name__ == "__main__":
    seed(pengaturan().admin_password, pengaturan().supir_password)
    print("Seed selesai.")
