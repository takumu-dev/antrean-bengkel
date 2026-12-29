import type { JobState, StatusChange } from "../shared/job.ts";
import type { StaffRole } from "../shared/staff.ts";

/** The first part of a question. With one job, it shows the plate. */
function stillInRepair(plates: readonly string[]): string {
  const jobs = plates.length === 1 ? plates.join() : `${plates.length.toString()} motor`;
  return `${jobs} masih Anda kerjakan.`;
}

/** All Indonesian text of the pages. */
export const text = {
  status: {
    waiting: "Menunggu",
    in_repair: "Dikerjakan",
    waiting_for_parts: "Menunggu suku cadang",
    ready: "Siap diambil",
    collected: "Sudah diambil",
    cancelled: "Dibatalkan",
  } satisfies Record<JobState, string>,
  seeSampleScreens: "Lihat contoh semua layar",
  connectionLost: (lastUpdate: string) => `Koneksi terputus. Data terakhir: ${lastUpdate}.`,
  connectionLostBeforeData: "Koneksi terputus. Antrean belum bisa dimuat.",

  back: "Kembali",
  no: "Batal",
  save: "Simpan",
  saving: "Menyimpan…",
  notSaved: "Belum tersimpan. Periksa koneksi internet, lalu coba lagi.",
  required: "Wajib diisi",
  plate: "Nomor plat",
  customerName: "Nama pelanggan",
  problem: "Keluhan",
  roles: {
    owner: "Pemilik",
    front_desk: "Meja depan",
    mechanic: "Mekanik",
  } satisfies Record<StaffRole, string>,
  motorcycles: (count: number) => `${count.toString()} motor`,
  inFront: (count: number) =>
    count === 0 ? "Tidak ada motor di depan" : `${count.toString()} motor di depan`,

  signIn: {
    title: "Masuk",
    name: "Nama",
    pin: "PIN (6 angka)",
    submit: "Masuk",
    checking: "Memeriksa…",
    wrongNameOrPin: "Nama atau PIN salah.",
    locked: (time: string) =>
      `Terlalu banyak percobaan yang salah. Coba lagi setelah pukul ${time}.`,
    /** A lock of the internet address. A new PIN does not open it. */
    addressLocked: (time: string) =>
      `Terlalu banyak percobaan yang salah dari jaringan internet ini. Coba lagi setelah pukul ${time}, atau pakai jaringan lain, misalnya data seluler.`,
    noAnswer: "Anda belum masuk. Periksa koneksi internet, lalu coba lagi.",
    signOut: "Keluar",
    notSignedOut: "Anda belum keluar. Periksa koneksi internet, lalu coba lagi.",
  },

  /** The change of the mechanic of one job. */
  moveJob: {
    to: "Pindahkan ke",
    submit: "Pindahkan",
    unavailable: "Mekanik ini tidak bisa dipilih lagi. Pilih mekanik lain.",
    notSaved: (plate: string) =>
      `Mekanik untuk ${plate} belum tersimpan. Periksa koneksi internet, lalu coba lagi.`,
    changedFirst: (plate: string) =>
      `Perubahan untuk ${plate} tidak tersimpan, karena datanya baru saja berubah. Periksa lagi di antrean.`,
  },

  /** For the first owner, or for an owner who lost the PIN. */
  setup: {
    title: "Atur PIN pemilik",
    code: "Kode",
    codeHint: "Kode ini hanya bisa dipakai satu kali.",
    wrongCode: "Kode ini salah, sudah dipakai, atau sudah kedaluwarsa (lebih dari 24 jam).",
    /** The code works one time only, so a second try with it is not useful. */
    noAnswer:
      "Tidak ada jawaban dari server. PIN baru mungkin sudah tersimpan. Coba masuk dengan PIN itu.",
  },

  queue: {
    title: "Antrean",
    group: (status: string, count: number) => `${status} (${count.toString()})`,
    add: "Tambah motor",
    loading: "Memuat antrean…",
    saved: (plate: string) => `${plate} sudah tersimpan.`,
    onlyFor: (mechanic: string) => `Untuk ${mechanic}`,
    repairedBy: (mechanic: string) => `Mekanik: ${mechanic}`,
    returnable: "Bisa dikembalikan",
  },

  myWork: {
    title: "Pekerjaan saya",
    takeNext: "Kerjakan motor berikutnya",
    waitingForYou: (count: number) => `${count.toString()} motor menunggu untuk Anda`,
    nothingWaits: "Tidak ada motor yang menunggu untuk Anda.",
    waitingForOthers: (count: number) => `${count.toString()} motor menunggu mekanik lain.`,
    noJobs: "Anda belum mengerjakan motor.",
    taken: (plate: string) => `${plate} sekarang Anda kerjakan.`,
    takeOneMore: (platesInRepair: readonly string[]) =>
      `${stillInRepair(platesInRepair)} Yakin mau mengerjakan motor lain juga?`,
    yes: "Ya, kerjakan",
  },

  jobForm: {
    addTitle: "Tambah motor",
    correctTitle: "Perbaiki data",
    add: "Tambah motor",
    notSaved: "Motor belum tersimpan. Periksa koneksi internet, lalu coba lagi.",
    plateHint: "Contoh: B 1234 XYZ",
    plateLength: "Nomor plat berisi 2 sampai 12 huruf dan angka",
    plateIsUnusual:
      "Nomor ini tidak seperti plat biasa. Periksa lagi. Nomor sementara boleh dipakai.",
    namedMechanic: "Mekanik yang diminta (boleh kosong)",
    anyMechanic: "Siapa saja",
    status: "Status",
    repairMechanic: "Dikerjakan oleh",
    chooseMechanic: "Pilih mekanik",
    alreadyOpen: (plate: string, status: string) =>
      `${plate} sudah ada di antrean dengan status "${status}". Tetap tambahkan?`,
    firstTextIsSaved:
      "Motor ini sudah tersimpan dengan data yang Anda kirim pertama kali. Periksa lagi datanya.",
    addAnyway: "Ya, tambahkan",
  },

  job: {
    title: "Detail motor",
    loading: "Memuat data motor…",
    change: {
      in_repair: "Lanjut kerjakan",
      waiting_for_parts: "Tunggu suku cadang",
      ready: "Selesai, siap diambil",
      ready_undone: "Urungkan",
      collected: "Sudah diambil pelanggan",
    } satisfies Record<StatusChange, string>,
    continueToo: (platesInRepair: readonly string[], plate: string) =>
      `${stillInRepair(platesInRepair)} Yakin mau melanjutkan ${plate} juga?`,
    yesContinue: "Ya, lanjutkan",
    notSaved: (plate: string) =>
      `Status ${plate} belum tersimpan. Periksa koneksi internet, lalu coba lagi.`,
    alreadyCollected: "Motor ini sudah diambil pelanggan.",
    returnToQueue: "Kembalikan ke antrean",
    backToReady: "Kembalikan ke Siap diambil",
    returnQuestion: (plate: string, status: string) =>
      `${plate} sudah ada di antrean dengan status "${status}". Tetap kembalikan?`,
    yesReturn: "Ya, kembalikan",
    tooLateToReturn: "Motor ini tidak bisa dikembalikan lagi. Tambahkan motor ini sekali lagi.",
    nameDeleted: "Nama sudah dihapus",
    namedMechanic: "Mekanik yang diminta",
    repairMechanic: "Dikerjakan oleh",
    nobodyYet: "Belum ada",
    showQrCode: "Tampilkan kode QR",
    correct: "Perbaiki data",
    cancel: "Batalkan",
    cancelQuestion: (plate: string) =>
      `Yakin mau membatalkan ${plate}? Motor ini bisa dikembalikan ke antrean sampai akhir hari ini.`,
    yesCancel: "Ya, batalkan",
    noCancel: "Tidak",
    history: "Riwayat",
    added: "Motor ditambahkan",
    corrected: "Data diperbaiki",
    plateCorrected: (oldPlate: string, newPlate: string) =>
      `Nomor plat diubah dari ${oldPlate} ke ${newPlate}`,
    nameCorrected: "Nama pelanggan diubah",
    returned: "Dikembalikan ke antrean",
    readyUndone: "Siap diambil diurungkan",
  },

  qr: {
    code: "Kode QR",
    explanation:
      "Minta pelanggan memindai kode ini dengan kamera HP untuk melihat status motornya.",
    openCustomerPage: "Buka halaman pelanggan",
    done: "Selesai",
  },

  customer: {
    title: "Status motor Anda",
    inFront: (count: number) =>
      count === 0
        ? "Tidak ada motor di depan motor Anda."
        : `${count.toString()} motor di depan motor Anda.`,
    explanation: {
      in_repair: "Mekanik sedang mengerjakan motor Anda.",
      waiting_for_parts: "Suku cadang untuk motor Anda belum datang.",
      ready: "Motor Anda sudah selesai. Silakan ambil di bengkel.",
      collected: "Terima kasih atas kunjungan Anda.",
      cancelled: "Silakan tanya ke meja depan.",
    },
  },

  report: {
    title: "Laporan harian",
    dayBefore: "Hari sebelumnya",
    dayAfter: "Hari berikutnya",
    repairsDone: "Selesai dikerjakan",
    collected: "Sudah diambil",
    forEachMechanic: "Selesai per mekanik",
    nothingDone: "Tidak ada motor yang selesai pada hari itu.",
  },

  search: {
    title: "Cari motor",
    label: "Nomor plat atau sebagian",
    submit: "Cari",
    tooShort: "Ketik 3 huruf atau angka, atau lebih",
    nothingFound: "Tidak ada motor dengan nomor itu.",
  },

  staff: {
    title: "Karyawan",
    loading: "Memuat daftar karyawan…",
    add: "Tambah karyawan",
    name: "Nama",
    roles: "Peran",
    pin: "PIN (6 angka)",
    pinLength: "PIN harus 6 angka",
    pinTooEasy: "PIN ini terlalu mudah ditebak",
    nameTaken: "Nama ini sudah dipakai",
    chooseRole: "Pilih satu peran atau lebih",
    accessStopped: "Akses dihentikan",
    newPin: "Buat PIN baru",
    newPinHint: "Setelah PIN diganti, karyawan ini harus masuk lagi di semua HP.",
    newOwnPinHint: "Setelah PIN diganti, Anda harus masuk lagi di semua HP lain.",
    pinChanged: "PIN sudah diganti.",
    pinPossiblySaved:
      "Tidak ada jawaban dari server. PIN baru mungkin sudah tersimpan. Simpan lagi untuk memastikan.",
    firstTextIsSaved:
      "Karyawan ini sudah tersimpan dengan data yang Anda kirim pertama kali. Periksa lagi datanya.",
    stopAccess: "Hentikan akses",
    stopQuestion: (name: string) =>
      `Hentikan akses ${name}? ${name} akan keluar dari semua HP dan PIN lama tidak berlaku lagi.`,
    yesStop: "Ya, hentikan",
    remove: "Hapus karyawan",
    removeQuestion: (name: string) =>
      `Hapus ${name}? Aksesnya langsung berhenti. Nama ini tetap ada di data motor dan laporan lama.`,
    yesRemove: "Ya, hapus",
    removalNotComplete: "Penghapusan belum selesai",
    endOfRemoval: "Penghapusan selesai setelah semua motor dipindahkan.",
    jobsToMove: "Motor yang masih perlu mekanik lain",
    lastOwner:
      "Ini satu-satunya pemilik yang bisa masuk, jadi aksesnya tidak bisa dihentikan dan namanya tidak bisa dihapus.",
    tvAddress: "Alamat TV",
    tvExplanation: "Buka alamat ini di TV ruang tunggu.",
    openTv: "Buka layar TV",
    newTvAddress: "Buat alamat TV baru",
    newTvQuestion: "Buat alamat TV baru? Alamat lama tidak berlaku lagi.",
    yesNewTv: "Ya, buat baru",
  },

  navigation: {
    queue: "Antrean",
    "my-work": "Pekerjaan saya",
    report: "Laporan",
    search: "Cari",
    staff: "Karyawan",
  },

  /** The start page and the data of the sample screens. */
  sample: {
    note: "Data contoh. Tidak ada yang disimpan.",
    changeRole: "Ganti peran",
    title: "Coba aplikasi antrean",
    chooseRole: "Pilih peran untuk melihat layarnya.",
    customer: "Pelanggan",
    tv: "TV ruang tunggu",
    explanation: {
      front_desk: "Menambah motor dan mengatur antrean",
      mechanic: "Mengerjakan motor berikutnya di antrean",
      owner: "Laporan, karyawan, dan semua tugas meja depan",
      customer: "Melihat status satu motor di HP",
      tv: "Nomor plat dan status semua motor",
    },
    anyPin: "Ini contoh. Langsung tekan Masuk, PIN boleh kosong.",
    onlyOnOtherDevice:
      "Motor ini hanya ada di HP atau laptop yang menambahkannya, karena ini hanya contoh.",
    problems: {
      oil: "Ganti oli dan filter udara",
      tire: "Ban belakang bocor",
      brake: "Rem depan bunyi",
      service: "Servis rutin",
      clutch: "Kampas kopling habis",
      lamp: "Lampu depan mati",
      chain: "Rantai kendur",
      engine: "Mesin susah hidup",
      battery: "Aki lemah",
      brakePads: "Ganti kampas rem",
    },
  },
} as const;
