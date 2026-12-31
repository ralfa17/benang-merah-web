import React, { useState } from 'react';
import { CloseIcon, CheckIcon, CalendarIcon, SparklesIcon, CreditCardIcon, UserIcon } from './icons';
import { SERVICE_PRICES, PAYMENT_METHODS, ADMIN_HANDLERS } from '../lib/constants';
import { formatRupiah, getAdminByPeriod } from '../lib/helpers';

const formatRibuan = (val) => {
  const digits = String(val ?? '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};

const parseRibuan = (str) => {
  const digits = String(str ?? '').replace(/\D/g, '');
  return digits ? Number(digits) : 0;
};

const DIRECT_SERVICE_OPTIONS = [
  'Terapi Anak Spesial',
  'Kelas Anak Usia Dini (Pra-Literasi)',
  'Bimbingan Belajar Intensif SD',
  'Shadow Teacher'
];

export default function StartNewBlockModal({
  patientGroup,
  previousBlock,
  nextBlockNumber = 2,
  activeTherapistList = [],
  hasAdminAccess = false,
  onClose,
  onConfirm,
  saving = false,
  errorMsg = ''
}) {
  const todayStr = new Date().toISOString().slice(0, 10);
  const defaultService = previousBlock?.serviceType || patientGroup?.latestSession?.service_type || 'Kelas Anak Usia Dini (Pra-Literasi)';
  const defaultPrice = SERVICE_PRICES[defaultService] ?? (previousBlock?.blockPrice || 0);
  const defaultTherapist = previousBlock?.assignedTherapist || patientGroup?.assignedTherapist || activeTherapistList[0] || '';

  const [serviceType, setServiceType] = useState(defaultService);
  const [assignedTherapist, setAssignedTherapist] = useState(defaultTherapist);
  const [targetSessions, setTargetSessions] = useState(previousBlock?.targetSessions || 8);
  const [paymentScheme, setPaymentScheme] = useState('start'); // 'start' | 'end'
  const [blockPrice, setBlockPrice] = useState(defaultPrice);
  const [adminFee, setAdminFee] = useState(hasAdminAccess ? 30000 : 0);
  const [bookingDate, setBookingDate] = useState(todayStr);
  const [bookingTime, setBookingTime] = useState('09:00 WIB');
  const [handleBy, setHandleBy] = useState(getAdminByPeriod(todayStr));
  const [paymentMethod, setPaymentMethod] = useState(PAYMENT_METHODS[0]);
  const [localError, setLocalError] = useState('');

  if (!patientGroup) return null;

  const isPayAtEnd = paymentScheme === 'end';
  const effectiveFirstSessionTotal = isPayAtEnd ? 0 : Number(blockPrice || 0) + Number(adminFee || 0);

  const handleServiceChange = (nextSvc) => {
    setServiceType(nextSvc);
    setBlockPrice(SERVICE_PRICES[nextSvc] ?? 0);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const tSessions = Math.max(1, parseInt(targetSessions, 10) || 8);
    if (!bookingDate) {
      setLocalError('Tanggal sesi pertama wajib dipilih.');
      return;
    }
    if (!bookingTime.trim()) {
      setLocalError('Jam sesi pertama wajib diisi.');
      return;
    }
    if (!assignedTherapist) {
      setLocalError('Terapis penanggung jawab wajib dipilih.');
      return;
    }
    setLocalError('');
    onConfirm({
      patientGroup,
      previousBlock,
      nextBlockNumber,
      serviceType,
      assignedTherapist,
      targetSessions: tSessions,
      paymentScheme,
      blockPrice: Number(blockPrice || 0),
      adminFee: Number(adminFee || 0),
      bookingDate,
      bookingTime: bookingTime.trim(),
      handleBy,
      paymentMethod
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-stone-900/50 backdrop-blur-xs p-0 sm:p-4 overflow-y-auto print:hidden"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl border border-[#EADFD5] shadow-2xl max-h-[92vh] overflow-y-auto animate-fade-up">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-sm border-b border-[#EADFD5] px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#701A24]/10 text-[#701A24] flex items-center justify-center shrink-0">
              <SparklesIcon className="w-4 h-4" />
            </span>
            <div>
              <h3 className="font-serif font-bold text-base text-[#701A24]">
                Mulai Blok {nextBlockNumber}
              </h3>
              <p className="text-[11px] text-gray-500">
                Pasien sama: <strong className="text-gray-800">{patientGroup.patientName}</strong> (riwayat Blok {previousBlock?.blockNumber || nextBlockNumber - 1} tetap tersimpan)
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Tutup"
            className="min-w-[40px] min-h-[40px] rounded-xl border border-[#EADFD5] flex items-center justify-center text-gray-600 hover:text-[#701A24] hover:bg-[#FAF8F5] cursor-pointer"
          >
            <CloseIcon className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-sm sm:text-xs">
          {(localError || errorMsg) && (
            <div className="p-3 rounded-xl bg-red-50 text-red-700 border border-red-200 font-medium text-xs">
              {localError || errorMsg}
            </div>
          )}

          {/* Ringkasan Identitas Terbawa */}
          <div className="p-3 rounded-xl bg-[#FAF8F5] border border-[#EADFD5] space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-gray-500 flex items-center gap-1.5">
                <UserIcon className="w-3.5 h-3.5 text-[#701A24]" />
                Pasien (tidak dibuat ulang)
              </span>
              <span className="font-bold text-gray-900">{patientGroup.patientName}</span>
            </div>

            <div>
              <label className="block font-semibold text-gray-700 mb-1">
                Jenis Layanan
              </label>
              <select
                value={serviceType}
                onChange={(e) => handleServiceChange(e.target.value)}
                className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 border border-gray-200 rounded-lg bg-white outline-none focus:ring-2 focus:ring-[#701A24]"
              >
                {DIRECT_SERVICE_OPTIONS.map((svc) => (
                  <option key={svc} value={svc}>
                    {svc}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block font-semibold text-gray-700 mb-1">
                  Terapis PJ
                </label>
                <select
                  value={assignedTherapist}
                  onChange={(e) => setAssignedTherapist(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 border border-gray-200 rounded-lg bg-white outline-none focus:ring-2 focus:ring-[#701A24]"
                >
                  {activeTherapistList.length === 0 ? (
                    <option value={assignedTherapist}>{assignedTherapist || 'Memuat...'}</option>
                  ) : (
                    Array.from(new Set([assignedTherapist, ...activeTherapistList].filter(Boolean))).map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">
                  Jumlah Sesi / Blok
                </label>
                <input
                  type="number"
                  min="1"
                  max="100"
                  value={targetSessions}
                  onChange={(e) => setTargetSessions(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 border border-gray-200 rounded-lg bg-white font-bold text-[#701A24] outline-none focus:ring-2 focus:ring-[#701A24]"
                />
              </div>
            </div>
          </div>

          {/* Paket & Pembayaran Blok Baru */}
          <div className="p-3 rounded-xl bg-[#FAF8F5] border border-[#EADFD5] space-y-2.5">
            <h4 className="font-bold text-xs text-[#701A24] flex items-center gap-1.5">
              <CreditCardIcon className="w-3.5 h-3.5" />
              Paket &amp; Pembayaran Blok {nextBlockNumber}
            </h4>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPaymentScheme('start')}
                className={`min-h-[44px] sm:min-h-[36px] px-2.5 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                  paymentScheme === 'start'
                    ? 'bg-[#701A24] text-white border-[#701A24] shadow-xs'
                    : 'bg-white text-gray-700 border-[#EADFD5] hover:bg-stone-50'
                }`}
              >
                Bayar di Awal (Sesi 1)
              </button>
              <button
                type="button"
                onClick={() => setPaymentScheme('end')}
                className={`min-h-[44px] sm:min-h-[36px] px-2.5 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                  paymentScheme === 'end'
                    ? 'bg-[#701A24] text-white border-[#701A24] shadow-xs'
                    : 'bg-white text-gray-700 border-[#EADFD5] hover:bg-stone-50'
                }`}
              >
                Bayar di Akhir (Sesi {Math.max(1, parseInt(targetSessions, 10) || 8)})
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-medium text-gray-700 mb-1">Harga Paket Blok</label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 sm:top-2 text-gray-500 font-semibold">Rp</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formatRibuan(blockPrice)}
                    onChange={(e) => setBlockPrice(parseRibuan(e.target.value))}
                    className="w-full min-h-[44px] sm:min-h-[38px] pl-9 pr-3 py-2 border border-gray-200 rounded-lg bg-white font-bold text-gray-800 outline-none focus:ring-2 focus:ring-[#701A24]"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium text-gray-700 mb-1">Biaya Admin</label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 sm:top-2 text-gray-500 font-semibold">Rp</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formatRibuan(adminFee)}
                    onChange={(e) => setAdminFee(parseRibuan(e.target.value))}
                    className="w-full min-h-[44px] sm:min-h-[38px] pl-9 pr-3 py-2 border border-gray-200 rounded-lg bg-white font-bold text-gray-800 outline-none focus:ring-2 focus:ring-[#701A24]"
                  />
                </div>
              </div>
            </div>

            {hasAdminAccess && (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-medium text-gray-700 mb-1">Admin yang Menangani</label>
                  <select
                    value={handleBy}
                    onChange={(e) => setHandleBy(e.target.value)}
                    className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 py-2 border border-gray-200 rounded-lg bg-white font-semibold text-gray-800 outline-none focus:ring-2 focus:ring-[#701A24]"
                  >
                    {ADMIN_HANDLERS.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-gray-700 mb-1">Metode Pembayaran</label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 py-2 border border-gray-200 rounded-lg bg-white font-semibold text-gray-800 outline-none focus:ring-2 focus:ring-[#701A24]"
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <div className="p-2.5 rounded-lg bg-white border border-[#EADFD5] flex items-center justify-between text-xs">
              <span className="text-gray-600 font-medium">Tagihan Sesi 1 Blok {nextBlockNumber}:</span>
              <span className="font-bold text-[#701A24]">
                {isPayAtEnd ? 'Rp 0 (Ditagih di akhir blok)' : formatRupiah(effectiveFirstSessionTotal)}
              </span>
            </div>
          </div>

          {/* Jadwal Sesi 1 Blok Baru */}
          <div className="p-3 rounded-xl bg-[#FAF8F5] border border-[#EADFD5] space-y-2.5">
            <h4 className="font-bold text-xs text-[#701A24] flex items-center gap-1.5">
              <CalendarIcon className="w-3.5 h-3.5" />
              Jadwal Sesi 1 / {Math.max(1, parseInt(targetSessions, 10) || 8)} (Blok {nextBlockNumber})
            </h4>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-medium text-gray-700 mb-1">Tanggal</label>
                <input
                  type="date"
                  value={bookingDate}
                  onChange={(e) => {
                    setBookingDate(e.target.value);
                    setHandleBy(getAdminByPeriod(e.target.value));
                  }}
                  className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 border border-gray-200 rounded-lg bg-white outline-none focus:ring-2 focus:ring-[#701A24]"
                />
              </div>
              <div>
                <label className="block font-medium text-gray-700 mb-1">Jam</label>
                <input
                  type="text"
                  placeholder="09:00 WIB"
                  value={bookingTime}
                  onChange={(e) => setBookingTime(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 border border-gray-200 rounded-lg bg-white outline-none focus:ring-2 focus:ring-[#701A24]"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 min-h-[44px] px-4 py-2.5 bg-[#701A24] hover:bg-[#581524] text-white font-bold rounded-xl shadow-md transition flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              <CheckIcon className="w-4 h-4" />
              <span>{saving ? 'Menyimpan...' : `Simpan & Mulai Blok ${nextBlockNumber}`}</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="min-h-[44px] px-4 py-2.5 bg-white hover:bg-gray-50 text-gray-700 border border-[#EADFD5] font-semibold rounded-xl cursor-pointer"
            >
              Batal
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
