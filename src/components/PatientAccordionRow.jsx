import React, { useState } from 'react';
import {
  UserIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  ClockIcon,
  CalendarIcon,
  CreditCardIcon,
  StethoscopeIcon,
  EditIcon,
  ReceiptIcon,
  TrashIcon,
  PlusIcon,
  LockIcon,
  CheckIcon,
  PhoneIcon,
  DownloadIcon
} from './icons';
import { formatRupiah, formatDate, parseAppointmentNotes, getAdminByPeriod } from '../lib/helpers';
import { LIST_PSIKOLOG, THERAPIST_INCENTIVE_SERVICES, THERAPIST_INCENTIVE_SESSION_THRESHOLD } from '../lib/constants';
import { exportPsychologistReportDocx, exportTherapistProgressDocx } from '../lib/docxExport';
import PatientIntakeSection from './PatientIntakeSection';
import PatientHppFolder from './PatientHppFolder';
import { computePatientBlockSummary } from '../lib/blocks';

export default function PatientAccordionRow({
  patientGroup,
  isOpenDefault = false,
  isExpanded,
  onToggle,
  userRole,
  userName,
  hasMasterAccess = false,
  hasAdminAccess,
  hasPsychologistAccess,
  hasTherapistAccess,
  matchesTherapistAssignment,
  isSimulatingRole = false,
  isRealMaster = false,
  onOpenMedicalModal,
  onOpenTherapyModal,
  onOpenEditModal,
  onOpenReceiptModal,
  onDeleteSession,
  onQuickAddSession,
  onTherapistAddSession,
  onTherapistEditSchedule,
  intakeData = null,
  onIntakeSaved,
  currentUserId = null,
  patientBlocks = [],
  onStartNewBlock
}) {

  const [localIsOpen, setLocalIsOpen] = useState(isOpenDefault);
  const isOpen = typeof isExpanded === 'boolean' ? isExpanded : localIsOpen;

  const handleToggleAccordion = () => {
    if (onToggle) {
      onToggle();
    } else {
      setLocalIsOpen(!localIsOpen);
    }
  };

  const {
    patientName,
    age,
    phone,
    sessions = [],
    totalSessions,
    latestSession,
    hasPendingPayment
  } = patientGroup;

  // Cek apakah pasien ini ditugaskan ke terapis yang sedang login
  const isAssignedToThisTherapist = sessions.some((s) => {
    if (typeof matchesTherapistAssignment === 'function') {
      return matchesTherapistAssignment(s.assigned_terapis, userName);
    }
    const at = (s.assigned_terapis || '').toLowerCase();
    const un = (userName || '').toLowerCase();
    return at && un && (at.includes(un) || un.includes(at));
  });

  // Cek apakah pasien ini ditugaskan ke psikolog yang sedang login
  const isAssignedToThisPsychologist = sessions.some((s) => {
    const docLower = (s.doctor_name || '').toLowerCase();
    const currentNameLower = (userName || '').toLowerCase();
    return (
      LIST_PSIKOLOG.some((p) => {
        const matchesUser = p.keywords.some((k) => currentNameLower.includes(k));
        const matchesDoc = p.keywords.some((k) => docLower.includes(k));
        return matchesUser && matchesDoc;
      }) || docLower.includes(currentNameLower)
    );
  });

  // Aturan STRICT POV ISOLATION:
  // - Master IT (saat default / non-simulasi: hasMasterAccess=true) & Admin: Akses penuh tanpa sensor identitas
  // - Saat Master memilih Simulasi POV Nakes (hasMasterAccess=false): Tampilan wajib 100% mengikuti POV Nakes! Dilarang bypass!
  // - Psikolog: Hanya akses penuh untuk pasien rujukan/binaan miliknya; pasien rekan lain DIHILANGKAN TOTAL
  // - Terapis: Hanya akses penuh untuk pasien rujukan/binaan miliknya; pasien rekan lain DIHILANGKAN TOTAL
  let canViewPatientIdentity = false;
  if (hasMasterAccess || hasAdminAccess) {
    canViewPatientIdentity = true;
  } else if (hasPsychologistAccess && isAssignedToThisPsychologist) {
    canViewPatientIdentity = true;
  } else if (hasTherapistAccess && isAssignedToThisTherapist) {
    canViewPatientIdentity = true;
  }

  // Strict POV: Jika bukan pasien hak aksesnya, hilangkan baris TOTAL dari tampilan UI
  if (!canViewPatientIdentity) {
    return null;
  }

  // Ringkasan blok layanan Direct Terapis (mendukung data lama sebagai Blok 1 implisit)
  const blockSummary = computePatientBlockSummary(sessions, patientBlocks);
  const activeBlockSessionsCount = blockSummary.currentBlock
    ? blockSummary.currentBlock.completedSessions
    : 0;
  const activeBlockTargetSessions = blockSummary.currentBlock
    ? blockSummary.currentBlock.targetSessions
    : THERAPIST_INCENTIVE_SESSION_THRESHOLD;
  const canClickStartNextBlock = Boolean(
    blockSummary.isDirectPatient &&
    blockSummary.canStartNextBlock &&
    onStartNewBlock &&
    (hasAdminAccess || (!isSimulatingRole && hasTherapistAccess && isAssignedToThisTherapist))
  );

  // Incentive Session Indicator (hanya untuk Terapis & Master)
  const incentiveSessions = sessions.filter(s => {
    const st = (s.service_type || s.category || '').toLowerCase();
    return THERAPIST_INCENTIVE_SERVICES.some(svc =>
      st.includes(svc.toLowerCase()) || svc.toLowerCase().includes(st)
    );
  });
  const isIncentiveService = incentiveSessions.length > 0;
  const incentiveCount = blockSummary.isDirectPatient && blockSummary.currentBlock
    ? activeBlockSessionsCount
    : incentiveSessions.length;
  const incentiveReady = blockSummary.isDirectPatient && blockSummary.currentBlock
    ? activeBlockSessionsCount >= activeBlockTargetSessions
    : incentiveCount >= THERAPIST_INCENTIVE_SESSION_THRESHOLD;

  // Prioritas jadwal: cari sesi mendatang terdekat (>= hari ini), atau fallback ke sesi terakhir
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const upcomingSessions = sessions
    .filter((s) => (s.booking_date || '').slice(0, 10) >= todayStr)
    .sort((a, b) => (a.booking_date || '').localeCompare(b.booking_date || ''));
  const nextSession = upcomingSessions[0] || null;
  const displaySession = nextSession || latestSession;
  const isUpcomingSession = Boolean(nextSession);

  return (
    <div className="border border-[#EADFD5] rounded-2xl overflow-hidden bg-white shadow-xs hover:shadow-md transition-all duration-200">
      {/* HEADER CARD SINGLE ROW (KLIK UNTUK BUKA/TUTUP ACCORDION) */}
      <div
        onClick={handleToggleAccordion}
        className="p-4 sm:p-5 cursor-pointer bg-white hover:bg-[#FAF8F5]/80 transition-colors flex flex-col md:flex-row md:items-center justify-between gap-3 select-none"
      >
        {/* Prioritas 1 & 2: Nama Pasien & Jadwal Sesi Berikutnya */}
        <div className="flex items-start sm:items-center gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#701A24]/10 border border-[#701A24]/20 flex items-center justify-center text-[#701A24] shrink-0">
            <UserIcon className="w-5 h-5 text-[#701A24]" />
          </div>

          <div className="min-w-0">
            <h4 className="font-serif font-bold text-base text-gray-900 leading-tight truncate">
              {patientName}
            </h4>

            {displaySession && (
              <p className="flex items-center gap-1.5 text-sm sm:text-xs text-slate-600 mt-1 font-medium">
                <CalendarIcon className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-[#701A24] shrink-0" />
                <span>
                  {isUpcomingSession ? 'Jadwal Berikutnya:' : 'Sesi Terakhir:'}{' '}
                  <strong className="text-gray-800">{formatDate(displaySession.booking_date)}</strong>
                  {displaySession.booking_time ? ` (${displaySession.booking_time})` : ''}
                </span>
              </p>
            )}
          </div>
        </div>

        {/* Prioritas 3 & Aksi Utama: Status Pembayaran, "+ Sesi Lanjutan", & Toggle Detail */}
        <div className="flex flex-wrap items-center justify-between md:justify-end gap-2.5 shrink-0 pt-2.5 md:pt-0 border-t md:border-t-0 border-[#EADFD5]">
          {hasPendingPayment ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-orange-50 text-orange-700 border border-orange-200">
              <span className="w-2 h-2 rounded-full bg-orange-500"></span>
              Belum Lunas
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
              <CheckIcon className="w-3.5 h-3.5 text-emerald-600" />
              Lunas
            </span>
          )}

          <div className="flex items-center gap-2">
            {hasAdminAccess && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onQuickAddSession(patientGroup);
                }}
                title="Tambah Sesi Lanjutan untuk Pasien Ini"
                className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 bg-[#701A24] hover:bg-[#581524] text-white rounded-xl text-sm sm:text-xs font-semibold transition flex items-center gap-1.5 shadow-xs active:scale-95 cursor-pointer"
              >
                <PlusIcon className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                <span>Sesi Lanjutan</span>
              </button>
            )}

            {/* Tombol Mandiri Terapis: Tambah Sesi Lanjutan untuk Pasien Binaan */}
            {/* isSimulatingRole: saat Master simulasi POV terapis, tombol dikunci (View-Only Mode) */}
            {!hasAdminAccess && hasTherapistAccess && isAssignedToThisTherapist && (
              isSimulatingRole ? (
                <span
                  className="min-h-[44px] sm:min-h-[38px] px-3 py-2 bg-slate-100 text-slate-500 rounded-xl text-sm sm:text-xs font-semibold border border-slate-200 flex items-center gap-1.5 cursor-not-allowed select-none"
                  title="Mode Simulasi: Aksi Tambah Sesi tidak tersedia saat Switch View aktif"
                >
                  👁 View Only
                </span>
              ) : (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onTherapistAddSession) onTherapistAddSession(patientGroup);
                  }}
                  title="Tambah Sesi Lanjutan untuk Pasien Ini"
                  className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 bg-[#701A24] hover:bg-[#581524] text-white rounded-xl text-sm sm:text-xs font-semibold transition flex items-center gap-1.5 shadow-xs active:scale-95 cursor-pointer"
                >
                  <PlusIcon className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                  <span>Sesi Lanjutan</span>
                </button>
              )
            )}

            <div className="w-11 h-11 sm:w-8 sm:h-8 rounded-xl bg-gray-100 flex items-center justify-center text-gray-600 transition shrink-0">
              {isOpen ? <ChevronUpIcon className="w-5 h-5 sm:w-4 sm:h-4" /> : <ChevronDownIcon className="w-5 h-5 sm:w-4 sm:h-4" />}
            </div>
          </div>
        </div>
      </div>

      {/* ISI ACCORDION: RINGKASAN BADGE & DETAIL RIWAYAT SESI PASIEN */}
      {isOpen && (
        <div className="border-t border-[#EADFD5] bg-[#FAF8F5]/60 p-4 sm:p-6 space-y-4 animate-fade-up">
          {/* Info Tambahan Pasien (Usia, Telepon, PJ, Jumlah Kunjungan, Progres Insentif) */}
          <div className="flex flex-wrap items-center gap-2 pb-3 border-b border-[#EADFD5]/80">
            <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-[#701A24] text-white shadow-xs">
              {totalSessions} Sesi Kunjungan
            </span>
            <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-white text-slate-700 border border-slate-200">
              {age ? `${age} Tahun` : 'Usia -'}
            </span>
            {phone && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-1 rounded-full bg-white text-slate-600 border border-slate-200">
                <PhoneIcon className="w-3 h-3 text-gray-400" />
                {phone}
              </span>
            )}
            {latestSession?.doctor_name && (
              <span className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-white text-gray-600 border border-slate-200">
                PJ: <strong className="text-gray-800">{latestSession.doctor_name.split(',')[0]}</strong>
              </span>
            )}
            {(hasTherapistAccess || hasMasterAccess) && isIncentiveService && (
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                  incentiveReady
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-orange-50 text-orange-700 border-orange-200'
                }`}
              >
                {incentiveReady
                  ? `Syarat Insentif (Tgl 5)`
                  : `Progres: ${incentiveCount}/${activeBlockTargetSessions} Sesi`}
              </span>
            )}
          </div>

          {/* RIWAYAT BLOK LAYANAN DIRECT TERAPIS & TOMBOL MULAI BLOK BARU */}
          {blockSummary.isDirectPatient && (
            <div className="bg-white rounded-2xl border border-[#EADFD5] p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div>
                  <h6 className="font-bold text-xs text-[#701A24] uppercase tracking-wider">
                    Riwayat Blok Layanan Terapi
                  </h6>
                  <p className="text-[11px] text-gray-500 mt-0.5">
                    Pasien tetap sama — blok baru melanjutkan riwayat tanpa membuat ulang data pasien.
                  </p>
                </div>

                {canClickStartNextBlock && (
                  <button
                    type="button"
                    onClick={() => onStartNewBlock(patientGroup, blockSummary.currentBlock, blockSummary.nextBlockNumber)}
                    className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] px-4 py-2 bg-[#701A24] hover:bg-[#581524] text-white text-sm sm:text-xs font-bold rounded-xl shadow-xs transition flex items-center justify-center gap-1.5 active:scale-95 cursor-pointer"
                  >
                    <PlusIcon className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                    <span>Mulai Blok {blockSummary.nextBlockNumber}</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {blockSummary.blocks.map((blk) => {
                  const isDone = blk.status === 'completed';
                  return (
                    <span
                      key={blk.blockNumber}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border ${
                        isDone
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-orange-50 text-orange-700 border-orange-200'
                      }`}
                    >
                      <span>
                        Blok {blk.blockNumber}: {isDone ? 'Selesai' : 'Berjalan'}
                      </span>
                      <span className="font-semibold opacity-80">
                        ({blk.completedSessions}/{blk.targetSessions} sesi)
                      </span>
                    </span>
                  );
                })}
              </div>

              {!blockSummary.canStartNextBlock && blockSummary.currentBlock && (
                <p className="text-[11px] text-gray-500">
                  Tombol <strong>Mulai Blok {blockSummary.nextBlockNumber}</strong> akan muncul otomatis setelah Blok {blockSummary.currentBlock.blockNumber} mencapai {blockSummary.currentBlock.targetSessions}/{blockSummary.currentBlock.targetSessions} sesi.
                </p>
              )}
            </div>
          )}

          {/* Info Tambahan Pasien (Opsi B: Sumber info & pasien lama) — KHUSUS Admin, Master, Psikolog */}
          {(hasMasterAccess || hasAdminAccess || hasPsychologistAccess) && (
            <>
              <PatientIntakeSection
                patientKey={patientGroup.patientKey}
                patientName={patientName}
                intakeData={intakeData}
                canView={Boolean(hasMasterAccess || hasAdminAccess || hasPsychologistAccess)}
                canInsert={Boolean(hasMasterAccess || hasAdminAccess || hasPsychologistAccess)}
                canEdit={Boolean(hasMasterAccess || hasAdminAccess)}
                currentUserId={currentUserId}
                onSaved={onIntakeSaved}
              />

              {/* Folder HPP (Hasil Pemeriksaan Psikologi) — KHUSUS Admin, Master, Psikolog */}
              <PatientHppFolder
                patientKey={patientGroup.patientKey}
                patientName={patientName}
                canView={Boolean(hasMasterAccess || hasAdminAccess || hasPsychologistAccess)}
                canUpload={Boolean(hasMasterAccess || hasAdminAccess || hasPsychologistAccess)}
                canManage={Boolean(hasMasterAccess || hasAdminAccess)}
                currentUserId={currentUserId}
                currentUserName={userName}
              />
            </>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <h5 className="font-serif font-bold text-xs uppercase tracking-wider text-[#701A24]">
              Riwayat Kunjungan & Detail Sesi ({sessions.length} Sesi Terjadwal)
            </h5>
            <span className="text-[11px] text-gray-500">
              Klik aksi di setiap sesi untuk kelola data & rekam medis
            </span>
          </div>

          <div className="space-y-3">
            {sessions.map((item, idx) => {
              const meta = parseAppointmentNotes(item.notes, item.booking_date);
              const isDirectTherapy = item.doctor_name === 'Layanan Langsung Terapis';
              const docLower = (item.doctor_name || '').toLowerCase();
              const currentNameLower = (userName || '').toLowerCase();

              const isMyPsychologistPatient = item.doctor_name && (
                LIST_PSIKOLOG.some((p) => {
                  const matchesUser = p.keywords.some((k) => currentNameLower.includes(k));
                  const matchesDoc = p.keywords.some((k) => docLower.includes(k));
                  return matchesUser && matchesDoc;
                }) || docLower.includes(currentNameLower)
              );

              const isMyTherapistPatient = matchesTherapistAssignment(item.assigned_terapis, userName);

              let canReadNotes = false;
              if (hasMasterAccess) {
                // Role Master IT memiliki transparansi penuh monitoring
                canReadNotes = true;
              } else if (hasPsychologistAccess && !isDirectTherapy && isMyPsychologistPatient) {
                canReadNotes = true;
              } else if (hasTherapistAccess && isMyTherapistPatient) {
                canReadNotes = true;
              }
              // Catatan: Admin (Suparnoto) strictly canReadNotes = false (Privasi Medis)

              const itemAdminFee = Number(item.admin_fee ?? 0);
              const itemTotalPrice = Number(item.price ?? 0);

              // Deteksi layanan paket per blok & skema penagihan (prioritaskan metadata blok resmi jika ada)
              const sessionBlockInfo = item.id ? blockSummary.sessionBlockMetaById[item.id] : null;
              const matchedBlockObj = sessionBlockInfo
                ? blockSummary.blocks.find((b) => b.blockNumber === sessionBlockInfo.blockNumber)
                : null;
              const targetPerBlock = sessionBlockInfo?.targetSessions || THERAPIST_INCENTIVE_SESSION_THRESHOLD;

              const isBlockService = THERAPIST_INCENTIVE_SERVICES.some((svc) =>
                (item.service_type || item.category || '').toLowerCase().includes(svc.toLowerCase())
              ) || Boolean(item.block_id);
              const sessionInBlock = sessionBlockInfo?.sessionInBlock || (((Number(item.visit_number || 1) - 1) % targetPerBlock) + 1);
              const blockScheme = matchedBlockObj?.paymentScheme || meta.blockPaymentScheme || 'start';

              // Sesi nol-biaya: Bayar di Akhir sesi 1..(target-1), atau Bayar di Awal sesi 2..target
              const isZeroCostBlock = isBlockService && (
                (blockScheme === 'end' && sessionInBlock < targetPerBlock) ||
                (blockScheme === 'start' && sessionInBlock > 1) ||
                (isBlockService && itemTotalPrice === 0 && itemAdminFee === 0)
              );
              const isSubsequentBlockSession = isZeroCostBlock;
              const effectiveItemAdminFee = isZeroCostBlock ? 0 : itemAdminFee;
              const baseServicePrice = isZeroCostBlock
                ? 0
                : Math.max(0, itemTotalPrice - effectiveItemAdminFee);
              const isPaid = item.status === 'lunas';

              return (
                <div
                  key={item.id || idx}
                  className="bg-white rounded-2xl border border-[#EADFD5] p-4 sm:p-5 shadow-xs hover:border-[#701A24]/30 hover:shadow-sm transition-all duration-300"
                >
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                    
                    {/* Kolom 1: Nomor Kunjungan, Tanggal, Jam */}
                    <div className="lg:col-span-3 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="px-2.5 py-0.5 rounded-lg font-bold text-xs bg-[#701A24] text-white">
                          Kunjungan Ke-{item.visit_number || (idx + 1)}
                        </span>
                        {sessionBlockInfo && (
                          <span className="px-2 py-0.5 rounded-md font-bold text-[10px] bg-[#F5EBE6] text-[#701A24] border border-[#E8D5CE]">
                            Blok {sessionBlockInfo.blockNumber} · {sessionBlockInfo.sessionInBlock}/{sessionBlockInfo.targetSessions}
                          </span>
                        )}
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md uppercase tracking-wider border ${
                          (isPaid || (isSubsequentBlockSession && itemTotalPrice === 0))
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-orange-50 text-orange-700 border-orange-200'
                        }`}>
                          {isPaid ? 'Lunas' : (isSubsequentBlockSession && itemTotalPrice === 0 ? 'Lunas (Paket Blok)' : 'Belum Lunas')}
                        </span>
                      </div>

                      <p className="text-xs font-bold text-gray-900 flex items-center gap-1.5 pt-1">
                        <CalendarIcon className="w-3.5 h-3.5 text-[#701A24]" />
                        {formatDate(item.booking_date)}
                      </p>
                      <p className="text-xs text-gray-600 flex items-center gap-1.5 font-medium">
                        <ClockIcon className="w-3.5 h-3.5 text-gray-400" />
                        {item.booking_time || 'Sesuai Janji'}
                      </p>

                      <p className="text-[11px] text-[#701A24] font-semibold mt-1">
                        Layanan: {item.service_type || item.category || 'Konseling'}
                      </p>
                    </div>

                    {/* Kolom 2: Handle By Admin & Metode Pembayaran */}
                    <div className="lg:col-span-3 space-y-1.5 text-xs">
                      <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                        <p className="text-[11px] text-slate-500 font-medium">Petugas Handle By:</p>
                        <p className="font-bold text-slate-800 text-xs mt-0.5 flex items-center gap-1">
                          <UserIcon className="w-3.5 h-3.5 text-slate-600" />
                          {meta.handleBy || getAdminByPeriod(item.booking_date)}
                        </p>
                      </div>

                      <div className="p-2.5 bg-amber-50/50 rounded-lg border border-amber-200/80">
                        <p className="text-[11px] text-amber-800 font-medium">Metode Pembayaran:</p>
                        <p className="font-bold text-amber-950 text-xs mt-0.5 flex items-center gap-1">
                          <CreditCardIcon className="w-3.5 h-3.5 text-amber-700" />
                          {meta.paymentMethod || 'QRIS'}
                        </p>
                      </div>
                    </div>

                    {/* Kolom 3: Rincian Keuangan (Biaya Admin & Layanan) */}
                    <div className="lg:col-span-3 space-y-1 text-xs">
                      <div className="bg-[#FAF8F5] p-3 rounded-xl border border-[#EADFD5] space-y-1 font-mono">
                        <div className="flex justify-between text-gray-600 text-[11px]">
                          <span>Biaya Layanan:</span>
                          <span>
                            {isSubsequentBlockSession && baseServicePrice === 0
                              ? `Rp 0 (Paket 1 Blok #${sessionInBlock}/8)`
                              : formatRupiah(baseServicePrice)}
                          </span>
                        </div>
                        
                        <div className="flex justify-between text-gray-600 text-[11px]">
                          <span>Biaya Admin:</span>
                          <span>{isZeroCostBlock ? 'Rp 0 (Paket Blok)' : formatRupiah(effectiveItemAdminFee)}</span>
                        </div>
                        {meta.overtimeFee > 0 && (
                          <div className="flex justify-between text-amber-800 text-[11px] font-semibold">
                            <span>Overtime ({meta.overtimeMinutes || 0}m):</span>
                            <span>+{formatRupiah(meta.overtimeFee)}</span>
                          </div>
                        )}
                        <div className="flex justify-between font-bold text-xs text-[#701A24] pt-1 border-t border-dashed border-[#EADFD5]">
                          <span>Total Tagihan:</span>
                          <span>
                            {itemTotalPrice === 0 && isSubsequentBlockSession
                              ? 'Rp 0 (Termasuk Paket Blok)'
                              : formatRupiah(itemTotalPrice)}
                          </span>
                        </div>
                      </div>

                      {item.assigned_terapis && (
                        <p className="text-[11px] text-blue-700 font-medium pt-0.5">
                          Terapis: <strong>{item.assigned_terapis}</strong>
                        </p>
                      )}
                    </div>

                    {/* Kolom 4: Tombol Aksi Sesi Ini */}
                    <div className="lg:col-span-3 space-y-1.5 pt-1">
                      
                      {!canViewPatientIdentity ? (
                        <div className="p-3 bg-slate-100 rounded-xl border border-slate-200 text-center space-y-1">
                          <div className="flex items-center justify-center gap-1.5 text-slate-600 font-bold text-xs">
                            <LockIcon className="w-3.5 h-3.5 text-slate-500" />
                            <span>Akses Terproteksi</span>
                          </div>
                          <p className="text-[10px] text-slate-500 leading-tight">
                            Aksi & rincian biaya dikhususkan bagi Penanggung Jawab Pasien atau Admin.
                          </p>
                        </div>
                      ) : (
                        <>
                          {/* Tombol Rekam Medis (Khusus Psikolog) */}
                          {/* isSimulatingRole: dikunci saat Master simulasi POV — mode View-Only */}
                          {hasPsychologistAccess && !isDirectTherapy && isMyPsychologistPatient && (
                            isSimulatingRole ? (
                              <span
                                className="w-full px-3 py-1.5 bg-slate-100 text-slate-500 rounded-lg text-xs font-semibold border border-slate-200 flex items-center justify-center gap-1.5 cursor-not-allowed select-none"
                                title="Mode Simulasi: Aksi Rekam Medis tidak tersedia saat Switch View aktif"
                              >
                                👁 Mode Simulasi (View Only)
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onOpenMedicalModal(item)}
                                className="w-full px-3 py-1.5 bg-[#701A24] text-white rounded-lg text-xs font-semibold hover:bg-[#54121B] flex items-center justify-center gap-1.5 transition shadow-xs"
                              >
                                <StethoscopeIcon className="w-3.5 h-3.5" />
                                Rekam Medis & Selesai
                              </button>
                            )
                          )}


                          {/* Tombol Progress Terapi & Edit Jadwal (Khusus Terapis) */}
                          {/* isSimulatingRole: dikunci saat Master simulasi POV — mode View-Only */}
                          {hasTherapistAccess && isMyTherapistPatient && (
                            isSimulatingRole ? (
                              <span
                                className="w-full px-3 py-1.5 bg-slate-100 text-slate-500 rounded-lg text-xs font-semibold border border-slate-200 flex items-center justify-center gap-1.5 cursor-not-allowed select-none"
                                title="Mode Simulasi: Aksi Terapis tidak tersedia saat Switch View aktif"
                              >
                                👁 Mode Simulasi (View Only)
                              </span>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onOpenTherapyModal(item)}
                                  className="w-full px-3 py-1.5 bg-blue-700 text-white rounded-lg text-xs font-semibold hover:bg-blue-800 flex items-center justify-center gap-1.5 transition shadow-xs"
                                >
                                  <EditIcon className="w-3.5 h-3.5" />
                                  Progress Terapi
                                </button>

                                <button
                                  type="button"
                                  onClick={() => onTherapistEditSchedule && onTherapistEditSchedule(item)}
                                  className="w-full px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition active:scale-95 shadow-2xs"
                                >
                                  <CalendarIcon className="w-3.5 h-3.5 text-blue-700" />
                                  Edit Jadwal Sesi
                                </button>
                              </>
                            )
                          )}


                          {/* Tombol Cetak / Lihat Nota Invoice (Admin) */}
                          {hasAdminAccess && (
                            <>
                              <button
                                type="button"
                                onClick={() => onOpenReceiptModal(item)}
                                className={`w-full px-3 py-1.5 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition shadow-xs ${
                                  isPaid ? 'bg-emerald-700 hover:bg-emerald-800' : 'bg-[#701A24] hover:bg-[#54121B]'
                                }`}
                              >
                                <ReceiptIcon className="w-3.5 h-3.5" />
                                {isPaid ? 'Lihat Nota Lunas' : 'Invoice & Cetak'}
                              </button>

                              <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                                <button
                                  type="button"
                                  onClick={() => onOpenEditModal(item)}
                                  className="px-2 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 transition"
                                >
                                  <EditIcon className="w-3 h-3" />
                                  Edit
                                </button>

                                <button
                                  type="button"
                                  onClick={() => onDeleteSession(item.id)}
                                  className="px-2 py-1 bg-red-50 hover:bg-red-100 text-red-700 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 transition"
                                >
                                  <TrashIcon className="w-3 h-3" />
                                  Hapus
                                </button>
                              </div>
                            </>
                          )}

                          {/* Terapis/Psikolog yang ingin cetak nota jika diperbolehkan */}
                          {!hasAdminAccess && (
                            <button
                              type="button"
                              onClick={() => onOpenReceiptModal(item)}
                              className="w-full px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition"
                            >
                              <ReceiptIcon className="w-3.5 h-3.5" />
                              Lihat Rincian Biaya
                            </button>
                          )}
                        </>
                      )}

                    </div>

                  </div>

                  {/* PREVIEW CATATAN REKAM MEDIS JIKA BERHAK AKSES */}
                  <div className="mt-3 pt-2.5 border-t border-gray-100 text-xs">
                    <div className="flex items-center justify-between mb-1.5">
                      <p className="text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                        Catatan Rekam Medis & Diagnosa:
                      </p>

                      {/* DOWNLOAD WORD (.DOCX) LANGSUNG DARI BARIS SESI (PSIKOLOG / TERAPIS / MASTER) */}
                      {canReadNotes && (
                        <div className="flex items-center gap-1.5">
                          {hasPsychologistAccess && !isDirectTherapy && (
                            <button
                              type="button"
                              onClick={() => exportPsychologistReportDocx(item, sessions)}
                              className="text-[10px] px-2.5 py-1 rounded-lg bg-blue-50 text-blue-800 hover:bg-blue-100 font-bold border border-blue-200 transition flex items-center gap-1 active:scale-95 shadow-2xs"
                              title="Download Lembar Rekam Medis format .docx"
                            >
                              <DownloadIcon className="w-3 h-3 text-blue-700" />
                              <span>Word (.docx)</span>
                            </button>
                          )}
                          {hasTherapistAccess && (
                            <button
                              type="button"
                              onClick={() => exportTherapistProgressDocx(item, sessions, userName)}
                              className="text-[10px] px-2.5 py-1 rounded-lg bg-blue-50 text-blue-800 hover:bg-blue-100 font-bold border border-blue-200 transition flex items-center gap-1 active:scale-95 shadow-2xs"
                              title="Download Progress Terapi format .docx"
                            >
                              <DownloadIcon className="w-3 h-3 text-blue-700" />
                              <span>Word (.docx)</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {canReadNotes ? (
                      <div className="bg-[#FAF8F5] p-3 rounded-xl text-gray-700 font-sans whitespace-pre-line text-[11px] leading-relaxed border border-[#EADFD5]">
                        {meta.anamnesa || meta.diagnosis || meta.therapyProgress ? (
                          <div className="space-y-1.5">
                            {meta.anamnesa && (
                              <p><strong>Anamnesa:</strong> {meta.anamnesa}</p>
                            )}
                            {meta.diagnosis && (
                              <p><strong>Diagnosa:</strong> {meta.diagnosis}</p>
                            )}
                            {meta.followUpPlan && (
                              <p><strong>Rencana Tindak Lanjut:</strong> {meta.followUpPlan}</p>
                            )}
                            {meta.therapyProgress && (
                              <p className="text-blue-800"><strong>Progress Terapis:</strong> {meta.therapyProgress}</p>
                            )}
                          </div>
                        ) : (
                          <p className="text-gray-400 italic">
                            Belum ada formulir rekam medis yang diisi untuk sesi ini.
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="bg-amber-50/80 border border-amber-200/80 rounded-xl p-3 text-amber-900 flex items-start gap-2.5">
                        <div className="w-6 h-6 rounded-lg bg-amber-100 border border-amber-200 flex items-center justify-center shrink-0 mt-0.5">
                          <LockIcon className="w-3.5 h-3.5 text-amber-800" />
                        </div>
                        <div>
                          <p className="font-bold text-xs text-amber-950 flex items-center gap-1.5">
                            <span>Terkunci (Privasi Medis)</span>
                          </p>
                          <p className="text-[11px] text-amber-800 mt-0.5 leading-relaxed">
                            {hasAdminAccess
                              ? 'Catatan Anamnesa, Diagnosa Klinis, dan Progress Terapi bersifat konfidensial dan disamarkan dari Admin. Akses penuh hanya terbuka bagi Tenaga Medis (Psikolog/Terapis) atau Master IT.'
                              : 'Catatan Anamnesa, Diagnosa Klinis, dan Progress Terapi bersifat konfidensial dan hanya dapat diakses oleh Tenaga Medis Penanggung Jawab Pasien atau Master IT.'}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>

                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
