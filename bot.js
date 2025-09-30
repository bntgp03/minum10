const {
    default: makeWASocket,
    useMultiFileAuthState,
    DisconnectReason,
    Browsers
} = require('@whiskeysockets/baileys');
const { Boom } = require('@hapi/boom');
const QRCode = require('qrcode');
const pino = require('pino');

// --- PENGATURAN ---
const PESAN_PENGINGAT = '💧 Waktunya minum air putih! Jangan lupa jaga hidrasi ya. 💧';
// Interval waktu acak dalam menit yang bisa dipilih
const INTERVAL_MENIT = [5, 10, 12];
// --- AKHIR PENGATURAN ---

// Mengambil input dari Command Line (CMD)
// argv[2] -> Metode login ('qr' atau 'pairing')
// argv[3] -> Nomor Bot (untuk pairing code)
// argv[4] -> Nomor Tujuan
const METODE_LOGIN = process.argv[2];
const NOMOR_BOT = process.argv[3];
const NOMOR_PENERIMA = process.argv[4];

let timeoutId; // Untuk menyimpan ID dari setTimeout

// Fungsi utama untuk menjalankan bot
async function connectToWhatsApp() {
    const { state, saveCreds } = await useMultiFileAuthState('auth_info_baileys');

    const sock = makeWASocket({
        auth: state,
        browser: Browsers.macOS('Desktop'),
        logger: pino({ level: 'silent' }),
        // Akan menampilkan QR di terminal jika 'qr' dipilih
        printQRInTerminal: METODE_LOGIN === 'qr',
    });

    // --- LOGIKA UNTUK PAIRING CODE ---
    if (METODE_LOGIN === 'pairing' && !sock.authState.creds.registered) {
        console.log(`Meminta Pairing Code untuk nomor: ${NOMOR_BOT}`);
        try {
            const code = await sock.requestPairingCode(NOMOR_BOT);
            console.log('------------------------------------------------');
            console.log('PAIRING CODE ANDA:');
            console.log(`✅ ${code.slice(0, 4)}-${code.slice(4, 8)}`);
            console.log('------------------------------------------------');
            console.log('Buka WhatsApp > Setelan > Perangkat Tertaut > Tautkan dengan nomor telepon.');
        } catch (error) {
            console.error('❌ Gagal meminta pairing code:', error);
            return;
        }
    }

    // --- EVENT HANDLER UNTUK KONEKSI ---
    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        // Menampilkan QR Code jika metode 'qr' dipilih
        if (qr && METODE_LOGIN === 'qr') {
            console.log('------------------------------------------------');
            console.log("Silakan pindai QR Code di bawah ini:");
            // Tampilkan QR yang lebih kecil dan jelas di terminal
            console.log(await QRCode.toString(qr, { type: 'terminal', small: true }));
            console.log('------------------------------------------------');
        }

        if (connection === 'open') {
            console.log('✅ Koneksi berhasil terbuka!');
            console.log(`Bot akan mengirim pengingat ke ${NOMOR_PENERIMA} secara acak.`);
            // Mulai pengingat pertama
            scheduleNextReminder(sock);
        }

        if (connection === 'close') {
            const shouldReconnect = (lastDisconnect.error instanceof Boom) ?
                lastDisconnect.error.output.statusCode !== DisconnectReason.loggedOut : true;
            console.log('Koneksi terputus, mencoba menghubungkan kembali...');

            // Hentikan jadwal pengingat lama
            if (timeoutId) clearTimeout(timeoutId);

            if (shouldReconnect) {
                connectToWhatsApp();
            } else {
                console.log('Koneksi terputus permanen (Logged Out). Hapus folder auth_info_baileys dan coba lagi.');
            }
        }
    });

    sock.ev.on('creds.update', saveCreds);
}

// --- FUNGSI UNTUK PENGINGAT ACAK ---
function scheduleNextReminder(socket) {
    // 1. Pilih waktu acak dari array
    const randomIndex = Math.floor(Math.random() * INTERVAL_MENIT.length);
    const menitBerikutnya = INTERVAL_MENIT[randomIndex];
    const milidetikBerikutnya = menitBerikutnya * 60 * 1000;

    console.log(`Pengingat berikutnya akan dikirim dalam ${menitBerikutnya} menit.`);

    // 2. Atur waktu untuk pengingat berikutnya
    timeoutId = setTimeout(async () => {
        const nomorTujuanJid = `${NOMOR_PENERIMA}@s.whatsapp.net`;
        try {
            console.log(`Mengirim pengingat ke ${nomorTujuanJid}...`);
            await socket.sendMessage(nomorTujuanJid, { text: PESAN_PENGINGAT });
            console.log('Pesan berhasil terkirim!');
        } catch (error) {
            console.error('Gagal mengirim pesan:', error);
        }

        // 3. Setelah mengirim, jadwalkan pengingat berikutnya (rekursif)
        scheduleNextReminder(socket);
    }, milidetikBerikutnya);
}


// --- VALIDASI INPUT & MENJALANKAN BOT ---
function run() {
    if (!['qr', 'pairing'].includes(METODE_LOGIN)) {
        console.log("❌ Metode login tidak valid. Pilih 'qr' atau 'pairing'.");
        console.log("Contoh: node bot.js qr - 6281234567890");
        console.log("Contoh: node bot.js pairing 6281234567890 6289876543210");
        return;
    }
    if (METODE_LOGIN === 'pairing' && (!NOMOR_BOT || !NOMOR_PENERIMA)) {
        console.log("❌ Untuk metode 'pairing', nomor bot dan nomor tujuan wajib diisi.");
        console.log("Contoh: node bot.js pairing <NomorBotAnda> <NomorTujuan>");
        return;
    }
    if (METODE_LOGIN === 'qr' && !NOMOR_PENERIMA) {
        // Untuk QR, nomor bot tidak perlu, tapi nomor tujuan tetap perlu
        const nomorTujuanDariQr = process.argv[3];
        if (!nomorTujuanDariQr) {
            console.log("❌ Untuk metode 'qr', nomor tujuan wajib diisi.");
            console.log("Contoh: node bot.js qr <NomorTujuan>");
            return;
        }
        // Menyesuaikan variabel karena inputnya lebih sedikit
        global.NOMOR_PENERIMA = nomorTujuanDariQr;
    }
    connectToWhatsApp();
}

// Mulai validasi
run();
