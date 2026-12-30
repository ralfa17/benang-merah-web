import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { supabase } from './lib/supabase';
import { saveAs } from 'file-saver';
import Auth from './components/Auth';
import PublicLanding from './components/PublicLanding';
import PatientForm from './components/PatientForm';
import PatientAccordionRow from './components/PatientAccordionRow';
import DateFilterPills from './components/DateFilterPills';
import MedicalRecordModal from './components/MedicalRecordModal';
import TherapyProgressModal from './components/TherapyProgressModal';
import ReceiptModal from './components/ReceiptModal';
import EditAppointmentModal from './components/EditAppointmentModal';
import AdminShiftReport from './components/AdminShiftReport';
import MonthlyRekapModal from './components/MonthlyRekapModal';
import PsychologistMonthlySummaryCard from './components/PsychologistMonthlySummaryCard';
import InstallPrompt from './components/InstallPrompt';
import StartNewBlockModal from './components/StartNewBlockModal';
import { computePatientBlockSummary } from './lib/blocks';
import {
  DownloadIcon,
  StethoscopeIcon,
  SearchIcon,
  SparklesIcon,
  UserIcon,
  TagIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
  MenuIcon,
  CloseIcon,
  ClipboardListIcon,
  BarChartIcon,
  ChevronDownIcon,
  FilterIcon,
  PlusIcon
} from './components/icons';
import {
  ROLE_LABELS,
  normalizeRole,
  accessFromRole,
  matchesTherapistAssignment
} from './lib/roles';
import {
  LIST_PSIKOLOG,
  ADMIN_HANDLERS,
  PAYMENT_METHODS,
  MASTER_VOUCHERS,
  MAX_OPENING_VOUCHER_QUOTA,
  SERVICE_PRICES,
  THERAPIST_INCENTIVE_SERVICES,
  THERAPIST_INCENTIVE_SESSION_THRESHOLD,
  PSYCHOLOGICAL_REPORT_FEE
} from './lib/constants';
import {
  buildAppointmentNotes,
  groupAppointmentsByPatient,
  normalizePatientName,
  exportFinancialExcel,
  exportTherapistExcel,
  exportPsychologistExcel,
  getAvailableYears,
  getAdminByPeriod,
  parseAppointmentNotes
} from './lib/helpers';

export default function App() {
  // ============================================================
  // 1. STATE ROUTING (HALAMAN PUBLIK vs RUTE LOGIN TIM RAHASIA)
  // ============================================================
  const [currentPath, setCurrentPath] = useState(() => {
    return window.location.pathname + window.location.hash;
  });

  useEffect(() => {
    const handleLocationChange = () => {
      setCurrentPath(window.location.pathname + window.location.hash);
    };

    window.addEventListener('popstate', handleLocationChange);
    window.addEventListener('hashchange', handleLocationChange);

    return () => {
      window.removeEventListener('popstate', handleLocationChange);
      window.removeEventListener('hashchange', handleLocationChange);
    };
  }, []);

  const isSecretLoginRoute = useMemo(() => {
    const path = window.location.pathname.toLowerCase();
    const hash = window.location.hash.toLowerCase();
    return (
      path === '/login' ||
      path === '/admin' ||
      path.startsWith('/login') ||
      path.startsWith('/admin') ||
      hash === '#/login' ||
      hash === '#/admin' ||
      hash.startsWith('#/login') ||
      hash.startsWith('#/admin')
    );
  }, [currentPath]);

  const navigateTo = (to) => {
    if (to.startsWith('#')) {
      window.location.hash = to;
    } else {
      window.history.pushState({}, '', to);
    }
    setCurrentPath(window.location.pathname + window.location.hash);
  };

  // ============================================================
  // 2. STATE AUTENTIKASI & PROFIL PENGGUNA
  // ============================================================
  const [session, setSession] = useState(null);
  const [userRole, setUserRole] = useState('guest');
  const [userName, setUserName] = useState('Tim Benang Merah');
  const [profileReady, setProfileReady] = useState(false);
  const [teamAccessDenied, setTeamAccessDenied] = useState(false);

  // Switch View Simulator (Khusus Master IT)
  const [simulationPersona, setSimulationPersona] = useState(null);

  // ============================================================
  // 3. STATE DATA APPOINTMENTS & TERAPIS DARI SUPABASE
  // ============================================================
  const [appointmentsList, setAppointmentsList] = useState([]);
  const [patientIntakesMap, setPatientIntakesMap] = useState({});
  const [therapyBlocksMap, setTherapyBlocksMap] = useState({});
  const [startBlockModal, setStartBlockModal] = useState({
    open: false,
    patientGroup: null,
    previousBlock: null,
    nextBlockNumber: 2
  });
  const [savingNewBlock, setSavingNewBlock] = useState(false);
  const [startBlockError, setStartBlockError] = useState('');
  const [activeTherapistList, setActiveTherapistList] = useState([]);
  const [loadingAppts, setLoadingAppts] = useState(false);
  const [voucherUsedCount, setVoucherUsedCount] = useState(0);

  // ============================================================
  // 4. STATE TAB & FILTER VIEW
  // ============================================================
  // Tab pilihan: 'azka' | 'sofia' | 'direct'
  const [activeTab, setActiveTab] = useState('azka');
  const [selectedDateFilter, setSelectedDateFilter] = useState('');
  const [dateRangeFilter, setDateRangeFilter] = useState({ start: '', end: '' });
  const [selectedMonthFilter, setSelectedMonthFilter] = useState(() => new Date().getMonth() + 1);
  const [selectedYearFilter, setSelectedYearFilter] = useState(() => new Date().getFullYear());
  const [adminHandlerFilter, setAdminHandlerFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // ============================================================
  // 5. STATE FORM PENDAFTARAN PASIEN BARU (STICKY RIGHT PANEL)
  // ============================================================
  const [formData, setFormData] = useState({
    registrationType: 'psikolog', // 'psikolog' | 'terapis_direct'
    patientName: '',
    patientPhone: '',
    patientAge: '',
    visitNumber: 1,
    assignedPsychologist: LIST_PSIKOLOG[0].label,
    directTherapist: '',
    directTherapyMethod: 'Terapi Anak Spesial',
    handleBy: getAdminByPeriod(new Date().toISOString().slice(0, 10)),
    paymentMethod: PAYMENT_METHODS[0],
    bookingDate: new Date().toISOString().slice(0, 10),
    bookingTime: '09:00 WIB',
    serviceTypeInput: '',
    customServicePrice: 0,
    adminFeeInput: 30000,
    overtimeMinutes: 0,
    overtimeFee: 0,
    includePsychologicalReport: false,
    blockPaymentScheme: 'start', // 'start' (Bayar di Awal) | 'end' (Bayar di Akhir)
    voucherInput: '',
    discountApplied: 0,
    sourceChannel: '',
    sourceOther: '',
    isReturningPatient: '',
    previousPsychologist: LIST_PSIKOLOG[0]?.label || ''
  });

  const [submitting, setSubmitting] = useState(false);
  const [bookingMsg, setBookingMsg] = useState('');
  const [checkingVoucher, setCheckingVoucher] = useState(false);
  const [voucherMsg, setVoucherMsg] = useState('');

  // ============================================================
  // 6. STATE MODALS (REKAM MEDIS, PROGRESS, RECEIPT, EDIT)
  // ============================================================
  const [selectedAppt, setSelectedAppt] = useState(null);
  const [showMedicalModal, setShowMedicalModal] = useState(false);
  const [showTherapyModal, setShowTherapyModal] = useState(false);
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [receiptType, setReceiptType] = useState('invoice');
  const [showEditModal, setShowEditModal] = useState(false);
  const [showShiftReport, setShowShiftReport] = useState(false);
  const [showMonthlyRekap, setShowMonthlyRekap] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [mobileFormOpen, setMobileFormOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState('');

  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => setToastMessage(''), 4000);
    return () => clearTimeout(timer);
  }, [toastMessage]);
  const moreMenuRef = useRef(null);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const handleClickOutside = (e) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target)) {
        setMoreMenuOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setMoreMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [moreMenuOpen]);

  // State untuk Fitur Kemandirian Terapis (Input Sesi & Edit Jadwal Mandiri)
  const [showTherapistSessionForm, setShowTherapistSessionForm] = useState(false);
  const [therapistSessionData, setTherapistSessionData] = useState({
    patientGroup: null,
    bookingDate: new Date().toISOString().slice(0, 10),
    bookingTime: '09:00 WIB',
    serviceType: 'Terapi Anak Spesial',
    notes: ''
  });
  const [therapistEditTarget, setTherapistEditTarget] = useState(null);
  const [showTherapistEditModal, setShowTherapistEditModal] = useState(false);
  const [therapistScheduleDate, setTherapistScheduleDate] = useState('');
  const [therapistScheduleTime, setTherapistScheduleTime] = useState('');
  const [therapistScheduleService, setTherapistScheduleService] = useState('Terapi Anak Spesial');
  const [savingTherapistSession, setSavingTherapistSession] = useState(false);

  // Persistence State: Menyimpan patientKey accordion yang sedang terbuka agar tidak reset saat background refresh
  const [expandedPatientKeys, setExpandedPatientKeys] = useState(() => new Set());

  const handleTogglePatientAccordion = useCallback((patientKey) => {
    setExpandedPatientKeys((prev) => {
      const next = new Set(prev);
      if (next.has(patientKey)) {
        next.delete(patientKey);
      } else {
        next.add(patientKey);
      }
      return next;
    });
  }, []);

  // ============================================================
  // 7. ROLE & PRIVILEGE CHECKS (MENDUKUNG SIMULATOR MASTER)
  // ============================================================
  const activeRole = simulationPersona?.role || userRole;
  const activeName = simulationPersona?.name || userName;

  // isRealMaster: akses UI eksklusif master (Switch View, Backup) — SELALU dari userRole asli
  // hasMasterAccess: penentu sensor data pasien — FALSE saat simulationPersona aktif
  //   agar sensor Frosted Glass bekerja 100% mengikuti POV yang dipilih.
  const { hasMasterAccess: isRealMaster } = accessFromRole(userRole);
  const hasMasterAccess = isRealMaster && !simulationPersona;
  const { hasAdminAccess, hasTherapistAccess, hasPsychologistAccess } =
    accessFromRole(activeRole);
  const canViewIntakeAndHpp = Boolean(hasMasterAccess || hasAdminAccess || hasPsychologistAccess);

  // ============================================================
  // 8. SUPABASE DATA FETCHING
  // ============================================================
  const fetchPatientIntakes = useCallback(async () => {
    if (!canViewIntakeAndHpp) {
      setPatientIntakesMap({});
      return;
    }
    try {
      const { data, error } = await supabase
        .from('patient_intake')
        .select('*');
      if (error) {
        // Jika tabel belum dimigrasi atau akses ditolak, gagal secara senyap tanpa merusak dashboard
        setPatientIntakesMap({});
        return;
      }
      const nextMap = {};
      (data || []).forEach((row) => {
        if (row.patient_key) nextMap[row.patient_key] = row;
      });
      setPatientIntakesMap(nextMap);
    } catch {
      setPatientIntakesMap({});
    }
  }, [canViewIntakeAndHpp]);

  const handleIntakeSaved = useCallback((patientKey, savedRow) => {
    setPatientIntakesMap((prev) => ({
      ...prev,
      [patientKey]: savedRow
    }));
    setToastMessage('Informasi tambahan pasien berhasil disimpan!');
  }, []);

  const fetchTherapyBlocks = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('therapy_blocks')
        .select('*')
        .order('block_number', { ascending: true });
      if (error) {
        // Jika tabel belum dimigrasi, biarkan kosong agar fallback Blok 1 implisit bekerja
        setTherapyBlocksMap({});
        return;
      }
      const nextMap = {};
      (data || []).forEach((row) => {
        if (!row.patient_key) return;
        if (!nextMap[row.patient_key]) nextMap[row.patient_key] = [];
        nextMap[row.patient_key].push(row);
      });
      setTherapyBlocksMap(nextMap);
    } catch {
      setTherapyBlocksMap({});
    }
  }, []);
  const fetchVoucherUsage = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('appointments')
        .select('id')
        .ilike('notes', '%OPENING100K%');

      if (!error && data) {
        setVoucherUsedCount(data.length);
      }
    } catch (err) {
      console.error('Gagal memuat kuota voucher:', err.message);
    }
  }, []);

  const fetchActiveTherapists = useCallback(async () => {
    const defaultTherapists = [
      'Shima Adinda Salsabil',
      'Silviyah Wulandari',
      'Nadifah AM',
      'Eka Zahra Nabila Nakhwa',
      'Casmi Gustari',
      'Fatimah Zahra Aulia'
    ];

    try {
      const { data: profiles, error } = await supabase
        .from('profiles')
        .select('full_name, role');

      if (error) {
        console.warn('Gagal mengambil profil terapis dari DB, gunakan default:', error.message);
        setActiveTherapistList(defaultTherapists);
        setFormData((prev) => ({
          ...prev,
          directTherapist: prev.directTherapist || defaultTherapists[0]
        }));
        return;
      }

      const dbTherapists = (profiles || [])
        .filter((p) => {
          const role = normalizeRole(p.role, { fullName: p.full_name || '' });
          return role === 'terapis' || role === 'admin_terapis';
        })
        .map((p) => p.full_name)
        .filter(Boolean);

      // Gabungkan daftar default master data dengan profil yang sudah register di Supabase
      const combined = Array.from(new Set([...defaultTherapists, ...dbTherapists]));

      setActiveTherapistList(combined);
      if (combined.length > 0) {
        setFormData((prev) => ({
          ...prev,
          directTherapist: prev.directTherapist || combined[0]
        }));
      }
    } catch (err) {
      console.error('Gagal mengambil terapis terdaftar:', err.message);
      setActiveTherapistList(defaultTherapists);
    }
  }, []);

  const fetchAppointments = useCallback(async () => {
    setLoadingAppts(true);
    try {
      // Mengambil seluruh data pendaftaran klinik agar statistik & list lengkap dapat diakses seluruh tim,
      // sedangkan batasan privasi data rekam medis & identitas diatur oleh sensor komponen PatientAccordionRow
      const { data, error } = await supabase
        .from('appointments')
        .select('*')
        .order('booking_date', { ascending: true });

      if (error) throw error;
      setAppointmentsList(data || []);
    } catch (err) {
      console.error('Gagal mengambil data pendaftaran:', err.message);
    } finally {
      setLoadingAppts(false);
    }
  }, []);

  const loadUserProfile = useCallback(async (currentSession) => {
    if (!currentSession) {
      setUserRole('guest');
      setUserName('Tim Benang Merah');
      setTeamAccessDenied(false);
      setProfileReady(true);
      return;
    }

    setProfileReady(false);
    try {
      const { data: profile } = await supabase
        .from('profiles')
        .select('role, full_name')
        .eq('id', currentSession.user.id)
        .maybeSingle();

      const email = currentSession.user.email || '';
      const metaName = currentSession.user.user_metadata?.full_name || '';
      const metaRole = currentSession.user.user_metadata?.role || '';
      const fullName = profile?.full_name || metaName || email || 'Tim Benang Merah';
      const role = normalizeRole(profile?.role || metaRole, { email, fullName });

      setUserName(fullName);
      setUserRole(role);

      // Pastikan profil tersimpan & tersinkron di DB
      if (role !== 'guest') {
        if (!profile) {
          try {
            await supabase.from('profiles').upsert([
              { id: currentSession.user.id, full_name: fullName, role: role }
            ]);
          } catch (dbErr) {
            console.warn('Upsert profil warning:', dbErr);
          }
        } else if (profile.role !== role) {
          try {
            await supabase.from('profiles').update({ role }).eq('id', currentSession.user.id);
          } catch (updateErr) {
            console.warn('Update profil role warning:', updateErr);
          }
        }
      }

      if (role === 'guest') {
        setTeamAccessDenied(true);
        await supabase.auth.signOut();
        alert('Akun Anda belum terdaftar di profil tim resmi. Hubungi admin IT.');
      } else {
        setTeamAccessDenied(false);
      }
    } catch (err) {
      console.error('Gagal verifikasi profil:', err.message);
      setUserRole('guest');
      setTeamAccessDenied(true);
    } finally {
      setProfileReady(true);
    }
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session: sess } }) => {
      setSession(sess);
      loadUserProfile(sess);
      fetchActiveTherapists();
    });

    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange((_event, sess) => {
      setSession(sess);
      loadUserProfile(sess);
      fetchActiveTherapists();
    });

    return () => subscription.unsubscribe();
  }, [loadUserProfile, fetchActiveTherapists]);

  useEffect(() => {
    if (session && !teamAccessDenied) {
      fetchAppointments();
      fetchVoucherUsage();
      fetchPatientIntakes();
      fetchTherapyBlocks();
    } else {
      setPatientIntakesMap({});
      setTherapyBlocksMap({});
    }
  }, [session, teamAccessDenied, fetchAppointments, fetchVoucherUsage, fetchPatientIntakes, fetchTherapyBlocks]);

  // ============================================================
  // 9. KONTROL MASTER BACKUP DATABASE (.JSON)
  // ============================================================
  const handleBackupDatabase = async () => {
    try {
      const [apptsRes, profRes] = await Promise.all([
        supabase.from('appointments').select('*').order('created_at', { ascending: false }),
        supabase.from('profiles').select('*')
      ]);

      const backupData = {
        title: 'Klinik Psikologi Benang Merah - Database Snapshot Backup',
        exportedAt: new Date().toISOString(),
        exportedBy: userName,
        totalAppointments: (apptsRes.data || []).length,
        totalProfiles: (profRes.data || []).length,
        appointments: apptsRes.data || [],
        profiles: profRes.data || []
      };

      const blob = new Blob([JSON.stringify(backupData, null, 2)], {
        type: 'application/json'
      });
      const timestamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      saveAs(blob, `Backup-BenangMerah-DB-${timestamp}.json`);
      alert(`Berhasil membuat file cadangan database (${backupData.totalAppointments} data janji/rekam medis & ${backupData.totalProfiles} profil)!`);
    } catch (err) {
      console.error('Gagal backup:', err);
      alert('Terjadi kesalahan saat mengekspor backup: ' + err.message);
    }
  };

  // ============================================================
  // 10. HANDLERS VOUCHER & PENDAFTARAN PASIEN
  // ============================================================
  const handleApplyVoucher = async () => {
    const code = formData.voucherInput.trim().toUpperCase();
    if (!code) return;

    if (code === 'OPENING100K') {
      setFormData((prev) => ({ ...prev, discountApplied: 0 }));
      setVoucherMsg('Promo OPENING100K telah berakhir karena telah berganti bulan.');
      return;
    }

    if (MASTER_VOUCHERS[code]) {
      const discountValue = MASTER_VOUCHERS[code];
      setFormData((prev) => ({ ...prev, discountApplied: discountValue }));
      setVoucherMsg(`Voucher ${code} (Diskon Rp ${discountValue.toLocaleString('id-ID')}) Diterapkan!`);
    } else {
      setFormData((prev) => ({ ...prev, discountApplied: 0 }));
      setVoucherMsg('Kode voucher tidak valid atau masa berlaku telah berakhir.');
    }
  };

  const handleRegisterPatient = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setBookingMsg('');

    try {
      const isDirect = formData.registrationType === 'terapis_direct';
      const selectedTherapist = isDirect
        ? (formData.directTherapist || activeTherapistList[0] || null)
        : null;

      const finalServiceType = isDirect
        ? formData.directTherapyMethod
        : (formData.serviceTypeInput || null);

      const parsedAdminFee = Number(formData.adminFeeInput) || 0;
      const baseServicePrice = Number(formData.customServicePrice) || 0;
      const overtimeFeeNum = Number(formData.overtimeFee) || 0;
      const psychologicalReportFeeNum = formData.includePsychologicalReport ? PSYCHOLOGICAL_REPORT_FEE : 0;

      // Hitung apakah sesi ini adalah sesi nol-biaya pada paket blok terapis
      const isDirectBlock = isDirect && THERAPIST_INCENTIVE_SERVICES.some((svc) =>
        (formData.directTherapyMethod || '').toLowerCase().includes(svc.toLowerCase())
      );
      const sessionInBlockReg = ((parseInt(formData.visitNumber, 10) || 1) - 1) % 8 + 1;
      const isZeroCostBlock = isDirectBlock && (
        (formData.blockPaymentScheme === 'end' && sessionInBlockReg < 8) ||
        (formData.blockPaymentScheme === 'start' && sessionInBlockReg > 1)
      );

      // Jika sesi nol-biaya: admin fee = 0, service price = 0, total = 0
      const effectiveAdminFee = isZeroCostBlock ? 0 : parsedAdminFee;
      const finalServicePriceAfterDiscount = isZeroCostBlock ? 0 : Math.max(0, baseServicePrice - formData.discountApplied);
      const totalCalculatedPrice = isZeroCostBlock
        ? 0
        : finalServicePriceAfterDiscount + effectiveAdminFee + overtimeFeeNum + psychologicalReportFeeNum;

      const initialNotes = buildAppointmentNotes({
        patientName: formData.patientName,
        patientPhone: formData.patientPhone,
        handleBy: formData.handleBy,
        paymentMethod: formData.paymentMethod,
        voucherCode: formData.discountApplied > 0 ? formData.voucherInput : '',
        discountAmount: formData.discountApplied,
        overtimeMinutes: Number(formData.overtimeMinutes) || 0,
        overtimeFee: overtimeFeeNum,
        includePsychologicalReport: formData.includePsychologicalReport,
        psychologicalReportFee: psychologicalReportFeeNum,
        blockPaymentScheme: formData.blockPaymentScheme,
        isDirect,
        directMethod: formData.directTherapyMethod
      });

      const { error } = await supabase.from('appointments').insert([
        {
          patient_name: formData.patientName,
          doctor_name: isDirect ? 'Layanan Langsung Terapis' : formData.assignedPsychologist,
          assigned_to: isDirect ? 'Layanan Langsung Terapis' : formData.assignedPsychologist,
          assigned_terapis: selectedTherapist,
          booking_date: formData.bookingDate,
          booking_time: formData.bookingTime || 'Sesuai Janji',
          status: isDirect ? 'dirujuk_terapis' : 'pending',
          service_type: finalServiceType,
          category: finalServiceType,
          notes: initialNotes,
          age: parseInt(formData.patientAge, 10) || 0,
          visit_number: parseInt(formData.visitNumber, 10) || 1,
          price: totalCalculatedPrice,
          admin_fee: effectiveAdminFee  // Rp 0 untuk sesi nol-biaya paket blok
        }
      ]);

      if (error) throw error;

      // Simpan Opsi B ke tabel terpisah public.patient_intake (bukan di appointments!)
      const hasIntakeInput = Boolean(
        formData.sourceChannel ||
        formData.isReturningPatient === 'yes' ||
        formData.isReturningPatient === 'no'
      );
      if (hasIntakeInput && canViewIntakeAndHpp) {
        const pKey = normalizePatientName(formData.patientName);
        if (pKey) {
          const intakePayload = {
            patient_key: pKey,
            patient_name: formData.patientName.trim(),
            source_channel: formData.sourceChannel || null,
            source_other: formData.sourceChannel === 'lainnya' ? (formData.sourceOther.trim() || null) : null,
            is_returning_patient:
              formData.isReturningPatient === 'yes'
                ? true
                : formData.isReturningPatient === 'no'
                ? false
                : null,
            previous_psychologist:
              formData.isReturningPatient === 'yes'
                ? (formData.previousPsychologist || null)
                : null,
            updated_by: session?.user?.id || null
          };
          const existingIntake = patientIntakesMap[pKey];
          const intakeQuery = existingIntake
            ? supabase
                .from('patient_intake')
                .update({
                  patient_name: intakePayload.patient_name,
                  source_channel: intakePayload.source_channel,
                  source_other: intakePayload.source_other,
                  is_returning_patient: intakePayload.is_returning_patient,
                  previous_psychologist: intakePayload.previous_psychologist,
                  updated_by: intakePayload.updated_by
                })
                .eq('patient_key', pKey)
                .select()
                .single()
            : supabase
                .from('patient_intake')
                .insert([intakePayload])
                .select()
                .single();
          const { data: savedIntake, error: intakeErr } = await intakeQuery;
          if (!intakeErr && savedIntake) {
            setPatientIntakesMap((prev) => ({ ...prev, [pKey]: savedIntake }));
            setBookingMsg('Pendaftaran pasien berhasil disimpan!');
            setToastMessage('Pendaftaran pasien berhasil disimpan!');
          } else {
            setBookingMsg('Pendaftaran tersimpan, namun Info Tambahan Pasien gagal disimpan (pastikan migrasi SQL Fase 1 sudah dijalankan).');
            setToastMessage('Pendaftaran tersimpan; Info Tambahan Pasien belum tersimpan.');
          }
        }
      } else {
        setBookingMsg('Pendaftaran pasien berhasil disimpan!');
        setToastMessage('Pendaftaran pasien berhasil disimpan!');
      }

      setMobileFormOpen(false);
      fetchAppointments();
      fetchVoucherUsage();

      const todayDateStr = new Date().toISOString().slice(0, 10);
      setFormData((prev) => ({
        ...prev,
        patientName: '',
        patientPhone: '',
        patientAge: '',
        visitNumber: 1,
        handleBy: getAdminByPeriod(todayDateStr),
        bookingDate: todayDateStr,
        bookingTime: '09:00 WIB',
        serviceTypeInput: '',
        customServicePrice: 0,
        overtimeMinutes: 0,
        overtimeFee: 0,
        includePsychologicalReport: false,
        blockPaymentScheme: 'start',
        voucherInput: '',
        discountApplied: 0,
        sourceChannel: '',
        sourceOther: '',
        isReturningPatient: '',
        previousPsychologist: LIST_PSIKOLOG[0]?.label || ''
      }));
      setVoucherMsg('');
    } catch (err) {
      setBookingMsg(`Gagal: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickAddSession = (patientGroup) => {
    const nextVisitNumber = patientGroup.totalSessions + 1;
    const isDirect = patientGroup.latestSession?.doctor_name === 'Layanan Langsung Terapis';
    const todayDateStr = new Date().toISOString().slice(0, 10);

    setFormData((prev) => ({
      ...prev,
      registrationType: isDirect ? 'terapis_direct' : 'psikolog',
      patientName: patientGroup.patientName,
      patientPhone: patientGroup.phone || prev.patientPhone,
      patientAge: patientGroup.age || prev.patientAge,
      visitNumber: nextVisitNumber,
      assignedPsychologist: patientGroup.latestSession?.doctor_name || LIST_PSIKOLOG[0].label,
      directTherapist: patientGroup.latestSession?.assigned_terapis || prev.directTherapist,
      handleBy: getAdminByPeriod(todayDateStr),
      bookingDate: todayDateStr,
      bookingTime: '09:00 WIB',
      serviceTypeInput: '',
      customServicePrice: 0,
      voucherInput: '',
      discountApplied: 0
    }));

    setBookingMsg(`Form disiapkan untuk Sesi #${nextVisitNumber} - Pasien: ${patientGroup.patientName}`);
    window.scrollTo({ top: 350, behavior: 'smooth' });
  };

  // ============================================================
  // HANDLERS KEMANDIRIAN TERAPIS (TAMBAH SESI MANDIRI & EDIT JADWAL)
  // ============================================================
  const handleTherapistAddSession = (patientGroup) => {
    const latest = patientGroup.latestSession;
    const defaultSvc = latest?.service_type || latest?.category || 'Terapi Anak Spesial';
    setTherapistSessionData({
      patientGroup,
      bookingDate: new Date().toISOString().slice(0, 10),
      bookingTime: '09:00 WIB',
      serviceType: defaultSvc,
      notes: ''
    });
    setShowTherapistSessionForm(true);
  };

  const handleSubmitTherapistSession = async () => {
    if (!therapistSessionData.patientGroup) return;
    setSavingTherapistSession(true);
    try {
      const pg = therapistSessionData.patientGroup;
      const nextVisit = pg.totalSessions + 1;
      const latest = pg.latestSession;
      const pKey = pg.patientKey || normalizePatientName(pg.patientName);
      const blockSummary = computePatientBlockSummary(pg.sessions || [], therapyBlocksMap[pKey] || []);
      const activeBlock = blockSummary.currentBlock;
      const hasOfficialActiveBlock = Boolean(activeBlock && activeBlock.id && activeBlock.status !== 'completed');

      // Deteksi apakah layanan termasuk paket blok (prioritaskan blok resmi jika ada)
      const isBlockPackage = hasOfficialActiveBlock || THERAPIST_INCENTIVE_SERVICES.some((svc) =>
        therapistSessionData.serviceType.toLowerCase().includes(svc.toLowerCase())
      );
      const targetPerBlock = hasOfficialActiveBlock ? activeBlock.targetSessions : 8;
      const sessionInBlock = hasOfficialActiveBlock
        ? activeBlock.completedSessions + 1
        : (((nextVisit - 1) % targetPerBlock) + 1);
      const blockScheme = hasOfficialActiveBlock ? activeBlock.paymentScheme : 'start';

      const isZeroCostInBlock = isBlockPackage && (
        (blockScheme === 'end' && sessionInBlock < targetPerBlock) ||
        (blockScheme === 'start' && sessionInBlock > 1)
      );

      // Harga dasar layanan terapis
      let calculatedPrice = 0;
      let calculatedAdminFee = 0;
      let sessionStatus = 'dirujuk_terapis';

      if (hasOfficialActiveBlock) {
        if (isZeroCostInBlock) {
          calculatedPrice = 0;
          calculatedAdminFee = 0;
          sessionStatus = blockScheme === 'start' ? 'lunas' : 'dirujuk_terapis';
        } else {
          calculatedPrice = Number(activeBlock.blockPrice || 0) + Number(activeBlock.adminFee || 0);
          calculatedAdminFee = Number(activeBlock.adminFee || 0);
        }
      } else if (isZeroCostInBlock) {
        calculatedPrice = 0;
        sessionStatus = 'lunas'; // Sesi lanjutan dalam paket blok otomatis berstatus lunas
      } else {
        calculatedPrice = SERVICE_PRICES[therapistSessionData.serviceType] || Number(latest?.price || 150000);
      }

      const blockTag = hasOfficialActiveBlock
        ? ` [Blok ${activeBlock.blockNumber} - Sesi ${sessionInBlock}/${targetPerBlock}]`
        : (isZeroCostInBlock ? ` (Termasuk Paket Blok ${targetPerBlock} Pertemuan - Sesi #${sessionInBlock}/${targetPerBlock})` : '');

      const therapistLogNote = `[SESI MANDIRI TERAPIS]\nDitambahkan mandiri oleh: ${activeName}\nLayanan: ${therapistSessionData.serviceType}\nCatatan: ${therapistSessionData.notes || 'Sesi lanjutan terapi'}${blockTag}`;

      const insertRow = {
        patient_name: pg.patientName,
        doctor_name: latest?.doctor_name || 'Layanan Langsung Terapis',
        assigned_to: latest?.doctor_name || 'Layanan Langsung Terapis',
        assigned_terapis: activeName,
        booking_date: therapistSessionData.bookingDate,
        booking_time: therapistSessionData.bookingTime || 'Sesuai Janji',
        status: sessionStatus,
        service_type: therapistSessionData.serviceType,
        category: therapistSessionData.serviceType,
        notes: therapistLogNote,
        age: parseInt(pg.age, 10) || 0,
        visit_number: nextVisit,
        price: calculatedPrice,
        admin_fee: calculatedAdminFee
      };

      // Hanya kirim kolom block_* jika blok resmi sudah ada di DB (kompatibel DB lama)
      if (hasOfficialActiveBlock) {
        insertRow.block_id = activeBlock.id;
        insertRow.block_number = activeBlock.blockNumber;
        insertRow.session_in_block = sessionInBlock;
      }

      const { error } = await supabase.from('appointments').insert([insertRow]);

      if (error) throw error;

      // Jika blok resmi mencapai target sesi, tandai selesai di therapy_blocks
      if (hasOfficialActiveBlock && sessionInBlock >= targetPerBlock) {
        await supabase
          .from('therapy_blocks')
          .update({
            status: 'completed',
            completed_at: therapistSessionData.bookingDate || new Date().toISOString().slice(0, 10)
          })
          .eq('id', activeBlock.id);
        fetchTherapyBlocks();
      }

      alert(`Sesi ke-${nextVisit} untuk pasien ${pg.patientName} berhasil ditambahkan oleh Terapis ${activeName.split(' ')[0]}!`);
      setShowTherapistSessionForm(false);

      // Pertahankan posisi accordion pasien tetap terbuka & tidak reset/redirect ke awal
      if (pg.patientKey) {
        setExpandedPatientKeys((prev) => new Set([...prev, pg.patientKey]));
      }

      await fetchAppointments();
    } catch (err) {
      alert(`Gagal menambahkan sesi terapi: ${err.message}`);
    } finally {
      setSavingTherapistSession(false);
    }
  };

  // ============================================================
  // HANDLERS BLOK BARU DIRECT TERAPIS (BLOK 2, BLOK 3, DST.)
  // ============================================================
  const handleOpenStartNewBlock = (patientGroup, previousBlock, nextBlockNumber) => {
    setStartBlockError('');
    setStartBlockModal({
      open: true,
      patientGroup,
      previousBlock,
      nextBlockNumber
    });
  };

  const handleConfirmStartNewBlock = async ({
    patientGroup,
    previousBlock,
    nextBlockNumber,
    serviceType,
    assignedTherapist,
    targetSessions,
    paymentScheme,
    blockPrice,
    adminFee,
    bookingDate,
    bookingTime,
    handleBy,
    paymentMethod
  }) => {
    setSavingNewBlock(true);
    setStartBlockError('');
    try {
      const pKey = patientGroup.patientKey || normalizePatientName(patientGroup.patientName);
      const todayStr = new Date().toISOString().slice(0, 10);

      // 1. Pastikan blok sebelumnya tercatat sebagai 'completed' di therapy_blocks
      //    (tanpa mengubah/menghapus baris lama di public.appointments!)
      if (previousBlock?.id) {
        const { error: closeErr } = await supabase
          .from('therapy_blocks')
          .update({ status: 'completed', completed_at: todayStr })
          .eq('id', previousBlock.id);
        if (closeErr) throw closeErr;
      } else if (previousBlock?.isLegacyImplicit) {
        const prevCompletedDate =
          previousBlock.sessions?.[previousBlock.sessions.length - 1]?.booking_date || todayStr;
        const { error: legacyErr } = await supabase
          .from('therapy_blocks')
          .insert([
            {
              patient_key: pKey,
              patient_name: patientGroup.patientName,
              service_type: previousBlock.serviceType || serviceType,
              block_number: previousBlock.blockNumber || 1,
              target_sessions: previousBlock.targetSessions || 8,
              assigned_terapis: previousBlock.assignedTherapist || assignedTherapist,
              payment_scheme: previousBlock.paymentScheme || 'start',
              block_price: Number(previousBlock.blockPrice || 0),
              admin_fee: Number(previousBlock.adminFee || 0),
              status: 'completed',
              started_at: previousBlock.startedAt || prevCompletedDate,
              completed_at: prevCompletedDate,
              created_by: session?.user?.id || null
            }
          ]);
        if (legacyErr && legacyErr.code !== '23505') throw legacyErr;
      }

      // 2. Buat baris blok baru di public.therapy_blocks
      const { data: newBlock, error: newBlockErr } = await supabase
        .from('therapy_blocks')
        .insert([
          {
            patient_key: pKey,
            patient_name: patientGroup.patientName,
            service_type: serviceType,
            block_number: nextBlockNumber,
            target_sessions: targetSessions,
            assigned_terapis: assignedTherapist,
            payment_scheme: paymentScheme,
            block_price: Number(blockPrice || 0),
            admin_fee: Number(adminFee || 0),
            status: 'active',
            started_at: bookingDate,
            created_by: session?.user?.id || null
          }
        ])
        .select('*')
        .single();
      if (newBlockErr) throw newBlockErr;

      // 3. Tambahkan Sesi ke-1 dari blok baru pada pasien yang SAMA
      const nextVisitNumber = Number(patientGroup.totalSessions || 0) + 1;
      const isPayAtEnd = paymentScheme === 'end';
      const firstAdminFee = isPayAtEnd ? 0 : Number(adminFee || 0);
      const firstTotalPrice = isPayAtEnd ? 0 : Number(blockPrice || 0) + firstAdminFee;

      const baseNote = buildAppointmentNotes({
        patientName: patientGroup.patientName,
        patientPhone: patientGroup.phone || '-',
        handleBy: handleBy || getAdminByPeriod(bookingDate),
        paymentMethod: paymentMethod || PAYMENT_METHODS[0],
        blockPaymentScheme: paymentScheme,
        isDirect: true,
        directMethod: serviceType
      });
      const finalNote = `${baseNote} [Blok ${nextBlockNumber} - Sesi 1/${targetSessions}]`;

      const { error: apptErr } = await supabase.from('appointments').insert([
        {
          patient_name: patientGroup.patientName,
          doctor_name: 'Layanan Langsung Terapis',
          assigned_to: 'Layanan Langsung Terapis',
          assigned_terapis: assignedTherapist,
          booking_date: bookingDate,
          booking_time: bookingTime || '09:00 WIB',
          status: 'dirujuk_terapis',
          service_type: serviceType,
          category: serviceType,
          notes: finalNote,
          age: parseInt(patientGroup.age, 10) || 0,
          visit_number: nextVisitNumber,
          price: firstTotalPrice,
          admin_fee: firstAdminFee,
          block_id: newBlock.id,
          block_number: nextBlockNumber,
          session_in_block: 1
        }
      ]);
      if (apptErr) throw apptErr;

      setStartBlockModal({ open: false, patientGroup: null, previousBlock: null, nextBlockNumber: 2 });
      setToastMessage(`Blok ${nextBlockNumber} untuk ${patientGroup.patientName} berhasil dimulai!`);
      if (pKey) {
        setExpandedPatientKeys((prev) => new Set([...prev, pKey]));
      }
      await Promise.all([fetchAppointments(), fetchTherapyBlocks()]);
    } catch (err) {
      const msg = String(err?.message || '').toLowerCase();
      if (msg.includes('relation') && msg.includes('does not exist')) {
        setStartBlockError('Tabel therapy_blocks belum tersedia. Pastikan migrasi SQL Fase 1 sudah dijalankan.');
      } else if (msg.includes('column') && msg.includes('block_')) {
        setStartBlockError('Kolom block_id/block_number pada appointments belum tersedia. Jalankan migrasi SQL Fase 1 terlebih dahulu.');
      } else if (msg.includes('row-level security') || err?.code === '42501') {
        setStartBlockError('Akses ditolak. Anda tidak memiliki izin untuk membuat blok baru.');
      } else {
        setStartBlockError(`Gagal memulai Blok ${nextBlockNumber}: ${err.message}`);
      }
    } finally {
      setSavingNewBlock(false);
    }
  };

  const handleTherapistEditSchedule = (item) => {
    setTherapistEditTarget(item);
    setTherapistScheduleDate(item.booking_date || new Date().toISOString().slice(0, 10));
    setTherapistScheduleTime(item.booking_time || '09:00 WIB');
    setTherapistScheduleService(item.service_type || item.category || 'Terapi Anak Spesial');
    setShowTherapistEditModal(true);
  };

  const handleSubmitTherapistSchedule = async () => {
    if (!therapistEditTarget) return;
    setSavingTherapistSession(true);
    try {
      const { error } = await supabase
        .from('appointments')
        .update({
          booking_date: therapistScheduleDate,
          booking_time: therapistScheduleTime,
          service_type: therapistScheduleService,
          category: therapistScheduleService
        })
        .eq('id', therapistEditTarget.id);

      if (error) throw error;

      alert('Jadwal dan layanan sesi terapi berhasil diperbarui!');
      setShowTherapistEditModal(false);

      // Pertahankan posisi accordion pasien tetap terbuka & tidak reset/redirect ke awal
      const targetKey = normalizePatientName(therapistEditTarget.patient_name || '');
      if (targetKey) {
        setExpandedPatientKeys((prev) => new Set([...prev, targetKey]));
      }

      await fetchAppointments();
    } catch (err) {
      alert(`Gagal memperbarui jadwal: ${err.message}`);
    } finally {
      setSavingTherapistSession(false);
    }
  };

  // ============================================================
  // 11. HANDLERS MODALS (REKAM MEDIS, PROGRESS, EDIT, RECEIPT)
  // ============================================================
  const handleOpenMedicalModal = (item) => {
    setSelectedAppt(item);
    setShowMedicalModal(true);
  };

  const handleOpenTherapyModal = (item) => {
    setSelectedAppt(item);
    setShowTherapyModal(true);
  };

  const handleOpenReceiptModal = (item) => {
    setSelectedAppt(item);
    setReceiptType(item.status === 'lunas' ? 'paid' : 'invoice');
    setShowReceiptModal(true);
  };

  const handleOpenEditModal = (item) => {
    setSelectedAppt(item);
    setShowEditModal(true);
  };

  const handleDeleteSession = async (id) => {
    if (!window.confirm('Yakin ingin menghapus data sesi pendaftaran ini?')) return;
    try {
      const { error } = await supabase.from('appointments').delete().eq('id', id);
      if (error) throw error;
      fetchAppointments();
      fetchVoucherUsage();
    } catch (err) {
      alert(`Gagal menghapus: ${err.message}`);
    }
  };

  const handleSavePsychologistRecord = async ({
    appointment,
    serviceType,
    sessionDurationPrice,
    durationLabel,
    anamnesaNotes,
    diagnosis,
    followUpPlan,
    referToTherapist,
    externalReferral,
    completeSession = false
  }) => {
    try {
      const adminFee = Number(appointment.admin_fee ?? 30000);
      const totalPrice = sessionDurationPrice + adminFee;

      let rujukanText = 'Rujukan: Tidak Ada';
      if (referToTherapist && externalReferral) {
        rujukanText = `Rujukan Terapis Internal: ${referToTherapist} | Rujukan Eksternal: ${externalReferral}`;
      } else if (referToTherapist) {
        rujukanText = `Rujukan Terapis Internal: ${referToTherapist}`;
      } else if (externalReferral) {
        rujukanText = `Rujukan Eksternal: ${externalReferral}`;
      }

      const medicalLog = `[REKAM MEDIS PSIKOLOG]\n` +
        ` Durasi Sesi: ${durationLabel}\n` +
        ` Anamnesa: ${anamnesaNotes}\n` +
        ` Diagnosa: ${diagnosis}\n` +
        ` Rancangan Tindak Lanjut: ${followUpPlan}\n` +
        ` ${rujukanText}`;

      let baseNotes = (appointment.notes || '')
        .replace(/\[REKAM MEDIS PSIKOLOG\][\s\S]*?(?=\n\n\[PROGRESS TERAPIS|$)/i, '')
        .trim();

      const finalNotes = `${baseNotes}\n\n${medicalLog}`.trim();

      const updatedPayload = {
        notes: finalNotes,
        status: completeSession
          ? (referToTherapist ? 'dirujuk_terapis' : 'selesai_konseling')
          : appointment.status,
        assigned_terapis: referToTherapist || appointment.assigned_terapis || null,
        service_type: `${serviceType} (${durationLabel})`,
        category: serviceType,
        price: totalPrice
      };

      const { error } = await supabase
        .from('appointments')
        .update(updatedPayload)
        .eq('id', appointment.id);

      if (error) throw error;

      alert('Rekam medis psikolog berhasil disimpan secara web-based!');
      fetchAppointments();

      if (completeSession) {
        const updatedAppt = { ...appointment, ...updatedPayload };
        setSelectedAppt(updatedAppt);
        setReceiptType('invoice');
        setShowReceiptModal(true);
      }
    } catch (err) {
      alert(`Gagal menyimpan rekam medis: ${err.message}`);
      throw err;
    }
  };

  const handleSaveTherapyProgress = async ({
    appointment,
    therapyProgress,
    userName: currentUserName
  }) => {
    try {
      const progressLog = `[PROGRESS TERAPIS - ${currentUserName}]\nProgress & Perubahan: ${therapyProgress}`;

      let baseNotes = (appointment.notes || '')
        .replace(/\[PROGRESS TERAPIS[^\]]*\][\s\S]*?(?=\n\n\[|$)/i, '')
        .trim();

      const finalNotes = `${baseNotes}\n\n${progressLog}`.trim();

      const { error } = await supabase
        .from('appointments')
        .update({
          notes: finalNotes,
          status: 'selesai_terapi'
        })
        .eq('id', appointment.id);

      if (error) throw error;

      alert('Catatan perkembangan terapis berhasil disimpan!');
      fetchAppointments();
    } catch (err) {
      alert(`Gagal menyimpan progress: ${err.message}`);
      throw err;
    }
  };

  const handleSaveEditAppointment = async (id, updatedPayload) => {
    try {
      const { error } = await supabase
        .from('appointments')
        .update(updatedPayload)
        .eq('id', id);

      if (error) throw error;

      alert('Data pendaftaran berhasil diperbarui!');
      fetchAppointments();
      fetchVoucherUsage();
    } catch (err) {
      alert(`Gagal memperbarui: ${err.message}`);
      throw err;
    }
  };

  const handleMarkAsPaid = async () => {
    if (!selectedAppt) return;
    try {
      const { error } = await supabase
        .from('appointments')
        .update({ status: 'lunas' })
        .eq('id', selectedAppt.id);

      if (error) throw error;

      alert('Pembayaran terverifikasi! Status berubah menjadi LUNAS.');
      setSelectedAppt({ ...selectedAppt, status: 'lunas' });
      setReceiptType('paid');
      fetchAppointments();
    } catch (err) {
      alert(`Gagal mengupdate status: ${err.message}`);
    }
  };

  // ============================================================
  // 12. FILTERING & PENGELOMPOKAN DATA PASIEN (ACCORDION)
  // ============================================================
  // 12a. Strict POV Role Isolation (dipakai oleh ringkasan angka & tab daftar pasien)
  const roleScopedAppointments = useMemo(() => {
    return appointmentsList.filter((item) => {
      // Master IT saat mode default (hasMasterAccess=true) & Admin memiliki akses penuh tanpa pembatasan nakes.
      // Saat Master memilih SIMULASI POV Nakes (hasMasterAccess=false), DILARANG BYPASS: Tampilan wajib 100% persis POV Nakes yang disimulasikan!
      if (!hasMasterAccess && !hasAdminAccess) {
        if (hasPsychologistAccess) {
          const docLower = (item.doctor_name || '').toLowerCase();
          const nameLower = (activeName || userName).toLowerCase();
          const isMyPatient = LIST_PSIKOLOG.some((p) => {
            const matchesUser = p.keywords.some((k) => nameLower.includes(k));
            const matchesDoc = p.keywords.some((k) => docLower.includes(k));
            return matchesUser && matchesDoc;
          }) || docLower.includes(nameLower);

          if (!isMyPatient) {
            return false;
          }
        } else if (hasTherapistAccess) {
          const tName = activeName || userName;
          const isMyPatient = matchesTherapistAssignment
            ? matchesTherapistAssignment(item.assigned_terapis, tName)
            : (item.assigned_terapis || '').toLowerCase().includes(tName.toLowerCase());

          if (!isMyPatient) {
            return false;
          }
        }
      }

      return true;
    });
  }, [
    appointmentsList,
    hasMasterAccess,
    hasAdminAccess,
    hasPsychologistAccess,
    hasTherapistAccess,
    activeName,
    userName
  ]);

  // 12b. Ringkasan angka singkat untuk banner header (strict mengikuti roleScopedAppointments)
  const dashboardSummaryStats = useMemo(() => {
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const currentMonthPrefix = todayStr.slice(0, 7);

    let todayCount = 0;
    let unpaidCount = 0;
    let thisMonthCount = 0;
    let thisMonthPaidCount = 0;
    let referredCount = 0;
    const uniquePatients = new Set();

    roleScopedAppointments.forEach((item) => {
      const bDate = (item.booking_date || '').slice(0, 10);
      if (bDate === todayStr) todayCount += 1;
      if (bDate.startsWith(currentMonthPrefix)) {
        thisMonthCount += 1;
        if (item.status === 'lunas') thisMonthPaidCount += 1;
      }
      if (item.status !== 'lunas') unpaidCount += 1;
      if ((item.assigned_terapis || '').trim()) referredCount += 1;
      const pName = (item.patient_name || '').trim().toLowerCase();
      if (pName) uniquePatients.add(pName);
    });

    let fourthLabel = 'Total Pasien';
    let fourthValue = uniquePatients.size;
    if (!hasMasterAccess && hasAdminAccess) {
      fourthLabel = 'Lunas Bulan Ini';
      fourthValue = thisMonthPaidCount;
    } else if (!hasMasterAccess && hasPsychologistAccess) {
      fourthLabel = 'Rujukan Terapis';
      fourthValue = referredCount;
    }

    return {
      todayCount,
      unpaidCount,
      thisMonthCount,
      fourthLabel,
      fourthValue
    };
  }, [roleScopedAppointments, hasMasterAccess, hasAdminAccess, hasPsychologistAccess]);

  const tabCounts = useMemo(() => {
    let azka = 0;
    let sofia = 0;
    let direct = 0;

    roleScopedAppointments.forEach((item) => {
      const docName = item.doctor_name || '';
      const docLower = docName.toLowerCase();
      if (docName === 'Layanan Langsung Terapis') {
        direct += 1;
      } else if (LIST_PSIKOLOG[0].keywords.some((k) => docLower.includes(k))) {
        azka += 1;
      } else if (LIST_PSIKOLOG[1].keywords.some((k) => docLower.includes(k))) {
        sofia += 1;
      }
    });

    return {
      all: roleScopedAppointments.length,
      azka,
      sofia,
      direct
    };
  }, [roleScopedAppointments]);

  const tabAppointments = useMemo(() => {
    return roleScopedAppointments.filter((item) => {
      const docName = item.doctor_name || '';

      if (activeTab === 'all') {
        return true;
      }

      if (activeTab === 'direct') {
        return docName === 'Layanan Langsung Terapis';
      }

      if (activeTab === 'azka') {
        return LIST_PSIKOLOG[0].keywords.some((k) => docName.toLowerCase().includes(k));
      }

      if (activeTab === 'sofia') {
        return LIST_PSIKOLOG[1].keywords.some((k) => docName.toLowerCase().includes(k));
      }

      return true;
    });
  }, [roleScopedAppointments, activeTab]);

  const availableYears = useMemo(() => {
    return getAvailableYears(appointmentsList);
  }, [appointmentsList]);

  const availableDates = useMemo(() => {
    const map = new Map();
    tabAppointments.forEach((item) => {
      const d = item.booking_date;
      if (d) {
        // Default Dynamic Monthly Filter: Saring ke bulan & tahun berjalan atau terpilih
        if (selectedMonthFilter > 0) {
          const [y, m] = d.split('-').map(Number);
          if (y !== selectedYearFilter || m !== selectedMonthFilter) {
            return;
          }
        }
        map.set(d, (map.get(d) || 0) + 1);
      }
    });

    return Array.from(map.entries())
      .map(([date, count]) => ({ date, count }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [tabAppointments, selectedMonthFilter, selectedYearFilter]);

  const filteredAppointments = useMemo(() => {
    return tabAppointments.filter((item) => {
      // 1. Filter Tanggal Spesifik (Prioritas Tertinggi jika dipilih)
      if (selectedDateFilter && item.booking_date !== selectedDateFilter) {
        return false;
      }

      // 2. Filter Rentang Tanggal (Date Range)
      if (dateRangeFilter.start && item.booking_date && item.booking_date < dateRangeFilter.start) {
        return false;
      }
      if (dateRangeFilter.end && item.booking_date && item.booking_date > dateRangeFilter.end) {
        return false;
      }

      // 3. Dynamic Monthly Filter: Jika tidak memilih tanggal spesifik / rentang waktu, saring ke bulan & tahun berjalan/terpilih
      if (!selectedDateFilter && !dateRangeFilter.start && !dateRangeFilter.end && selectedMonthFilter > 0) {
        if (item.booking_date) {
          const [y, m] = item.booking_date.split('-').map(Number);
          if (y !== selectedYearFilter || m !== selectedMonthFilter) {
            return false;
          }
        } else {
          return false;
        }
      }

      // 3b. Filter Petugas Handle By Admin (untuk filter Suparnoto aktif / arsip historis Fauzan)
      if (adminHandlerFilter && adminHandlerFilter !== 'all') {
        const meta = parseAppointmentNotes(item.notes, item.booking_date);
        if ((meta.handleBy || '').toLowerCase() !== adminHandlerFilter.toLowerCase()) {
          return false;
        }
      }

      // 4. Filter Pencarian Teks & Tanggal (Search Query)
      if (searchQuery.trim() !== '') {
        const q = searchQuery.toLowerCase().trim();
        const nameMatch = (item.patient_name || '').toLowerCase().includes(q);
        const notesMatch = (item.notes || '').toLowerCase().includes(q);
        const dateMatch = (item.booking_date || '').toLowerCase().includes(q);
        const serviceMatch = (item.service_type || item.category || '').toLowerCase().includes(q);
        const doctorMatch = (item.doctor_name || '').toLowerCase().includes(q);
        const therapistMatch = (item.assigned_terapis || '').toLowerCase().includes(q);
        return nameMatch || notesMatch || dateMatch || serviceMatch || doctorMatch || therapistMatch;
      }

      return true;
    });
  }, [tabAppointments, selectedDateFilter, dateRangeFilter, selectedMonthFilter, selectedYearFilter, adminHandlerFilter, searchQuery]);

  const patientGroups = useMemo(() => {
    return groupAppointmentsByPatient(filteredAppointments);
  }, [filteredAppointments]);

  // ============================================================
  // 13. TAMPILAN JIKA SESI LOGIN SEDANG DIPERIKSA
  // ============================================================
  if (session && !profileReady) {
    return (
      <div className="min-h-screen bg-[#FAF8F5] flex flex-col items-center justify-center text-sm text-gray-500 font-sans gap-3">
        <RefreshCwIcon className="w-6 h-6 text-[#701A24] animate-spin" />
        <p className="font-medium text-[#701A24]">Memuat Profil Tim Benang Merah...</p>
      </div>
    );
  }

  // ============================================================
  // 14. TAMPILAN DASHBOARD UTAMA (JIKA SUDAH LOGIN RESMI)
  // ============================================================
  if (session && !teamAccessDenied && userRole !== 'guest') {
    return (
      <div className="min-h-screen bg-[#FAF8F5] text-[#1E293B] font-sans print:bg-white animate-fade-up">
        
        {/* BANNER NOTIFIKASI JIKA SIMULATOR MASTER AKTIF */}
        {simulationPersona && (
          <div className="bg-amber-600 text-white px-6 py-2.5 text-xs font-semibold flex flex-wrap items-center justify-between gap-2 shadow-sm sticky top-0 z-40">
            <div className="flex items-center gap-2">
              <ShieldCheckIcon className="w-4 h-4 text-amber-100" />
              <span>
                <strong>Mode Simulator Master IT:</strong> Sedang melihat antarmuka sebagai <u>{simulationPersona.name}</u> (Role: {ROLE_LABELS[simulationPersona.role] || simulationPersona.role})
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSimulationPersona(null)}
              className="bg-white text-amber-900 px-3 py-1 rounded-lg text-[11px] font-bold hover:bg-amber-50 transition shadow-2xs"
            >
              Kembalikan ke Tampilan Asli Master IT
            </button>
          </div>
        )}

        {/* HEADER DASHBOARD MAROON KLASIK */}
        <header className="bg-white/95 backdrop-blur-md border-b border-[#EADFD5] sticky top-0 z-30 shadow-xs print:hidden">
          <div className="max-w-7xl mx-auto px-6 py-3.5 flex flex-wrap justify-between items-center gap-3">
            
            {/* BRANDING & LOGO */}
            <div className="flex items-center space-x-3">
              <img
                src="/logo.png"
                alt="Logo Benang Merah"
                className="w-9 h-9 object-contain rounded-xl shadow-xs"
                onError={(e) => {
                  e.target.onerror = null;
                  e.target.src = '/logo.jpeg';
                }}
              />
              <div>
                <h1 className="font-serif font-bold text-lg text-[#701A24] leading-tight">
                  Benang Merah
                </h1>
                <p className="text-[11px] text-gray-500 font-medium">
                  Sistem Rekam Medis & Manajemen Klinis Terpadu
                </p>
              </div>
            </div>

            {/* USER INFO & AKSI UTAMA PER ROLE (DESKTOP) */}
            <div className="hidden lg:flex items-center gap-2.5">
              <div className="text-right mr-1">
                <p className="text-xs font-bold text-gray-900">{activeName}</p>
                <span className="inline-block px-2.5 py-0.5 text-[10px] font-bold rounded-full bg-[#701A24]/10 text-[#701A24] uppercase tracking-wider">
                  Role: {ROLE_LABELS[activeRole] || activeRole}
                </span>
              </div>

              {/* AKSI UTAMA (1-2 TOMBOL SESUAI PERAN) */}
              {(hasMasterAccess || hasAdminAccess) && (
                <button
                  type="button"
                  onClick={() => setShowShiftReport(true)}
                  className="px-3.5 py-2 bg-[#701A24] hover:bg-[#581524] text-white font-semibold rounded-xl text-xs transition shadow-xs flex items-center gap-1.5 active:scale-95 cursor-pointer"
                  title="Form Presensi & Laporan Ringkasan Shift Admin"
                >
                  <ClipboardListIcon className="w-3.5 h-3.5 text-white" />
                  <span>Laporan Shift</span>
                </button>
              )}

              {hasMasterAccess && (
                <button
                  type="button"
                  onClick={() => exportFinancialExcel(appointmentsList)}
                  className="px-3.5 py-2 bg-white hover:bg-[#FAF8F5] text-[#701A24] border border-[#EADFD5] font-semibold rounded-xl text-xs transition shadow-xs flex items-center gap-1.5 active:scale-95 cursor-pointer"
                  title="Download Quick Excel Seluruh Pasien & Keuangan (.xlsx)"
                >
                  <DownloadIcon className="w-3.5 h-3.5 text-[#701A24]" />
                  <span>Quick Excel</span>
                </button>
              )}

              {hasPsychologistAccess && !hasMasterAccess && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowMonthlyRekap(true)}
                    className="px-3.5 py-2 bg-[#701A24] hover:bg-[#581524] text-white font-semibold rounded-xl text-xs transition shadow-xs flex items-center gap-1.5 active:scale-95 cursor-pointer"
                    title="Buka Rekap Pasien per Bulan & Download Native .xlsx"
                  >
                    <BarChartIcon className="w-3.5 h-3.5 text-white" />
                    <span>Rekap Bulanan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => exportPsychologistExcel(roleScopedAppointments, activeName)}
                    className="px-3.5 py-2 bg-white hover:bg-[#FAF8F5] text-[#701A24] border border-[#EADFD5] font-semibold rounded-xl text-xs transition shadow-xs flex items-center gap-1.5 active:scale-95 cursor-pointer"
                    title="Download Quick Excel Pasien Psikolog (.xlsx)"
                  >
                    <DownloadIcon className="w-3.5 h-3.5 text-[#701A24]" />
                    <span>Quick Excel</span>
                  </button>
                </>
              )}

              {hasTherapistAccess && !hasMasterAccess && (
                <button
                  type="button"
                  onClick={() => exportTherapistExcel(roleScopedAppointments, activeName)}
                  className="px-3.5 py-2 bg-[#701A24] hover:bg-[#581524] text-white font-semibold rounded-xl text-xs transition shadow-xs flex items-center gap-1.5 active:scale-95 cursor-pointer"
                  title="Download Quick Excel Pasien Rujukan Terapis (.xlsx)"
                >
                  <DownloadIcon className="w-3.5 h-3.5 text-white" />
                  <span>Quick Excel</span>
                </button>
              )}

              {/* MENU "LAINNYA" (FITUR TEKNIS MASTER, SWITCH VIEW, & KELUAR) */}
              <div className="relative" ref={moreMenuRef}>
                <button
                  type="button"
                  onClick={() => setMoreMenuOpen((prev) => !prev)}
                  aria-expanded={moreMenuOpen}
                  aria-haspopup="menu"
                  className="px-3 py-2 bg-white hover:bg-[#FAF8F5] text-gray-700 hover:text-[#701A24] border border-[#EADFD5] font-semibold rounded-xl text-xs transition shadow-xs flex items-center gap-1.5 active:scale-95 cursor-pointer"
                >
                  <span>Lainnya</span>
                  <ChevronDownIcon className={`w-3.5 h-3.5 transition-transform ${moreMenuOpen ? 'rotate-180' : ''}`} />
                </button>

                {moreMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-2 w-64 bg-white border border-[#EADFD5] rounded-2xl shadow-xl py-2 z-50"
                  >
                    {hasMasterAccess && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setShowMonthlyRekap(true);
                          setMoreMenuOpen(false);
                        }}
                        className="w-full px-4 py-2.5 text-left text-xs font-semibold text-gray-700 hover:bg-[#FAF8F5] hover:text-[#701A24] flex items-center gap-2.5 transition cursor-pointer"
                      >
                        <BarChartIcon className="w-4 h-4 text-[#701A24]" />
                        <span>Rekap Bulanan (.xlsx)</span>
                      </button>
                    )}

                    {hasMasterAccess && !simulationPersona && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          handleBackupDatabase();
                          setMoreMenuOpen(false);
                        }}
                        className="w-full px-4 py-2.5 text-left text-xs font-semibold text-gray-700 hover:bg-[#FAF8F5] hover:text-[#701A24] flex items-center gap-2.5 transition cursor-pointer"
                      >
                        <DownloadIcon className="w-4 h-4 text-slate-600" />
                        <span>Backup DB (.json)</span>
                      </button>
                    )}

                    {isRealMaster && (
                      <div className="px-4 py-2.5 border-t border-b border-stone-100 my-1 bg-[#FAF8F5]/60">
                        <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                          Switch View (Master IT)
                        </label>
                        <select
                          value={simulationPersona ? `${simulationPersona.role}:${simulationPersona.name}` : 'default'}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === 'default') {
                              setSimulationPersona(null);
                            } else {
                              const [role, name] = val.split(':');
                              setSimulationPersona({ role, name });
                            }
                            setMoreMenuOpen(false);
                          }}
                          className="w-full px-2.5 py-1.5 bg-amber-50 text-amber-900 border border-amber-300 rounded-xl text-xs font-bold outline-none cursor-pointer hover:bg-amber-100 transition"
                          title="Simulasikan tampilan role lain"
                        >
                          <option value="default">Switch View (Master IT)</option>
                          <option value="admin:Suparnoto">View as: Admin (Suparnoto)</option>
                          <option value="admin:Fauzan Hamdani">View as: Admin Arsip (Fauzan)</option>
                          <option value="terapis:Shima Adinda Salsabil">View as: Terapis (Shima)</option>
                          <option value="psikolog:M. Azka Maulana, M.Psi., Psikolog">View as: Psikolog (Pak Azka)</option>
                          <option value="psikolog:Sofia Halida Fatma, M.Psi., Psikolog">View as: Psikolog (Bu Sofia)</option>
                          <option value="terapis:Silviyah Wulandari">View as: Terapis (Silvi)</option>
                          <option value="terapis:Nadifah AM">View as: Terapis (Difa)</option>
                          <option value="terapis:Eka Zahra Nabila Nakhwa">View as: Terapis (Eka)</option>
                          <option value="terapis:Casmi Gustari">View as: Terapis (Casmi)</option>
                          <option value="terapis:Fatimah Zahra Aulia">View as: Terapis (Farah)</option>
                        </select>
                      </div>
                    )}

                    <button
                      type="button"
                      role="menuitem"
                      onClick={async () => {
                        setMoreMenuOpen(false);
                        await supabase.auth.signOut();
                        setSimulationPersona(null);
                        navigateTo('/');
                      }}
                      className="w-full px-4 py-2.5 text-left text-xs font-semibold text-red-700 hover:bg-red-50 flex items-center gap-2.5 transition cursor-pointer"
                    >
                      <span>Keluar dari Dashboard</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* MOBILE HAMBURGER MENU BUTTON (☰) - KHUSUS LAYAR HP */}
            <div className="flex items-center gap-2 lg:hidden">
              <span className="px-2 py-0.5 text-[9px] font-bold rounded-full bg-[#701A24]/10 text-[#701A24] uppercase">
                {ROLE_LABELS[activeRole] || activeRole}
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border border-[#EADFD5] bg-white text-gray-700 hover:text-[#701A24] hover:bg-[#FAF8F5] transition active:scale-95 shadow-2xs"
                title="Buka Menu Manajemen"
              >
                {mobileMenuOpen ? <CloseIcon className="w-5 h-5" /> : <MenuIcon className="w-5 h-5" />}
              </button>
            </div>

          </div>

          {/* MOBILE DRAWER / DROPDOWN ACTIONS */}
          {mobileMenuOpen && (
            <div className="lg:hidden border-t border-[#EADFD5] bg-white/98 backdrop-blur-md px-6 py-4 space-y-3.5 shadow-lg animate-fade-up print:hidden">
              <div className="flex items-center justify-between pb-2.5 border-b border-gray-100">
                <div>
                  <p className="text-xs font-bold text-gray-900">{activeName}</p>
                  <p className="text-[10px] text-gray-500 font-medium">Role: {ROLE_LABELS[activeRole] || activeRole}</p>
                </div>
                <span className="px-2.5 py-0.5 text-[10px] font-bold rounded-full bg-[#701A24]/10 text-[#701A24]">
                  Klinik Benang Merah
                </span>
              </div>

              {/* AKSI UTAMA PER ROLE DI MOBILE */}
              <div className="space-y-2 pt-1">
                <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Aksi Utama:</p>
                <div className="grid grid-cols-1 gap-2">
                  {(hasMasterAccess || hasAdminAccess) && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowShiftReport(true);
                        setMobileMenuOpen(false);
                      }}
                      className="w-full px-3 py-2.5 bg-[#701A24] text-white font-semibold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-xs active:scale-95 cursor-pointer"
                    >
                      <ClipboardListIcon className="w-3.5 h-3.5 text-white" />
                      <span>Laporan Shift</span>
                    </button>
                  )}

                  {hasMasterAccess && (
                    <button
                      type="button"
                      onClick={() => {
                        exportFinancialExcel(appointmentsList);
                        setMobileMenuOpen(false);
                      }}
                      className="w-full px-3 py-2.5 bg-white text-[#701A24] border border-[#EADFD5] font-semibold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-xs active:scale-95 cursor-pointer"
                    >
                      <DownloadIcon className="w-3.5 h-3.5 text-[#701A24]" />
                      <span>Quick Excel (Semua Pasien)</span>
                    </button>
                  )}

                  {hasPsychologistAccess && !hasMasterAccess && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setShowMonthlyRekap(true);
                          setMobileMenuOpen(false);
                        }}
                        className="w-full px-3 py-2.5 bg-[#701A24] text-white font-semibold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-xs active:scale-95 cursor-pointer"
                      >
                        <BarChartIcon className="w-3.5 h-3.5 text-white" />
                        <span>Rekap Bulanan</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          exportPsychologistExcel(roleScopedAppointments, activeName);
                          setMobileMenuOpen(false);
                        }}
                        className="w-full px-3 py-2.5 bg-white text-[#701A24] border border-[#EADFD5] font-semibold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-xs active:scale-95 cursor-pointer"
                      >
                        <DownloadIcon className="w-3.5 h-3.5 text-[#701A24]" />
                        <span>Quick Excel (.xlsx)</span>
                      </button>
                    </>
                  )}

                  {hasTherapistAccess && !hasMasterAccess && (
                    <button
                      type="button"
                      onClick={() => {
                        exportTherapistExcel(roleScopedAppointments, activeName);
                        setMobileMenuOpen(false);
                      }}
                      className="w-full px-3 py-2.5 bg-[#701A24] text-white font-semibold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-xs active:scale-95 cursor-pointer"
                    >
                      <DownloadIcon className="w-3.5 h-3.5 text-white" />
                      <span>Quick Excel (.xlsx)</span>
                    </button>
                  )}
                </div>
              </div>

              {/* LAINNYA: MENU SEKUNDER & TEKNIS MASTER DI MOBILE */}
              {(isRealMaster || hasMasterAccess) && (
                <div className="space-y-2 pt-2 border-t border-gray-100">
                  <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Lainnya:</p>
                  {hasMasterAccess && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowMonthlyRekap(true);
                        setMobileMenuOpen(false);
                      }}
                      className="w-full px-3 py-2 bg-white text-[#701A24] border border-[#EADFD5] font-semibold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-xs active:scale-95 cursor-pointer"
                    >
                      <BarChartIcon className="w-3.5 h-3.5 text-[#701A24]" />
                      <span>Rekap Bulanan (.xlsx)</span>
                    </button>
                  )}

                  {hasMasterAccess && !simulationPersona && (
                    <button
                      type="button"
                      onClick={() => {
                        handleBackupDatabase();
                        setMobileMenuOpen(false);
                      }}
                      className="w-full px-3 py-2 bg-slate-800 hover:bg-slate-900 text-white font-semibold rounded-xl text-xs transition flex items-center justify-center gap-2 shadow-xs active:scale-95"
                    >
                      <DownloadIcon className="w-3.5 h-3.5 text-slate-300" />
                      <span>Backup DB Snapshot (.json)</span>
                    </button>
                  )}

                  {isRealMaster && (
                    <select
                      value={simulationPersona ? `${simulationPersona.role}:${simulationPersona.name}` : 'default'}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === 'default') {
                          setSimulationPersona(null);
                        } else {
                          const [role, name] = val.split(':');
                          setSimulationPersona({ role, name });
                        }
                        setMobileMenuOpen(false);
                      }}
                      className="w-full px-3 py-2 bg-amber-50 text-amber-900 border border-amber-300 rounded-xl text-xs font-bold outline-none"
                    >
                      <option value="default">Switch View (Master IT)</option>
                      <option value="admin:Suparnoto">View as: Admin (Suparnoto)</option>
                      <option value="admin:Fauzan Hamdani">View as: Admin Arsip (Fauzan)</option>
                      <option value="terapis:Shima Adinda Salsabil">View as: Terapis (Shima)</option>
                      <option value="psikolog:M. Azka Maulana, M.Psi., Psikolog">View as: Psikolog (Pak Azka)</option>
                      <option value="psikolog:Sofia Halida Fatma, M.Psi., Psikolog">View as: Psikolog (Bu Sofia)</option>
                      <option value="terapis:Silviyah Wulandari">View as: Terapis (Silvi)</option>
                      <option value="terapis:Nadifah AM">View as: Terapis (Difa)</option>
                      <option value="terapis:Eka Zahra Nabila Nakhwa">View as: Terapis (Eka)</option>
                      <option value="terapis:Casmi Gustari">View as: Terapis (Casmi)</option>
                      <option value="terapis:Fatimah Zahra Aulia">View as: Terapis (Farah)</option>
                    </select>
                  )}
                </div>
              )}

              {/* LOGOUT BUTTON DI MOBILE */}
              <div className="pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={async () => {
                    setMobileMenuOpen(false);
                    await supabase.auth.signOut();
                    setSimulationPersona(null);
                    navigateTo('/');
                  }}
                  className="w-full py-2 bg-red-50 hover:bg-red-100 text-red-700 font-bold rounded-xl text-xs flex items-center justify-center gap-2 border border-red-200 transition active:scale-95"
                >
                  Keluar dari Dashboard
                </button>
              </div>
            </div>
          )}
        </header>

        {/* ISI DASHBOARD UTAMA */}
        <main className="max-w-7xl mx-auto px-6 py-8 print:p-0">
          
          {/* RINGKASAN ANGKA HARIAN DENGAN GRADIENT MAROON KLASIK */}
          <div className="bg-gradient-to-r from-[#701A24] via-[#5D151E] to-[#420E15] rounded-3xl p-5 md:p-6 text-white shadow-xl mb-6 print:hidden relative overflow-hidden">
            <div className="relative z-10 flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-red-100/80">
                    Ringkasan Operasional · {ROLE_LABELS[activeRole] || activeRole}
                  </p>
                  <h2 className="text-xl md:text-2xl font-serif font-bold tracking-tight">
                    Halo, {activeName}
                  </h2>
                </div>
                <span className="inline-flex items-center gap-1.5 bg-white/10 px-3 py-1 rounded-full text-xs font-semibold text-red-100 backdrop-blur-sm border border-white/15">
                  <SparklesIcon className="w-3.5 h-3.5 text-red-200" />
                  Data Terkini
                </span>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-white/10 backdrop-blur-sm border border-white/15 rounded-2xl px-4 py-3">
                  <p className="text-[11px] font-medium text-red-100/85">Pasien Hari Ini</p>
                  <p className="text-2xl font-bold mt-0.5 tabular-nums">{dashboardSummaryStats.todayCount}</p>
                </div>
                <div className="bg-white/10 backdrop-blur-sm border border-white/15 rounded-2xl px-4 py-3">
                  <p className="text-[11px] font-medium text-red-100/85">Sesi Belum Lunas</p>
                  <p className="text-2xl font-bold mt-0.5 tabular-nums">{dashboardSummaryStats.unpaidCount}</p>
                </div>
                <div className="bg-white/10 backdrop-blur-sm border border-white/15 rounded-2xl px-4 py-3">
                  <p className="text-[11px] font-medium text-red-100/85">Sesi Bulan Ini</p>
                  <p className="text-2xl font-bold mt-0.5 tabular-nums">{dashboardSummaryStats.thisMonthCount}</p>
                </div>
                <div className="bg-white/10 backdrop-blur-sm border border-white/15 rounded-2xl px-4 py-3">
                  <p className="text-[11px] font-medium text-red-100/85">{dashboardSummaryStats.fourthLabel}</p>
                  <p className="text-2xl font-bold mt-0.5 tabular-nums">{dashboardSummaryStats.fourthValue}</p>
                </div>
              </div>
            </div>
          </div>

          {/* LAYOUT 2 KOLOM RESPONSIF: MOBILE-FIRST */}
          {/* Pada Mobile: Form Pendaftaran tampil PALING ATAS, List Pasien di bawahnya */}
          {/* Pada Desktop (lg+): Form di KANAN, List di KIRI */}
          <div className="flex flex-col lg:grid lg:grid-cols-12 gap-8 items-start print:block">

            {/* ================================================================ */}
            {/* KOLOM FORM (DESKTOP: panel samping kanan | MOBILE: bottom sheet) */}
            {/* ================================================================ */}
            {hasAdminAccess && (
              <div className="hidden lg:block lg:order-2 lg:col-span-5 xl:col-span-4 print:hidden">
                <PatientForm
                  formData={formData}
                  setFormData={setFormData}
                  onSubmit={handleRegisterPatient}
                  submitting={submitting}
                  bookingMsg={bookingMsg}
                  activeTherapistList={activeTherapistList}
                />
              </div>
            )}

            {/* ================================================================ */}
            {/* KOLOM LIST PASIEN (MOBILE: order-2 = di bawah form | DESKTOP: col kiri) */}
            {/* ================================================================ */}
            <div className={`w-full order-2 lg:order-1 ${hasAdminAccess ? 'lg:col-span-7 xl:col-span-8' : 'lg:col-span-12'} space-y-6 print:border-none print:p-0`}>

              {/* RINGKASAN LAPORAN BULANAN KHUSUS PSIKOLOG (NOMINAL FEE & DAFTAR PASIEN) */}
              {hasPsychologistAccess && (
                <PsychologistMonthlySummaryCard
                  appointmentsList={appointmentsList}
                  activeName={activeName}
                  onOpenMonthlyRekap={() => setShowMonthlyRekap(true)}
                />
              )}

              <div className="bg-white p-5 sm:p-6 rounded-3xl border border-[#EADFD5] shadow-sm">
                
                {/* 1. NAVIGASI TAB UTAMA (GESER HORIZONTAL DI MOBILE + JUMLAH PER TAB + INDIKATOR TEPI) */}
                <div className="relative mb-5 border-b border-[#EADFD5] pb-3.5">
                  <div className="flex items-center gap-2 overflow-x-auto pb-1 pr-8 scroll-smooth">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('all');
                        setSelectedDateFilter('');
                        setDateRangeFilter({ start: '', end: '' });
                      }}
                      className={`shrink-0 whitespace-nowrap min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-2xl font-bold text-sm sm:text-xs transition flex items-center gap-2 border shadow-xs cursor-pointer ${
                        activeTab === 'all'
                          ? 'bg-slate-800 text-white border-slate-800 shadow-sm'
                          : 'bg-white text-gray-700 border-[#EADFD5] hover:border-slate-400 hover:bg-slate-50'
                      }`}
                    >
                      <UserIcon className={`w-4 h-4 ${activeTab === 'all' ? 'text-white' : 'text-slate-600'}`} />
                      <span>Semua Pasien ({tabCounts.all})</span>
                    </button>

                    {LIST_PSIKOLOG.map((p, idx) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setActiveTab(p.id);
                          setSelectedDateFilter('');
                          setDateRangeFilter({ start: '', end: '' });
                        }}
                        className={`shrink-0 whitespace-nowrap min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-2xl font-bold text-sm sm:text-xs transition flex items-center gap-2 border shadow-xs cursor-pointer ${
                          activeTab === p.id
                            ? 'bg-[#701A24] text-white border-[#701A24] shadow-sm'
                            : 'bg-white text-gray-700 border-[#EADFD5] hover:border-[#701A24]/40 hover:bg-[#701A24]/5'
                        }`}
                      >
                        <StethoscopeIcon className={`w-4 h-4 ${activeTab === 'direct' ? 'text-[#701A24]' : activeTab === p.id ? 'text-white' : 'text-[#701A24]'}`} />
                        <span>Psikolog {idx === 0 ? 'A' : 'B'}: {p.shortName} ({tabCounts[p.id] || 0})</span>
                      </button>
                    ))}

                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('direct');
                        setSelectedDateFilter('');
                        setDateRangeFilter({ start: '', end: '' });
                      }}
                      className={`shrink-0 whitespace-nowrap min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-2xl font-bold text-sm sm:text-xs transition flex items-center gap-2 border shadow-xs cursor-pointer ${
                        activeTab === 'direct'
                          ? 'bg-blue-700 text-white border-blue-700 shadow-sm'
                          : 'bg-white text-gray-700 border-[#EADFD5] hover:border-blue-400 hover:bg-blue-50/30'
                      }`}
                    >
                      <SparklesIcon className={`w-4 h-4 ${activeTab === 'direct' ? 'text-white' : 'text-blue-700'}`} />
                      <span>Terapi Langsung ({tabCounts.direct})</span>
                    </button>
                  </div>
                  {/* Indikator tepi kanan bahwa tab bisa digeser horizontal */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute right-0 top-0 bottom-3.5 w-8 bg-gradient-to-l from-white via-white/80 to-transparent lg:hidden"
                  />
                </div>

                {/* 2. BARIS UTAMA: PENCARIAN, TANGGAL, FILTER ADMIN (KHUSUS ROLE ADMIN/MASTER), & TOMBOL FILTER */}
                <div className="sticky top-[64px] z-20 lg:static bg-white/95 backdrop-blur-sm lg:bg-transparent lg:backdrop-blur-none -mx-2 px-2 py-2.5 lg:mx-0 lg:p-0 rounded-2xl mb-3 border-b border-stone-100 lg:border-b-0 print:hidden">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    {/* Kolom Pencarian */}
                    <div className="relative flex-1 min-w-0">
                      <input
                        type="text"
                        placeholder="Cari nama pasien atau kata kunci..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full min-h-[44px] sm:min-h-[38px] pl-10 pr-10 py-2 border border-[#EADFD5] rounded-xl text-sm sm:text-xs outline-none focus:ring-2 focus:ring-[#701A24] focus:border-transparent transition bg-[#FAF8F5]/70"
                      />
                      <span className="absolute left-3.5 top-3 sm:top-2.5 pointer-events-none">
                        <SearchIcon className="w-4 h-4 text-gray-400" />
                      </span>
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          aria-label="Hapus pencarian"
                          className="absolute right-2 top-1.5 sm:top-1 min-w-[32px] min-h-[32px] flex items-center justify-center text-gray-400 hover:text-gray-700 cursor-pointer"
                        >
                          <CloseIcon className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    {/* Baris Kontrol Sekunder di Mobile (Tanggal + Filter Admin + Tombol Filter) */}
                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                      <input
                        type="date"
                        value={selectedDateFilter}
                        onChange={(e) => setSelectedDateFilter(e.target.value)}
                        aria-label="Filter tanggal sesi"
                        title="Filter tanggal sesi spesifik"
                        className="flex-1 sm:flex-none min-h-[44px] sm:min-h-[38px] px-3 py-2 border border-[#EADFD5] rounded-xl text-sm sm:text-xs font-semibold text-gray-700 bg-[#FAF8F5]/70 outline-none focus:ring-2 focus:ring-[#701A24] cursor-pointer"
                      />

                      {(hasMasterAccess || hasAdminAccess) && (
                        <select
                          value={adminHandlerFilter}
                          onChange={(e) => setAdminHandlerFilter(e.target.value)}
                          aria-label="Filter petugas admin"
                          className="flex-1 sm:flex-none min-h-[44px] sm:min-h-[38px] px-3 py-2 border border-[#EADFD5] rounded-xl text-sm sm:text-xs font-semibold text-gray-700 bg-[#FAF8F5]/70 outline-none focus:ring-2 focus:ring-[#701A24] cursor-pointer"
                          title="Filter berdasarkan petugas Handle By Admin"
                        >
                          <option value="all">Semua Admin</option>
                          {ADMIN_HANDLERS.map((h) => (
                            <option key={h} value={h}>
                              {h === 'Suparnoto'
                                ? 'Suparnoto (Aktif Des 2026+)'
                                : h === 'Fauzan'
                                ? 'Fauzan (Arsip Okt–Nov 2026)'
                                : h}
                            </option>
                          ))}
                        </select>
                      )}

                      {(() => {
                        const now = new Date();
                        const hasAdvanced = Boolean(
                          dateRangeFilter.start ||
                          dateRangeFilter.end ||
                          selectedMonthFilter !== now.getMonth() + 1 ||
                          selectedYearFilter !== now.getFullYear()
                        );
                        return (
                          <button
                            type="button"
                            onClick={() => setShowAdvancedFilters((prev) => !prev)}
                            aria-expanded={showAdvancedFilters}
                            className={`min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-xl text-sm sm:text-xs font-semibold border transition flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                              showAdvancedFilters || hasAdvanced
                                ? 'bg-[#701A24] text-white border-[#701A24] shadow-xs'
                                : 'bg-white text-gray-700 border-[#EADFD5] hover:bg-[#FAF8F5] hover:text-[#701A24]'
                            }`}
                          >
                            <FilterIcon className="w-3.5 h-3.5" />
                            <span>Filter</span>
                            {hasAdvanced && (
                              <span className="w-2 h-2 rounded-full bg-amber-300" aria-hidden="true" />
                            )}
                          </button>
                        );
                      })()}
                    </div>
                  </div>
                </div>

                {/* 2b. FILTER LANJUTAN (BULAN, RENTANG TANGGAL, CHIP TANGGAL) — BUKA-TUTUP */}
                {showAdvancedFilters && (
                  <DateFilterPills
                    availableDates={availableDates}
                    selectedDate={selectedDateFilter}
                    onSelectDate={setSelectedDateFilter}
                    startDate={dateRangeFilter.start}
                    endDate={dateRangeFilter.end}
                    onDateRangeChange={setDateRangeFilter}
                    selectedMonth={selectedMonthFilter}
                    onMonthChange={setSelectedMonthFilter}
                    selectedYear={selectedYearFilter}
                    onYearChange={setSelectedYearFilter}
                    availableYears={availableYears}
                    onResetAllDateFilters={() => {
                      const today = new Date();
                      setSelectedDateFilter('');
                      setDateRangeFilter({ start: '', end: '' });
                      setSelectedMonthFilter(today.getMonth() + 1);
                      setSelectedYearFilter(today.getFullYear());
                      setAdminHandlerFilter('all');
                    }}
                    totalItemsCount={filteredAppointments.length}
                  />
                )}

                {/* 3. RINGKASAN JUMLAH DATA HASIL FILTER */}
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4 print:hidden">
                  <span className="text-xs bg-[#701A24]/10 text-[#701A24] font-bold px-3 py-1.5 rounded-full whitespace-nowrap border border-[#701A24]/20">
                    {patientGroups.length} Pasien Terdaftar ({filteredAppointments.length} Total Sesi)
                  </span>
                  {(selectedDateFilter || dateRangeFilter.start || dateRangeFilter.end || (hasMasterAccess || hasAdminAccess ? adminHandlerFilter !== 'all' : false)) && (
                    <button
                      type="button"
                      onClick={() => {
                        const today = new Date();
                        setSelectedDateFilter('');
                        setDateRangeFilter({ start: '', end: '' });
                        setSelectedMonthFilter(today.getMonth() + 1);
                        setSelectedYearFilter(today.getFullYear());
                        setAdminHandlerFilter('all');
                      }}
                      className="text-[11px] font-semibold text-[#701A24] hover:underline cursor-pointer"
                    >
                      Reset filter aktif
                    </button>
                  )}
                </div>

                {/* 4. DAFTAR PASIEN SINGLE ROW ACCORDION */}
                {loadingAppts ? (
                  <div className="text-center py-12 text-gray-400 text-xs flex flex-col items-center justify-center gap-2">
                    <RefreshCwIcon className="w-5 h-5 text-[#701A24] animate-spin" />
                    <p>Memuat daftar pasien...</p>
                  </div>
                ) : patientGroups.length === 0 ? (
                  <div className="text-center py-14 text-gray-500 text-sm sm:text-xs border border-dashed border-[#EADFD5] rounded-2xl p-6 bg-[#FAF8F5]/50">
                    <UserIcon className="w-9 h-9 text-gray-300 mx-auto mb-2.5" />
                    <p className="font-bold text-gray-700 text-sm">
                      {searchQuery
                        ? `Belum ada pasien untuk kata kunci "${searchQuery}"`
                        : 'Belum ada pasien pada filter ini'}
                    </p>
                    <p className="text-sm sm:text-xs text-gray-500 mt-1 max-w-md mx-auto">
                      Coba ubah kata kunci pencarian, pilih bulan atau tanggal lain, atau pindah tab layanan.
                    </p>
                    {(searchQuery || selectedDateFilter || dateRangeFilter.start || dateRangeFilter.end || activeTab !== 'all' || adminHandlerFilter !== 'all') && (
                      <button
                        type="button"
                        onClick={() => {
                          const today = new Date();
                          setSearchQuery('');
                          setActiveTab('all');
                          setSelectedDateFilter('');
                          setDateRangeFilter({ start: '', end: '' });
                          setSelectedMonthFilter(today.getMonth() + 1);
                          setSelectedYearFilter(today.getFullYear());
                          setAdminHandlerFilter('all');
                        }}
                        className="mt-4 min-h-[44px] sm:min-h-[38px] px-4 py-2 bg-white hover:bg-[#FAF8F5] text-[#701A24] border border-[#EADFD5] rounded-xl text-sm sm:text-xs font-bold transition shadow-xs cursor-pointer"
                      >
                        Reset Semua Filter
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    {patientGroups.map((group) => (
                      <PatientAccordionRow
                        key={group.patientKey}
                        patientGroup={group}
                        isExpanded={expandedPatientKeys.has(group.patientKey)}
                        onToggle={() => handleTogglePatientAccordion(group.patientKey)}
                        userRole={activeRole}
                        userName={activeName}
                        hasMasterAccess={hasMasterAccess}
                        hasAdminAccess={hasAdminAccess}
                        hasPsychologistAccess={hasPsychologistAccess}
                        hasTherapistAccess={hasTherapistAccess}
                        matchesTherapistAssignment={matchesTherapistAssignment}
                        isSimulatingRole={isRealMaster && !!simulationPersona}
                        isRealMaster={isRealMaster}
                        onOpenMedicalModal={handleOpenMedicalModal}
                        onOpenTherapyModal={handleOpenTherapyModal}
                        onOpenEditModal={handleOpenEditModal}
                        onOpenReceiptModal={handleOpenReceiptModal}
                        onDeleteSession={handleDeleteSession}
                        onQuickAddSession={handleQuickAddSession}
                        onTherapistAddSession={handleTherapistAddSession}
                        onTherapistEditSchedule={handleTherapistEditSchedule}
                        onToggleStatus={handleMarkAsPaid}
                        intakeData={canViewIntakeAndHpp ? (patientIntakesMap[group.patientKey] || null) : null}
                        onIntakeSaved={handleIntakeSaved}
                        currentUserId={session?.user?.id || null}
                        patientBlocks={therapyBlocksMap[group.patientKey] || []}
                        onStartNewBlock={handleOpenStartNewBlock}
                      />
                    ))}
                  </div>
                )}

              </div>

            </div>

          </div>

        </main>

        {/* ============================================================ */}
        {/* MODALS SECTION */}
        {/* ============================================================ */}

        {/* MODAL 1: REKAM MEDIS & DIAGNOSA (PSIKOLOG) */}
        {showMedicalModal && selectedAppt && (
          <MedicalRecordModal
            appointment={selectedAppt}
            allPatientSessions={appointmentsList.filter(
              (a) => (a.patient_name || '').trim().toLowerCase() === (selectedAppt.patient_name || '').trim().toLowerCase()
            )}
            activeTherapistList={activeTherapistList}
            onClose={() => setShowMedicalModal(false)}
            onSaveRecord={handleSavePsychologistRecord}
          />
        )}

        {/* MODAL 2: PROGRESS TERAPI (TERAPIS) */}
        {showTherapyModal && selectedAppt && (
          <TherapyProgressModal
            appointment={selectedAppt}
            allPatientSessions={appointmentsList.filter(
              (a) => (a.patient_name || '').trim().toLowerCase() === (selectedAppt.patient_name || '').trim().toLowerCase()
            )}
            userName={activeName}
            onClose={() => setShowTherapyModal(false)}
            onSaveProgress={handleSaveTherapyProgress}
          />
        )}

        {/* MODAL 3: NOTA & INVOICE PEMBAYARAN */}
        {showReceiptModal && selectedAppt && (
          <ReceiptModal
            appointment={selectedAppt}
            receiptType={receiptType}
            onClose={() => setShowReceiptModal(false)}
            onMarkAsPaid={handleMarkAsPaid}
          />
        )}

        {/* MODAL 4: EDIT DETAIL PENDAFTARAN (ADMIN) */}
        {showEditModal && selectedAppt && (
          <EditAppointmentModal
            appointment={selectedAppt}
            activeTherapistList={activeTherapistList}
            isTherapist={hasTherapistAccess && !hasAdminAccess}
            onClose={() => setShowEditModal(false)}
            onSave={handleSaveEditAppointment}
          />
        )}

        {/* MODAL 5: TAMBAH SESI TERAPI MANDIRI (TERAPIS) */}
        {showTherapistSessionForm && therapistSessionData.patientGroup && (
          <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl border border-[#EADFD5] w-full max-w-md p-6 space-y-4 animate-fade-up">
              <div className="flex items-center justify-between pb-3 border-b border-[#EADFD5]">
                <h3 className="font-serif font-bold text-base text-[#701A24]">
                  + Tambah Sesi Terapi Mandiri
                </h3>
                <button
                  type="button"
                  onClick={() => setShowTherapistSessionForm(false)}
                  className="text-gray-400 hover:text-gray-700 text-xs font-semibold px-2 py-1 rounded-lg hover:bg-gray-100 transition"
                >
                  ✕ Tutup
                </button>
              </div>

              <div className="bg-blue-50 border border-blue-200 rounded-xl p-3.5 text-xs text-blue-900">
                <p className="font-bold text-sm text-blue-950">
                  Pasien: {therapistSessionData.patientGroup.patientName}
                </p>
                <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-blue-800">
                  <span className="font-semibold px-2 py-0.5 rounded-full bg-blue-100">
                    Sesi Ke-{therapistSessionData.patientGroup.totalSessions + 1}
                  </span>
                  <span>•</span>
                  <span>Terapis PJ: <strong>{activeName}</strong></span>
                </div>
              </div>

              <div className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Tanggal Sesi Terapi
                  </label>
                  <input
                    type="date"
                    required
                    value={therapistSessionData.bookingDate}
                    onChange={(e) =>
                      setTherapistSessionData((prev) => ({ ...prev, bookingDate: e.target.value }))
                    }
                    className="w-full px-3.5 py-2 border border-gray-300 rounded-xl text-xs outline-none focus:ring-2 focus:ring-blue-600 bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Jam Sesi (WIB)
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: 09:00 WIB atau 14:00 WIB"
                    value={therapistSessionData.bookingTime}
                    onChange={(e) =>
                      setTherapistSessionData((prev) => ({ ...prev, bookingTime: e.target.value }))
                    }
                    className="w-full px-3.5 py-2 border border-gray-300 rounded-xl text-xs outline-none focus:ring-2 focus:ring-blue-600 bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Layanan Terapi
                  </label>
                  <select
                    value={therapistSessionData.serviceType}
                    onChange={(e) =>
                      setTherapistSessionData((prev) => ({ ...prev, serviceType: e.target.value }))
                    }
                    className="w-full px-3.5 py-2 border border-gray-300 rounded-xl text-xs outline-none focus:ring-2 focus:ring-blue-600 bg-white font-medium"
                  >
                    <option value="Terapi Anak Spesial">Terapi Anak Spesial (Rp 150.000/sesi)</option>
                    <option value="Kelas Anak Usia Dini (Pra-Literasi)">Kelas Anak Usia Dini / Pra-Literasi (Rp 500.000/blok)</option>
                    <option value="Bimbingan Belajar Intensif SD">Bimbingan Belajar Intensif SD (Rp 600.000/8 pertemuan)</option>
                    <option value="Shadow Teacher">Shadow Teacher (Sesuai Kebutuhan)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Catatan Rencana Sesi (Opsional)
                  </label>
                  <textarea
                    placeholder="Contoh: Fokus stimulasi konsentrasi dan sensori motorik..."
                    rows={2}
                    value={therapistSessionData.notes}
                    onChange={(e) =>
                      setTherapistSessionData((prev) => ({ ...prev, notes: e.target.value }))
                    }
                    className="w-full px-3.5 py-2 border border-gray-300 rounded-xl text-xs outline-none focus:ring-2 focus:ring-blue-600 resize-none bg-white"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-[#EADFD5]">
                <button
                  type="button"
                  onClick={() => setShowTherapistSessionForm(false)}
                  className="flex-1 py-2.5 border border-gray-300 rounded-xl text-xs font-semibold text-gray-700 hover:bg-gray-100 transition"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleSubmitTherapistSession}
                  disabled={savingTherapistSession}
                  className="flex-1 py-2.5 bg-blue-700 hover:bg-blue-800 text-white rounded-xl text-xs font-bold transition shadow-md disabled:opacity-50"
                >
                  {savingTherapistSession ? 'Menyimpan...' : 'Simpan Sesi Terapi'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MODAL 6: EDIT JADWAL SESI TERAPIS MANDIRI */}
        {showTherapistEditModal && therapistEditTarget && (
          <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl border border-[#EADFD5] w-full max-w-sm p-6 space-y-4 animate-fade-up">
              <div className="flex items-center justify-between pb-3 border-b border-[#EADFD5]">
                <h3 className="font-serif font-bold text-base text-[#701A24]">
                  Penyesuaian Jadwal Terapi
                </h3>
                <button
                  type="button"
                  onClick={() => setShowTherapistEditModal(false)}
                  className="text-gray-400 hover:text-gray-700 text-xs font-semibold px-2 py-1 rounded-lg hover:bg-gray-100 transition"
                >
                  ✕ Tutup
                </button>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-800">
                <p className="font-bold text-slate-900">{therapistEditTarget.patient_name}</p>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Kunjungan Ke-{therapistEditTarget.visit_number} • {therapistEditTarget.service_type || therapistEditTarget.category}
                </p>
                <p className="text-[10px] text-blue-700 font-semibold mt-1">
                  🔒 Batasan Akses: Hanya tanggal, jam, dan layanan terapi anak yang dapat disesuaikan oleh Terapis.
                </p>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Tanggal Sesi Baru
                  </label>
                  <input
                    type="date"
                    required
                    value={therapistScheduleDate}
                    onChange={(e) => setTherapistScheduleDate(e.target.value)}
                    className="w-full px-3.5 py-2 border border-gray-300 rounded-xl text-xs outline-none focus:ring-2 focus:ring-blue-600 bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Jam Sesi Baru (WIB)
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: 10:00 WIB"
                    value={therapistScheduleTime}
                    onChange={(e) => setTherapistScheduleTime(e.target.value)}
                    className="w-full px-3.5 py-2 border border-gray-300 rounded-xl text-xs outline-none focus:ring-2 focus:ring-blue-600 bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Layanan Terapi Anak
                  </label>
                  <select
                    value={therapistScheduleService}
                    onChange={(e) => setTherapistScheduleService(e.target.value)}
                    className="w-full px-3.5 py-2 border border-gray-300 rounded-xl text-xs outline-none focus:ring-2 focus:ring-blue-600 bg-white font-medium"
                  >
                    <option value="Terapi Anak Spesial">Terapi Anak Spesial (Rp 150.000/sesi)</option>
                    <option value="Kelas Anak Usia Dini (Pra-Literasi)">Kelas Anak Usia Dini / Pra-Literasi (Rp 500.000/blok)</option>
                    <option value="Bimbingan Belajar Intensif SD">Bimbingan Belajar Intensif SD (Rp 600.000/8 pertemuan)</option>
                    <option value="Shadow Teacher">Shadow Teacher (Sesuai Kebutuhan)</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-[#EADFD5]">
                <button
                  type="button"
                  onClick={() => setShowTherapistEditModal(false)}
                  className="flex-1 py-2.5 border border-gray-300 rounded-xl text-xs font-semibold text-gray-700 hover:bg-gray-100 transition"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleSubmitTherapistSchedule}
                  disabled={savingTherapistSession}
                  className="flex-1 py-2.5 bg-[#701A24] hover:bg-[#54121B] text-white rounded-xl text-xs font-bold transition shadow-md disabled:opacity-50"
                >
                  {savingTherapistSession ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MODAL 6: LAPORAN SHIFT ADMIN (CHECK-IN / HANDOVER & REVIEW MASTER) */}
        {showShiftReport && (hasAdminAccess || hasMasterAccess) && (
          <AdminShiftReport
            userName={activeName}
            userRole={activeRole}
            hasMasterAccess={hasMasterAccess}
            appointmentsList={appointmentsList}
            onClose={() => setShowShiftReport(false)}
          />
        )}

        {/* MODAL 7: REKAP PASIEN BULANAN & NATIVE EXCEL (.XLSX) (MASTER & PSIKOLOG ONLY) */}
        {showMonthlyRekap && (hasMasterAccess || hasPsychologistAccess) && (
          <MonthlyRekapModal
            appointmentsList={appointmentsList}
            userRole={activeRole}
            userName={activeName}
            hasMasterAccess={hasMasterAccess}
            hasAdminAccess={hasAdminAccess}
            hasPsychologistAccess={hasPsychologistAccess}
            hasTherapistAccess={hasTherapistAccess}
            activeName={activeName}
            matchesTherapistAssignment={matchesTherapistAssignment}
            onClose={() => setShowMonthlyRekap(false)}
          />
        )}

        {/* TOMBOL MELAYANG "+ PASIEN BARU" & BOTTOM SHEET FORM KHUSUS MOBILE (ADMIN & MASTER) */}
        {hasAdminAccess && (
          <>
            <button
              type="button"
              onClick={() => setMobileFormOpen(true)}
              className="fixed bottom-5 right-5 z-40 lg:hidden px-5 py-3.5 bg-[#701A24] hover:bg-[#581524] text-white font-bold text-xs rounded-full shadow-xl flex items-center gap-2 active:scale-95 transition print:hidden cursor-pointer"
            >
              <PlusIcon className="w-4 h-4" />
              <span>Pasien Baru</span>
            </button>

            {mobileFormOpen && (
              <div
                className="fixed inset-0 z-50 lg:hidden flex items-end sm:items-center justify-center bg-stone-900/50 backdrop-blur-xs print:hidden"
                onClick={(e) => {
                  if (e.target === e.currentTarget) setMobileFormOpen(false);
                }}
              >
                <div className="w-full sm:max-w-lg max-h-[92vh] bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-y-auto animate-fade-up">
                  <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-sm border-b border-[#EADFD5] px-4 py-3 flex items-center justify-between">
                    <span className="font-serif font-bold text-sm text-[#701A24]">
                      Pendaftaran Pasien Baru
                    </span>
                    <button
                      type="button"
                      onClick={() => setMobileFormOpen(false)}
                      aria-label="Tutup form"
                      className="px-3 py-1.5 rounded-xl border border-[#EADFD5] bg-[#FAF8F5] text-xs font-semibold text-gray-700 hover:text-[#701A24] flex items-center gap-1 cursor-pointer"
                    >
                      <CloseIcon className="w-3.5 h-3.5" />
                      <span>Tutup</span>
                    </button>
                  </div>
                  <PatientForm
                    formData={formData}
                    setFormData={setFormData}
                    onSubmit={handleRegisterPatient}
                    submitting={submitting}
                    bookingMsg={bookingMsg}
                    activeTherapistList={activeTherapistList}
                    isMobileSheet
                  />
                </div>
              </div>
            )}
          </>
        )}

        {/* MODAL MULAI BLOK BARU DIRECT TERAPIS (BLOK 2, BLOK 3, DST.) */}
        {startBlockModal.open && startBlockModal.patientGroup && (
          <StartNewBlockModal
            patientGroup={startBlockModal.patientGroup}
            previousBlock={startBlockModal.previousBlock}
            nextBlockNumber={startBlockModal.nextBlockNumber}
            activeTherapistList={activeTherapistList}
            hasAdminAccess={hasAdminAccess}
            saving={savingNewBlock}
            errorMsg={startBlockError}
            onClose={() => {
              if (!savingNewBlock) {
                setStartBlockModal({ open: false, patientGroup: null, previousBlock: null, nextBlockNumber: 2 });
                setStartBlockError('');
              }
            }}
            onConfirm={handleConfirmStartNewBlock}
          />
        )}

        {/* TOAST KONFIRMASI SETELAH SIMPAN */}
        {toastMessage && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-20 lg:bottom-6 right-4 sm:right-6 z-50 max-w-sm bg-emerald-700 text-white px-4 py-3 rounded-2xl shadow-xl border border-emerald-500/40 flex items-center gap-2.5 text-sm font-semibold animate-fade-up print:hidden"
          >
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-300 shrink-0" aria-hidden="true" />
            <span className="flex-1">{toastMessage}</span>
            <button
              type="button"
              onClick={() => setToastMessage('')}
              aria-label="Tutup notifikasi"
              className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg hover:bg-emerald-600 transition cursor-pointer"
            >
              <CloseIcon className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* PWA INSTALL PROMPT */}
        <InstallPrompt />

      </div>
    );
  }

  // ============================================================
  // 15. TAMPILAN HALAMAN LOGIN TIM RAHASIA (/login ATAU /admin)
  // ============================================================
  if (!session && isSecretLoginRoute) {
    return (
      <div className="min-h-screen bg-[#FAF8F5] text-[#1E293B] flex flex-col items-center justify-center p-4 font-sans selection:bg-[#701A24]/20 selection:text-[#701A24] relative overflow-hidden">
        {/* Ornamen latar belakang blur elegan */}
        <div className="absolute -top-32 -right-32 w-80 h-80 rounded-full bg-[#701A24]/5 blur-3xl pointer-events-none"></div>
        <div className="absolute -bottom-32 -left-32 w-80 h-80 rounded-full bg-[#701A24]/5 blur-3xl pointer-events-none"></div>

        <div className="max-w-md w-full bg-white rounded-3xl p-6 sm:p-8 shadow-2xl border border-[#EADFD5] relative z-10 animate-fade-up">
          {/* Logo & Judul Akses Tim Rahasia */}
          <div className="text-center mb-5">
            <div className="inline-block p-2 bg-[#701A24]/5 rounded-2xl border border-[#701A24]/15 mb-2.5 shadow-2xs">
              <img
                src="/logo.png"
                alt="Logo Benang Merah"
                className="w-12 h-12 object-contain mx-auto"
                onError={(e) => {
                  e.target.onerror = null;
                  e.target.src = '/logo.jpeg';
                }}
              />
            </div>
            <h2 className="font-serif text-2xl font-bold text-[#701A24] tracking-tight">
              Portal Tim Internal
            </h2>
            <p className="text-xs text-gray-500 mt-1 font-light">
              Klinik Psikologi & Layanan Terpadu Benang Merah
            </p>
          </div>

          {/* Form Login 4 Role */}
          <Auth onLoginSuccess={() => navigateTo('/admin')} />

          {/* Tombol Kembali ke Halaman Publik */}
          <div className="mt-5 pt-4 border-t border-[#EADFD5] text-center">
            <button
              type="button"
              onClick={() => navigateTo('/')}
              className="text-xs text-gray-500 hover:text-[#701A24] font-medium transition inline-flex items-center gap-1.5"
            >
              <span>← Kembali ke Halaman Publik</span>
            </button>
          </div>
        </div>

        <InstallPrompt />
      </div>
    );
  }

  // ============================================================
  // 16. TAMPILAN HALAMAN PUBLIK MURNI (BEBAS TOMBOL LOGIN TIM)
  // ============================================================
  return (
    <>
      <PublicLanding />
      <InstallPrompt />
    </>
  );
}
