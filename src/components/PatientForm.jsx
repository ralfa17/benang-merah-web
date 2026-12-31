import React, { useState } from 'react';
import {
  EditIcon,
  UserIcon,
  CreditCardIcon,
  StethoscopeIcon,
  SparklesIcon,
  CheckIcon,
  ClockIcon,
  CalendarIcon
} from './icons';
import { ADMIN_HANDLERS, PAYMENT_METHODS, LIST_PSIKOLOG, SERVICE_PRICES, THERAPIST_INCENTIVE_SERVICES, PSYCHOLOGICAL_REPORT_FEE, PATIENT_SOURCE_OPTIONS } from '../lib/constants';
import { formatRupiah, getAdminByPeriod } from '../lib/helpers';

// Format angka menjadi string ribuan bertitik (contoh: 300000 -> "300.000")
const formatRibuan = (val) => {
  const digits = String(val ?? '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};

const parseRibuan = (str) => {
  const digits = String(str ?? '').replace(/\D/g, '');
  return digits ? Number(digits) : 0;
};

export default function PatientForm({
  formData,
  setFormData,
  onSubmit,
  submitting,
  bookingMsg,
  activeTherapistList = [],
  isMobileSheet = false,
  canEditIntake = true
}) {
  const {
    registrationType,
    patientName,
    patientPhone,
    patientAge,
    visitNumber,
    assignedPsychologist,
    directTherapist,
    directTherapyMethod,
    handleBy,
    paymentMethod,
    bookingDate,
    bookingTime,
    serviceTypeInput,
    customServicePrice,
    adminFeeInput,
    overtimeMinutes = 0,
    overtimeFee = 0,
    includePsychologicalReport = false,
    blockPaymentScheme = 'start', // 'start' (Bayar di Awal) | 'end' (Bayar di Akhir)
    sourceChannel = '',
    sourceOther = '',
    isReturningPatient = '',
    previousPsychologist = LIST_PSIKOLOG[0]?.label || '',
  } = formData;

  const [fieldErrors, setFieldErrors] = useState({});

  // Helper kalkulasi harga paket blok terapis (8 sesi)
  const calculateBlockPrice = (serviceName, vNumber, scheme = blockPaymentScheme) => {
    const isBlockPackage = THERAPIST_INCENTIVE_SERVICES.some((svc) =>
      (serviceName || '').toLowerCase().includes(svc.toLowerCase())
    );
    if (!isBlockPackage) {
      return SERVICE_PRICES[serviceName] || 0;
    }
    const fullPrice = SERVICE_PRICES[serviceName] || (serviceName.includes('Bimbel') ? 600000 : 500000);
    const sessionInBlock = ((Number(vNumber || 1) - 1) % 8) + 1;
    if (scheme === 'end') {
      // Bayar di Akhir: Sesi 1 s/d 7 Rp 0, Sesi 8 akumulasi penuh
      return sessionInBlock === 8 ? fullPrice : 0;
    } else {
      // Bayar di Awal: Sesi 1 penuh, Sesi 2 s/d 8 Rp 0
      return sessionInBlock === 1 ? fullPrice : 0;
    }
  };

  const handleChange = (field, value) => {
    if (fieldErrors[field]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }

    if (field === 'bookingDate') {
      setFormData((prev) => {
        const prevDefault = getAdminByPeriod(prev.bookingDate);
        const nextDefault = getAdminByPeriod(value);
        const shouldAutoSwitch = !prev.handleBy || prev.handleBy === prevDefault;
        return {
          ...prev,
          bookingDate: value,
          handleBy: shouldAutoSwitch ? nextDefault : prev.handleBy
        };
      });
      return;
    }

    if (field === 'visitNumber') {
      const vNum = Number(value) || 1;
      const currentService = registrationType === 'terapis_direct' ? directTherapyMethod : serviceTypeInput;
      const isBlockPackage = THERAPIST_INCENTIVE_SERVICES.some((svc) =>
        (currentService || '').toLowerCase().includes(svc.toLowerCase())
      );
      let newPrice = customServicePrice;
      if (isBlockPackage) {
        newPrice = calculateBlockPrice(currentService, vNum, blockPaymentScheme);
      }
      setFormData((prev) => ({
        ...prev,
        visitNumber: value,
        customServicePrice: newPrice
      }));
      return;
    }

    setFormData((prev) => ({
      ...prev,
      [field]: value
    }));
  };

  const handleBlockSchemeChange = (scheme) => {
    const currentService = registrationType === 'terapis_direct' ? directTherapyMethod : serviceTypeInput;
    const newPrice = calculateBlockPrice(currentService, visitNumber, scheme);
    // Jika skema baru menghasilkan sesi nol-biaya, admin fee di-bypass
    const sib = ((Number(visitNumber || 1) - 1) % 8) + 1;
    const willBeZeroCost =
      (scheme === 'end' && sib < 8) ||
      (scheme === 'start' && sib > 1);
    setFormData((prev) => ({
      ...prev,
      blockPaymentScheme: scheme,
      customServicePrice: newPrice,
      // Simpan adminFeeInput tetap di state; penghitungan effectiveAdminFee dilakukan saat render
    }));
  };

  const handleSelectService = (selectedService) => {
    const isBlockPackage = THERAPIST_INCENTIVE_SERVICES.some((svc) =>
      selectedService.toLowerCase().includes(svc.toLowerCase())
    );
    let price = isBlockPackage
      ? calculateBlockPrice(selectedService, visitNumber, blockPaymentScheme)
      : (SERVICE_PRICES[selectedService] || 0);

    setFormData((prev) => ({
      ...prev,
      serviceTypeInput: selectedService,
      customServicePrice: price
    }));
  };

  const handleSelectDirectMethod = (method) => {
    const price = calculateBlockPrice(method, visitNumber, blockPaymentScheme);
    setFormData((prev) => ({
      ...prev,
      directTherapyMethod: method,
      customServicePrice: price
    }));
  };

  const isBlockMethod = THERAPIST_INCENTIVE_SERVICES.some((svc) =>
    ((registrationType === 'terapis_direct' ? directTherapyMethod : serviceTypeInput) || '')
      .toLowerCase()
      .includes(svc.toLowerCase())
  );

  // Hitung apakah sesi ini adalah sesi nol-biaya (zero-cost block session)
  // Bayar di Akhir: Sesi 1–7 = Rp 0 (service + admin). Sesi 8 = bayar penuh.
  // Bayar di Awal:  Sesi 1 = bayar penuh. Sesi 2–8 = Rp 0 (service + admin).
  const isZeroCostBlockSession = isBlockMethod && registrationType === 'terapis_direct' && (() => {
    const sib = ((Number(visitNumber || 1) - 1) % 8) + 1;
    if (blockPaymentScheme === 'end') return sib < 8;
    if (blockPaymentScheme === 'start') return sib > 1;
    return false;
  })();

  const overtimeFeeNum = Number(overtimeFee || 0);
  const psychologicalReportFeeNum = includePsychologicalReport ? PSYCHOLOGICAL_REPORT_FEE : 0;
  // Biaya admin di-bypass ke Rp 0 untuk sesi nol-biaya pada paket blok
  const effectiveAdminFee = isZeroCostBlockSession ? 0 : Number(adminFeeInput || 0);
  const totalCalculated = Number(customServicePrice || 0) + effectiveAdminFee + overtimeFeeNum + psychologicalReportFeeNum;

  const handleValidatedSubmit = (e) => {
    e.preventDefault();
    const errors = {};

    if (!String(patientName || '').trim()) {
      errors.patientName = 'Nama pasien wajib diisi.';
    }
    const phoneDigits = String(patientPhone || '').replace(/\D/g, '');
    if (!phoneDigits) {
      errors.patientPhone = 'Nomor WhatsApp wajib diisi.';
    } else if (phoneDigits.length < 9) {
      errors.patientPhone = 'Masukkan nomor WhatsApp yang valid (minimal 9 angka).';
    }
    if (patientAge === '' || patientAge === null || patientAge === undefined || Number(patientAge) < 0) {
      errors.patientAge = 'Usia pasien wajib diisi.';
    }
    if (!visitNumber || Number(visitNumber) < 1) {
      errors.visitNumber = 'Nomor kunjungan minimal 1.';
    }
    if (!bookingDate) {
      errors.bookingDate = 'Tanggal sesi wajib dipilih.';
    }
    if (!String(bookingTime || '').trim()) {
      errors.bookingTime = 'Jam sesi wajib diisi (contoh: 10:30 WIB).';
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    onSubmit(e);
  };

  const wrapperClass = isMobileSheet
    ? 'space-y-4'
    : 'sticky top-6 self-start max-h-[calc(100vh-3rem)] overflow-y-auto space-y-4 pr-1 scrollbar-thin scrollbar-thumb-[#EADFD5]';

  const cardClass = isMobileSheet
    ? 'bg-white p-4 sm:p-5'
    : 'bg-white p-6 rounded-2xl border border-[#EADFD5] shadow-sm hover:shadow-md transition-shadow';

  return (
    <div className={wrapperClass}>
      <div className={cardClass}>
        
        {/* HEADER FORM */}
        <div className="border-b border-[#EADFD5] pb-3 mb-4 flex items-center justify-between gap-2">
          <h3 className="font-serif font-bold text-sm text-[#701A24] flex items-center gap-2">
            <EditIcon className="w-4 h-4 text-[#701A24]" />
            Tambah Pasien Baru
          </h3>
          <span className="text-[11px] font-medium text-gray-500">
            <span className="text-red-600 font-bold">*</span> Wajib diisi
          </span>
        </div>

        {bookingMsg && (
          <div
            className={`p-3 rounded-xl mb-4 text-xs font-medium border ${
              bookingMsg.includes('Gagal')
                ? 'bg-red-50 text-red-700 border-red-200'
                : 'bg-emerald-50 text-emerald-700 border-emerald-200'
            }`}
          >
            {bookingMsg}
          </div>
        )}

        <form onSubmit={handleValidatedSubmit} noValidate className="space-y-4 text-sm sm:text-xs">
          
          {/* ============================================================== */}
          {/* BAGIAN 1: DATA PASIEN                                          */}
          {/* ============================================================== */}
          <div className="p-3.5 bg-[#FAF8F5]/70 rounded-xl border border-[#EADFD5] space-y-3">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-[#701A24] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                1
              </span>
              <h4 className="font-bold text-gray-900 text-xs">Data Pasien</h4>
            </div>

            <div>
              <label className="block font-medium text-gray-700 mb-1">
                Nama Pasien <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                placeholder="Contoh: Anindya Putri"
                value={patientName}
                onChange={(e) => handleChange('patientName', e.target.value)}
                className={`w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-[#701A24] focus:border-transparent transition bg-white ${
                  fieldErrors.patientName ? 'border-red-400 bg-red-50/30' : 'border-gray-200'
                }`}
              />
              {fieldErrors.patientName && (
                <p className="text-[11px] text-red-600 font-medium mt-1">{fieldErrors.patientName}</p>
              )}
            </div>

            <div>
              <label className="block font-medium text-gray-700 mb-1">
                No. WhatsApp <span className="text-red-600">*</span>
              </label>
              <input
                type="tel"
                placeholder="Contoh: 081234567890"
                value={patientPhone}
                onChange={(e) => handleChange('patientPhone', e.target.value)}
                className={`w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-[#701A24] focus:border-transparent transition bg-white ${
                  fieldErrors.patientPhone ? 'border-red-400 bg-red-50/30' : 'border-gray-200'
                }`}
              />
              {fieldErrors.patientPhone && (
                <p className="text-[11px] text-red-600 font-medium mt-1">{fieldErrors.patientPhone}</p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-medium text-gray-700 mb-1">
                  Usia (Tahun) <span className="text-red-600">*</span>
                </label>
                <input
                  type="number"
                  min="0"
                  placeholder="Contoh: 25"
                  value={patientAge}
                  onChange={(e) => handleChange('patientAge', e.target.value)}
                  className={`w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-[#701A24] bg-white ${
                    fieldErrors.patientAge ? 'border-red-400 bg-red-50/30' : 'border-gray-200'
                  }`}
                />
                {fieldErrors.patientAge && (
                  <p className="text-[11px] text-red-600 font-medium mt-1">{fieldErrors.patientAge}</p>
                )}
              </div>
              <div>
                <label className="block font-medium text-gray-700 mb-1">
                  Pertemuan Ke- <span className="text-red-600">*</span>
                </label>
                <input
                  type="number"
                  min="1"
                  placeholder="1"
                  value={visitNumber}
                  onChange={(e) => handleChange('visitNumber', e.target.value)}
                  className={`w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-[#701A24] bg-white font-bold text-[#701A24] ${
                    fieldErrors.visitNumber ? 'border-red-400 bg-red-50/30' : 'border-gray-200'
                  }`}
                />
                {fieldErrors.visitNumber && (
                  <p className="text-[11px] text-red-600 font-medium mt-1">{fieldErrors.visitNumber}</p>
                )}
              </div>
            </div>

            {canEditIntake && (
              <div className="pt-2.5 border-t border-[#EADFD5]/80 space-y-2.5">
                <div>
                  <label className="block font-medium text-gray-700 mb-1">
                    Tahu Benang Merah dari mana <span className="text-[11px] text-gray-400 font-normal">(opsional)</span>
                  </label>
                  <select
                    value={sourceChannel}
                    onChange={(e) => handleChange('sourceChannel', e.target.value)}
                    className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 border border-gray-200 rounded-lg outline-none focus:ring-2 focus:ring-[#701A24] bg-white"
                  >
                    <option value="">-- Pilih sumber --</option>
                    {PATIENT_SOURCE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {sourceChannel === 'lainnya' && (
                  <div>
                    <label className="block font-medium text-gray-700 mb-1">
                      Sebutkan sumber lainnya
                    </label>
                    <input
                      type="text"
                      placeholder="Contoh: Poster acara kampus"
                      value={sourceOther}
                      onChange={(e) => handleChange('sourceOther', e.target.value)}
                      className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 border border-gray-200 rounded-lg outline-none focus:ring-2 focus:ring-[#701A24] bg-white"
                    />
                  </div>
                )}

                <div>
                  <label className="block font-medium text-gray-700 mb-1">
                    Pasien lama? <span className="text-[11px] text-gray-400 font-normal">(opsional)</span>
                  </label>
                  <select
                    value={isReturningPatient}
                    onChange={(e) => handleChange('isReturningPatient', e.target.value)}
                    className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 border border-gray-200 rounded-lg outline-none focus:ring-2 focus:ring-[#701A24] bg-white"
                  >
                    <option value="">-- Belum dipilih --</option>
                    <option value="no">Tidak (Pasien Baru)</option>
                    <option value="yes">Ya (Pasien Lama)</option>
                  </select>
                </div>

                {isReturningPatient === 'yes' && (
                  <div>
                    <label className="block font-medium text-gray-700 mb-1">
                      Psikolog sebelumnya
                    </label>
                    <select
                      value={previousPsychologist}
                      onChange={(e) => handleChange('previousPsychologist', e.target.value)}
                      className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 border border-gray-200 rounded-lg outline-none focus:ring-2 focus:ring-[#701A24] bg-white"
                    >
                      {LIST_PSIKOLOG.map((p) => (
                        <option key={p.id} value={p.label}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* ============================================================== */}
          {/* BAGIAN 2: LAYANAN                                              */}
          {/* ============================================================== */}
          <div className="p-3.5 bg-[#FAF8F5]/70 rounded-xl border border-[#EADFD5] space-y-3">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-[#701A24] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                2
              </span>
              <h4 className="font-bold text-gray-900 text-xs">Layanan</h4>
            </div>

            <div>
              <label className="block font-semibold text-gray-700 mb-1.5 text-[11px]">
                Jenis Layanan Utama:
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleChange('registrationType', 'psikolog')}
                  className={`py-2 px-2 rounded-xl text-[11px] font-semibold transition border flex items-center justify-center gap-1.5 cursor-pointer ${
                    registrationType === 'psikolog'
                      ? 'bg-[#701A24] text-white border-[#701A24] shadow-xs'
                      : 'bg-white text-gray-600 border-gray-200 hover:border-[#701A24]/40'
                  }`}
                >
                  <StethoscopeIcon className="w-3.5 h-3.5" />
                  Psikolog
                </button>
                <button
                  type="button"
                  onClick={() => handleChange('registrationType', 'terapis_direct')}
                  className={`py-2 px-2 rounded-xl text-[11px] font-semibold transition border flex items-center justify-center gap-1.5 cursor-pointer ${
                    registrationType === 'terapis_direct'
                      ? 'bg-blue-700 text-white border-blue-700 shadow-xs'
                      : 'bg-white text-gray-600 border-gray-200 hover:border-blue-400'
                  }`}
                >
                  <SparklesIcon className="w-3.5 h-3.5" />
                  Terapi Langsung
                </button>
              </div>
            </div>

            {registrationType === 'psikolog' ? (
              <div className="space-y-2.5">
                <div>
                  <label className="block font-semibold text-[#701A24] mb-1">
                    Pilih Psikolog
                  </label>
                  <select
                    value={assignedPsychologist}
                    onChange={(e) => handleChange('assignedPsychologist', e.target.value)}
                    className="w-full px-3 py-2 border border-[#701A24]/30 bg-white rounded-lg outline-none font-medium text-gray-800 focus:ring-2 focus:ring-[#701A24]"
                  >
                    {LIST_PSIKOLOG.map((p, idx) => (
                      <option key={idx} value={p.label}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-gray-700 mb-1">
                    Nama Layanan Psikologi
                  </label>
                  <select
                    value={serviceTypeInput}
                    onChange={(e) => handleSelectService(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg outline-none font-medium text-gray-800 bg-white focus:ring-2 focus:ring-[#701A24] text-xs"
                  >
                    <option value="">-- Pilih Layanan --</option>
                    <optgroup label="── Layanan Konseling & Terapi ──">
                      <option value="Konseling Anak, Remaja, Dewasa (60 menit)">Konseling Anak, Remaja, Dewasa (60 menit) — Rp 300.000</option>
                      <option value="Konseling Couple (Pra Nikah) (60 menit)">Konseling Couple (Pra Nikah) (60 menit) — Rp 500.000</option>
                      <option value="Konseling Marital / Rumah Tangga (60 menit)">Konseling Marital / Rumah Tangga (60 menit) — Rp 700.000</option>
                      <option value="Konseling Keluarga (60 menit)">Konseling Keluarga (60 menit) — Rp 800.000</option>
                      <option value="Psikoterapi">Psikoterapi — Rp 400.000</option>
                    </optgroup>
                    <optgroup label="── Asesmen & Tes Psikologi ──">
                      <option value="Asesmen Klinis Dewasa">Asesmen Klinis Dewasa — Rp 500.000</option>
                      <option value="Tes IQ">Tes IQ — Rp 350.000</option>
                      <option value="Tes IQ WAIS / WISC">Tes IQ WAIS / WISC — Rp 750.000</option>
                      <option value="Tes Kepribadian">Tes Kepribadian — Rp 400.000</option>
                      <option value="Tes Minat">Tes Minat — Rp 450.000</option>
                      <option value="Tes Minat Potensial (Minat + IQ)">Tes Minat Potensial (Minat + IQ) — Rp 600.000</option>
                      <option value="Tes CTKI">Tes CTKI — Rp 450.000</option>
                    </optgroup>
                    <optgroup label="── Dokumen & Laporan ──">
                      <option value="Laporan Hasil Pemeriksaan Psikologis">Laporan Hasil Pemeriksaan Psikologis — Rp 150.000</option>
                    </optgroup>
                    <optgroup label="── Layanan Lainnya ──">
                      <option value="Layanan Lainnya">Layanan Lainnya (Isi Tarif Sendiri)</option>
                    </optgroup>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-gray-700 mb-1">
                    Tarif Layanan
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-2 text-gray-500 font-semibold">Rp</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="0"
                      value={formatRibuan(customServicePrice)}
                      onChange={(e) => handleChange('customServicePrice', parseRibuan(e.target.value))}
                      className="w-full pl-9 pr-3 py-2 border border-gray-200 rounded-lg outline-none font-bold text-gray-800 bg-white focus:ring-2 focus:ring-[#701A24]"
                    />
                  </div>
                </div>

                {/* Opsional Checkbox: Laporan Hasil Pemeriksaan Psikologis */}
                <div className="p-2.5 bg-amber-50/70 rounded-xl border border-amber-200">
                  <label className="flex items-start gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={Boolean(includePsychologicalReport)}
                      onChange={(e) => handleChange('includePsychologicalReport', e.target.checked)}
                      className="mt-0.5 w-4 h-4 text-[#701A24] rounded border-amber-300 focus:ring-[#701A24] cursor-pointer"
                    />
                    <div>
                      <span className="font-semibold text-amber-950 text-[11px] block">
                        Sertakan Laporan Tertulis Psikolog (+Rp 150.000)
                      </span>
                      <span className="text-[11px] text-amber-800 leading-snug block mt-0.5">
                        Centang jika pasien meminta laporan tertulis hasil pemeriksaan. Biaya Rp 150.000 otomatis ditambahkan ke nota.
                      </span>
                    </div>
                  </label>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5 bg-blue-50/50 p-3 rounded-xl border border-blue-100">
                <div>
                  <label className="block font-semibold text-blue-900 mb-1 text-[11px]">
                    Jenis Layanan Terapi
                  </label>
                  <select
                    value={directTherapyMethod}
                    onChange={(e) => handleSelectDirectMethod(e.target.value)}
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg outline-none font-medium text-gray-800 bg-white"
                  >
                    <option value="Terapi Anak Spesial">Terapi Anak Spesial — Rp 150.000/sesi</option>
                    <option value="Kelas Anak Usia Dini (Pra-Literasi)">Kelas Anak Usia Dini (Pra-Literasi) — Rp 500.000/paket 8 sesi</option>
                    <option value="Bimbingan Belajar Intensif SD">Bimbingan Belajar Intensif SD — Rp 600.000/8 pertemuan</option>
                    <option value="Shadow Teacher">Shadow Teacher — Sesuai Kebutuhan</option>
                  </select>
                </div>

                {/* Skema Penagihan Paket 8 Pertemuan */}
                {isBlockMethod && (
                  <div className="p-2.5 bg-white rounded-lg border border-blue-200 space-y-1.5">
                    <label className="block font-semibold text-blue-950 text-[11px]">
                      Waktu Pembayaran Paket (8 Pertemuan):
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleBlockSchemeChange('start')}
                        className={`px-2 py-1.5 rounded-md text-[10px] font-semibold text-center border transition cursor-pointer ${
                          blockPaymentScheme === 'start'
                            ? 'bg-blue-700 text-white border-blue-700 shadow-xs'
                            : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                        }`}
                      >
                        Bayar di Awal (Ke-1)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleBlockSchemeChange('end')}
                        className={`px-2 py-1.5 rounded-md text-[10px] font-semibold text-center border transition cursor-pointer ${
                          blockPaymentScheme === 'end'
                            ? 'bg-blue-700 text-white border-blue-700 shadow-xs'
                            : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                        }`}
                      >
                        Bayar di Akhir (Ke-8)
                      </button>
                    </div>
                    <p className="text-[10px] text-blue-800 leading-tight">
                      {blockPaymentScheme === 'end'
                        ? 'Pertemuan 1–7 dicatat Rp 0. Biaya paket ditagihkan saat pertemuan ke-8.'
                        : 'Biaya paket ditagihkan di pertemuan ke-1. Pertemuan 2–8 dicatat Rp 0.'}
                    </p>
                  </div>
                )}

                <div>
                  <label className="block font-semibold text-blue-900 mb-1 text-[11px]">
                    Pilih Terapis
                  </label>
                  <select
                    value={directTherapist}
                    onChange={(e) => handleChange('directTherapist', e.target.value)}
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg outline-none font-medium text-gray-800 bg-white"
                  >
                    {activeTherapistList.length === 0 ? (
                      <option value="">-- Memuat Daftar Terapis... --</option>
                    ) : (
                      activeTherapistList.map((t, idx) => (
                        <option key={idx} value={t}>
                          {t}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* ============================================================== */}
          {/* BAGIAN 3: JADWAL                                               */}
          {/* ============================================================== */}
          <div className="p-3.5 bg-[#FAF8F5]/70 rounded-xl border border-[#EADFD5] space-y-3">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-[#701A24] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                3
              </span>
              <h4 className="font-bold text-gray-900 text-xs flex items-center gap-1.5">
                <CalendarIcon className="w-3.5 h-3.5 text-[#701A24]" />
                Jadwal
              </h4>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-medium text-gray-700 mb-1">
                  Tanggal Sesi <span className="text-red-600">*</span>
                </label>
                <input
                  type="date"
                  value={bookingDate}
                  onChange={(e) => handleChange('bookingDate', e.target.value)}
                  className={`w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-[#701A24] bg-white text-xs ${
                    fieldErrors.bookingDate ? 'border-red-400 bg-red-50/30' : 'border-gray-200'
                  }`}
                />
                {fieldErrors.bookingDate && (
                  <p className="text-[11px] text-red-600 font-medium mt-1">{fieldErrors.bookingDate}</p>
                )}
              </div>
              <div>
                <label className="block font-medium text-gray-700 mb-1">
                  Jam Sesi <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  placeholder="10:30 WIB"
                  value={bookingTime}
                  onChange={(e) => handleChange('bookingTime', e.target.value)}
                  className={`w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-[#701A24] bg-white text-xs ${
                    fieldErrors.bookingTime ? 'border-red-400 bg-red-50/30' : 'border-gray-200'
                  }`}
                />
                {fieldErrors.bookingTime && (
                  <p className="text-[11px] text-red-600 font-medium mt-1">{fieldErrors.bookingTime}</p>
                )}
              </div>
            </div>

            {/* Tambahan Waktu Sesi (Opsional) */}
            <div className="p-2.5 bg-amber-50/60 rounded-xl border border-amber-200/80 space-y-2">
              <label className="block font-semibold text-amber-950 flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1.5">
                  <ClockIcon className="w-3.5 h-3.5 text-amber-700" />
                  Tambahan Waktu Sesi (Opsional)
                </span>
                {overtimeFeeNum > 0 && (
                  <span className="text-[10px] bg-amber-200 text-amber-900 px-2 py-0.5 rounded-full font-bold">
                    +{formatRupiah(overtimeFeeNum)}
                  </span>
                )}
              </label>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-medium text-amber-900 mb-0.5">
                    Lama Tambahan (Menit)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="15"
                    placeholder="Contoh: 15"
                    value={overtimeMinutes || ''}
                    onChange={(e) => {
                      const mins = Math.max(0, parseInt(e.target.value, 10) || 0);
                      const autoFee = Math.ceil(mins / 15) * 50000;
                      setFormData((prev) => ({
                        ...prev,
                        overtimeMinutes: mins,
                        overtimeFee: autoFee
                      }));
                    }}
                    className="w-full px-2.5 py-1.5 border border-amber-300 rounded-lg outline-none font-bold text-gray-800 bg-white text-xs focus:ring-2 focus:ring-[#701A24]"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-medium text-amber-900 mb-0.5">
                    Biaya Tambahan Waktu
                  </label>
                  <div className="relative">
                    <span className="absolute left-2.5 top-1.5 text-gray-500 font-semibold text-[11px]">Rp</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="50.000"
                      value={formatRibuan(overtimeFee)}
                      onChange={(e) => {
                        handleChange('overtimeFee', parseRibuan(e.target.value));
                      }}
                      className="w-full pl-8 pr-2.5 py-1.5 border border-amber-300 rounded-lg outline-none font-bold text-gray-800 bg-white text-xs focus:ring-2 focus:ring-[#701A24]"
                    />
                  </div>
                </div>
              </div>
              <p className="text-[10px] text-amber-800 leading-tight">
                Setiap kelipatan 15 menit otomatis dihitung Rp 50.000 (bisa diubah manual jika perlu).
              </p>
            </div>
          </div>

          {/* ============================================================== */}
          {/* BAGIAN 4: PEMBAYARAN                                           */}
          {/* ============================================================== */}
          <div className="p-3.5 bg-[#FAF8F5]/70 rounded-xl border border-[#EADFD5] space-y-3">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-[#701A24] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                4
              </span>
              <h4 className="font-bold text-gray-900 text-xs">Pembayaran</h4>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {/* Admin yang Menangani */}
              <div className="p-2.5 bg-white rounded-xl border border-slate-200">
                <label className="block font-semibold text-slate-800 mb-1 flex items-center gap-1.5 text-[11px]">
                  <UserIcon className="w-3.5 h-3.5 text-slate-600" />
                  Admin yang Menangani
                </label>
                <select
                  value={handleBy}
                  onChange={(e) => handleChange('handleBy', e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg outline-none font-bold text-gray-800 bg-white focus:ring-2 focus:ring-[#701A24]"
                >
                  {ADMIN_HANDLERS.map((handler, idx) => (
                    <option key={idx} value={handler}>
                      {handler === 'Suparnoto'
                        ? 'Suparnoto (Aktif Des 2026+)'
                        : handler === 'Fauzan'
                        ? 'Fauzan (Arsip Okt–Nov 2026)'
                        : handler}
                    </option>
                  ))}
                </select>
                <p className="text-[10px] text-slate-500 mt-1">
                  Admin periode ini: <strong className="text-[#701A24]">{getAdminByPeriod(bookingDate)}</strong>
                </p>
              </div>

              {/* Metode Pembayaran */}
              <div className="p-2.5 bg-white rounded-xl border border-amber-200">
                <label className="block font-semibold text-amber-900 mb-1 flex items-center gap-1.5 text-[11px]">
                  <CreditCardIcon className="w-3.5 h-3.5 text-amber-700" />
                  Metode Pembayaran
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => handleChange('paymentMethod', e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-amber-300 rounded-lg outline-none font-bold text-gray-800 bg-white focus:ring-2 focus:ring-[#701A24]"
                >
                  {PAYMENT_METHODS.map((method, idx) => (
                    <option key={idx} value={method}>
                      {method}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Biaya Administrasi Klinik */}
            <div>
              <label className="block font-medium text-gray-700 mb-1">Biaya Administrasi Klinik</label>
              {isZeroCostBlockSession ? (
                <div className="w-full px-3 py-2 border border-gray-200 rounded-lg bg-gray-50 text-gray-500 font-bold text-xs flex flex-wrap items-center gap-1.5">
                  <span>Rp 0</span>
                  <span className="text-[10px] font-normal text-gray-500">
                    — {blockPaymentScheme === 'end' ? 'Ditagihkan di pertemuan ke-8' : 'Sudah dibayar di pertemuan ke-1'}
                  </span>
                </div>
              ) : (
                <div className="relative">
                  <span className="absolute left-3 top-2 text-gray-500 font-semibold">Rp</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="30.000"
                    value={formatRibuan(adminFeeInput)}
                    onChange={(e) => handleChange('adminFeeInput', parseRibuan(e.target.value))}
                    className="w-full pl-9 pr-3 py-2 border border-gray-200 rounded-lg outline-none font-bold text-gray-800 focus:ring-2 focus:ring-[#701A24] bg-white"
                  />
                </div>
              )}
            </div>

            {/* TOTAL ESTIMASI BIAYA */}
            <div className={`p-3 rounded-xl border font-semibold flex justify-between items-center text-xs ${
              isZeroCostBlockSession
                ? 'bg-blue-50/40 border-blue-200 text-blue-800'
                : 'bg-white border-[#EADFD5] text-gray-700'
            }`}>
              <span>Perkiraan Total Biaya:</span>
              <span className={`font-bold text-sm ${isZeroCostBlockSession ? 'text-blue-700' : 'text-[#701A24]'}`}>
                {isZeroCostBlockSession ? 'Rp 0 (Paket Pertemuan)' : formatRupiah(totalCalculated)}
              </span>
            </div>
          </div>

          {/* SUBMIT BUTTON */}
          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[44px] py-3 bg-[#701A24] text-white rounded-xl font-bold hover:bg-[#54121B] transition-all duration-200 shadow-md hover:shadow-lg disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
          >
            <CheckIcon className="w-4 h-4" />
            {submitting ? 'Menyimpan Pendaftaran...' : 'Simpan Pendaftaran Pasien'}
          </button>
        </form>

      </div>
    </div>
  );
}
