import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { PATIENT_SOURCE_OPTIONS, LIST_PSIKOLOG } from '../lib/constants';
import { EditIcon, CheckIcon, CloseIcon, UserIcon } from './icons';

function getSourceLabel(channel, otherText) {
  if (!channel) return 'Belum diisi';
  const found = PATIENT_SOURCE_OPTIONS.find((opt) => opt.value === channel);
  if (!found) return channel;
  if (channel === 'lainnya' && otherText) {
    return `${found.label} (${otherText})`;
  }
  return found.label;
}

export default function PatientIntakeSection({
  patientKey,
  patientName,
  intakeData = null,
  canView = false,
  canInsert = false,
  canEdit = false,
  currentUserId = null,
  onSaved
}) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const [sourceChannel, setSourceChannel] = useState(intakeData?.source_channel || '');
  const [sourceOther, setSourceOther] = useState(intakeData?.source_other || '');
  const [isReturning, setIsReturning] = useState(
    intakeData?.is_returning_patient === true
      ? 'yes'
      : intakeData?.is_returning_patient === false
      ? 'no'
      : ''
  );
  const [previousPsychologist, setPreviousPsychologist] = useState(
    intakeData?.previous_psychologist || LIST_PSIKOLOG[0]?.label || ''
  );

  useEffect(() => {
    setSourceChannel(intakeData?.source_channel || '');
    setSourceOther(intakeData?.source_other || '');
    setIsReturning(
      intakeData?.is_returning_patient === true
        ? 'yes'
        : intakeData?.is_returning_patient === false
        ? 'no'
        : ''
    );
    setPreviousPsychologist(intakeData?.previous_psychologist || LIST_PSIKOLOG[0]?.label || '');
  }, [intakeData]);

  // Strict UI guard (database RLS tetap menjadi pengaman utama)
  if (!canView) return null;

  const canModify = intakeData ? canEdit : canInsert;

  const handleSave = async () => {
    setSaving(true);
    setFeedback({ type: '', text: '' });

    const payload = {
      patient_key: patientKey,
      patient_name: patientName,
      source_channel: sourceChannel || null,
      source_other: sourceChannel === 'lainnya' ? (sourceOther.trim() || null) : null,
      is_returning_patient: isReturning === 'yes' ? true : isReturning === 'no' ? false : null,
      previous_psychologist: isReturning === 'yes' ? (previousPsychologist || null) : null,
      updated_by: currentUserId || null
    };

    try {
      let savedRow = null;
      if (intakeData) {
        // UPDATE hanya diizinkan untuk Admin/Master sesuai RLS
        const { data, error } = await supabase
          .from('patient_intake')
          .update({
            patient_name: payload.patient_name,
            source_channel: payload.source_channel,
            source_other: payload.source_other,
            is_returning_patient: payload.is_returning_patient,
            previous_psychologist: payload.previous_psychologist,
            updated_by: payload.updated_by
          })
          .eq('patient_key', patientKey)
          .select()
          .single();
        if (error) throw error;
        savedRow = data;
      } else {
        // INSERT diizinkan untuk Admin, Master, dan Psikolog
        const { data, error } = await supabase
          .from('patient_intake')
          .insert([payload])
          .select()
          .single();
        if (error) throw error;
        savedRow = data;
      }

      if (onSaved && savedRow) {
        onSaved(patientKey, savedRow);
      }
      setEditing(false);
      setFeedback({ type: 'success', text: 'Informasi asal pasien berhasil disimpan.' });
    } catch (err) {
      const msg = String(err?.message || '');
      if (msg.toLowerCase().includes('row-level security') || err?.code === '42501') {
        setFeedback({ type: 'error', text: 'Akses ditolak. Anda tidak memiliki izin untuk menyimpan perubahan ini.' });
      } else if (msg.toLowerCase().includes('relation') && msg.toLowerCase().includes('does not exist')) {
        setFeedback({ type: 'error', text: 'Tabel patient_intake belum tersedia. Pastikan migrasi SQL Fase 1 sudah dijalankan.' });
      } else if (err?.code === '23505') {
        setFeedback({ type: 'error', text: 'Data pasien ini sudah tercatat. Hanya Admin/Master yang dapat memperbarui.' });
      } else {
        setFeedback({ type: 'error', text: 'Gagal menyimpan informasi pasien. Silakan coba lagi.' });
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-[#EADFD5] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="w-7 h-7 rounded-lg bg-[#701A24]/10 text-[#701A24] flex items-center justify-center shrink-0">
            <UserIcon className="w-3.5 h-3.5" />
          </span>
          <div>
            <h6 className="font-bold text-xs text-[#701A24] uppercase tracking-wider">
              Info Tambahan Pasien
            </h6>
            <p className="text-[11px] text-gray-500">
              Sumber informasi &amp; riwayat kunjungan sebelumnya
            </p>
          </div>
        </div>

        {canModify && !editing && (
          <button
            type="button"
            onClick={() => {
              setFeedback({ type: '', text: '' });
              setEditing(true);
            }}
            className="min-h-[40px] sm:min-h-[32px] px-3 py-1.5 rounded-xl border border-[#EADFD5] bg-[#FAF8F5] hover:bg-[#701A24] text-[#701A24] hover:text-white text-sm sm:text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer"
          >
            <EditIcon className="w-3.5 h-3.5" />
            <span>{intakeData ? 'Ubah' : 'Isi Info'}</span>
          </button>
        )}
      </div>

      {feedback.text && (
        <div
          className={`px-3 py-2 rounded-xl text-xs font-medium border ${
            feedback.type === 'error'
              ? 'bg-red-50 text-red-700 border-red-200'
              : 'bg-emerald-50 text-emerald-700 border-emerald-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {!editing ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm sm:text-xs">
          <div className="p-2.5 rounded-xl bg-[#FAF8F5] border border-[#EADFD5]/70">
            <p className="text-[11px] text-gray-500 font-medium">Tahu Benang Merah dari mana</p>
            <p className="font-semibold text-gray-800 mt-0.5">
              {getSourceLabel(intakeData?.source_channel, intakeData?.source_other)}
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-[#FAF8F5] border border-[#EADFD5]/70">
            <p className="text-[11px] text-gray-500 font-medium">Pasien lama?</p>
            <p className="font-semibold text-gray-800 mt-0.5">
              {intakeData?.is_returning_patient === true
                ? 'Ya'
                : intakeData?.is_returning_patient === false
                ? 'Tidak'
                : 'Belum diisi'}
              {intakeData?.is_returning_patient === true && intakeData?.previous_psychologist && (
                <span className="block text-[11px] font-normal text-gray-600 mt-0.5">
                  Psikolog sebelumnya: <strong>{intakeData.previous_psychologist}</strong>
                </span>
              )}
            </p>
          </div>
          {intakeData && !canEdit && (
            <p className="sm:col-span-2 text-[11px] text-gray-500 italic">
              Data sudah tersimpan. Hanya Admin/Master yang dapat mengubah informasi ini.
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-3 text-sm sm:text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-gray-700 mb-1">
                Tahu Benang Merah dari mana
              </label>
              <select
                value={sourceChannel}
                onChange={(e) => setSourceChannel(e.target.value)}
                className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 border border-gray-200 rounded-lg bg-white outline-none focus:ring-2 focus:ring-[#701A24]"
              >
                <option value="">-- Pilih sumber (opsional) --</option>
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
                  onChange={(e) => setSourceOther(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 border border-gray-200 rounded-lg bg-white outline-none focus:ring-2 focus:ring-[#701A24]"
                />
              </div>
            )}

            <div>
              <label className="block font-medium text-gray-700 mb-1">
                Pasien lama?
              </label>
              <select
                value={isReturning}
                onChange={(e) => setIsReturning(e.target.value)}
                className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 border border-gray-200 rounded-lg bg-white outline-none focus:ring-2 focus:ring-[#701A24]"
              >
                <option value="">-- Belum dipilih --</option>
                <option value="no">Tidak (Pasien Baru)</option>
                <option value="yes">Ya (Pasien Lama)</option>
              </select>
            </div>

            {isReturning === 'yes' && (
              <div>
                <label className="block font-medium text-gray-700 mb-1">
                  Psikolog sebelumnya
                </label>
                <select
                  value={previousPsychologist}
                  onChange={(e) => setPreviousPsychologist(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 border border-gray-200 rounded-lg bg-white outline-none focus:ring-2 focus:ring-[#701A24]"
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

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="min-h-[44px] sm:min-h-[36px] px-4 py-2 bg-[#701A24] hover:bg-[#581524] text-white font-semibold rounded-xl transition flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <CheckIcon className="w-4 h-4" />
              <span>{saving ? 'Menyimpan...' : 'Simpan Info'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEditing(false);
                setFeedback({ type: '', text: '' });
                setSourceChannel(intakeData?.source_channel || '');
                setSourceOther(intakeData?.source_other || '');
                setIsReturning(
                  intakeData?.is_returning_patient === true
                    ? 'yes'
                    : intakeData?.is_returning_patient === false
                    ? 'no'
                    : ''
                );
                setPreviousPsychologist(intakeData?.previous_psychologist || LIST_PSIKOLOG[0]?.label || '');
              }}
              className="min-h-[44px] sm:min-h-[36px] px-4 py-2 bg-white hover:bg-gray-50 text-gray-700 border border-[#EADFD5] font-semibold rounded-xl transition flex items-center gap-1.5 cursor-pointer"
            >
              <CloseIcon className="w-4 h-4" />
              <span>Batal</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
