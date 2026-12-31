import { THERAPIST_INCENTIVE_SESSION_THRESHOLD } from './constants';
import { parseAppointmentNotes } from './helpers';

/**
 * Cek apakah pasien/sesi termasuk layanan Direct Terapis.
 */
export function isDirectTherapistSession(session) {
  return (session?.doctor_name || '') === 'Layanan Langsung Terapis';
}

/**
 * Membangun ringkasan riwayat blok untuk seorang pasien Direct Terapis.
 * Mendukung data lama (tanpa tabel therapy_blocks / block_id) sebagai Blok 1 implisit.
 *
 * @param {Array} sessions - Semua sesi milik pasien ini
 * @param {Array} dbBlocks - Baris public.therapy_blocks milik patient_key pasien ini
 * @returns {{
 *   isDirectPatient: boolean,
 *   blocks: Array<{
 *     id: string|null,
 *     blockNumber: number,
 *     targetSessions: number,
 *     completedSessions: number,
 *     status: 'active'|'completed',
 *     isLegacyImplicit: boolean,
 *     serviceType: string,
 *     assignedTherapist: string,
 *     paymentScheme: 'start'|'end',
 *     blockPrice: number,
 *     adminFee: number,
 *     sessions: Array
 *   }>,
 *   currentBlock: object|null,
 *   canStartNextBlock: boolean,
 *   nextBlockNumber: number,
 *   sessionBlockMetaById: Record<string, { blockNumber: number, sessionInBlock: number, targetSessions: number }>
 * }}
 */
export function computePatientBlockSummary(sessions = [], dbBlocks = []) {
  const directSessions = (sessions || []).filter(isDirectTherapistSession);
  const isDirectPatient = directSessions.length > 0 || (dbBlocks || []).length > 0;

  if (!isDirectPatient) {
    return {
      isDirectPatient: false,
      blocks: [],
      currentBlock: null,
      canStartNextBlock: false,
      nextBlockNumber: 1,
      sessionBlockMetaById: {}
    };
  }

  const sortedBlocks = [...(dbBlocks || [])].sort(
    (a, b) => Number(a.block_number || 0) - Number(b.block_number || 0)
  );

  const blocksMap = new Map();

  // Masukkan blok resmi dari DB
  sortedBlocks.forEach((b) => {
    const bNum = Number(b.block_number) || 1;
    blocksMap.set(bNum, {
      id: b.id,
      blockNumber: bNum,
      targetSessions: Number(b.target_sessions) || THERAPIST_INCENTIVE_SESSION_THRESHOLD,
      completedSessions: 0,
      status: b.status === 'completed' ? 'completed' : 'active',
      isLegacyImplicit: false,
      serviceType: b.service_type || 'Terapi Anak Spesial',
      assignedTherapist: b.assigned_terapis || '',
      paymentScheme: b.payment_scheme === 'end' ? 'end' : 'start',
      blockPrice: Number(b.block_price || 0),
      adminFee: Number(b.admin_fee || 0),
      startedAt: b.started_at || null,
      completedAt: b.completed_at || null,
      sessions: []
    });
  });

  // Distribusikan sesi Direct Terapis ke blok masing-masing
  const idToBlockNum = new Map();
  sortedBlocks.forEach((b) => idToBlockNum.set(b.id, Number(b.block_number) || 1));

  directSessions.forEach((s) => {
    let bNum = null;
    if (s.block_id && idToBlockNum.has(s.block_id)) {
      bNum = idToBlockNum.get(s.block_id);
    } else if (s.block_number) {
      bNum = Number(s.block_number);
    } else {
      // Data lama (belum ada block_id / block_number) -> masuk Blok 1 implisit
      bNum = 1;
    }

    if (!blocksMap.has(bNum)) {
      const meta = parseAppointmentNotes(s.notes, s.booking_date);
      blocksMap.set(bNum, {
        id: null,
        blockNumber: bNum,
        targetSessions: THERAPIST_INCENTIVE_SESSION_THRESHOLD,
        completedSessions: 0,
        status: 'active',
        isLegacyImplicit: true,
        serviceType: s.service_type || s.category || 'Terapi Anak Spesial',
        assignedTherapist: s.assigned_terapis || '',
        paymentScheme: meta.blockPaymentScheme === 'end' ? 'end' : 'start',
        blockPrice: Number(s.price || 0),
        adminFee: Number(s.admin_fee || 0),
        startedAt: s.booking_date || null,
        completedAt: null,
        sessions: []
      });
    }

    blocksMap.get(bNum).sessions.push(s);
  });

  const blocks = Array.from(blocksMap.values()).sort((a, b) => a.blockNumber - b.blockNumber);
  const sessionBlockMetaById = {};

  blocks.forEach((block) => {
    // Urutkan sesi di dalam blok
    block.sessions.sort((a, b) => {
      const sa = Number(a.session_in_block || 0);
      const sb = Number(b.session_in_block || 0);
      if (sa && sb && sa !== sb) return sa - sb;
      const va = Number(a.visit_number || 0);
      const vb = Number(b.visit_number || 0);
      if (va !== vb) return va - vb;
      return (a.booking_date || '').localeCompare(b.booking_date || '');
    });

    block.completedSessions = block.sessions.length;
    if (block.completedSessions >= block.targetSessions) {
      block.status = 'completed';
    }

    block.sessions.forEach((s, idx) => {
      const sessionInBlock = Number(s.session_in_block) || idx + 1;
      if (s.id) {
        sessionBlockMetaById[s.id] = {
          blockNumber: block.blockNumber,
          sessionInBlock,
          targetSessions: block.targetSessions
        };
      }
    });
  });

  const currentBlock = blocks.length > 0 ? blocks[blocks.length - 1] : null;
  const canStartNextBlock = Boolean(
    currentBlock &&
    currentBlock.completedSessions >= currentBlock.targetSessions
  );
  const nextBlockNumber = currentBlock ? currentBlock.blockNumber + 1 : 1;

  return {
    isDirectPatient: true,
    blocks,
    currentBlock,
    canStartNextBlock,
    nextBlockNumber,
    sessionBlockMetaById
  };
}
