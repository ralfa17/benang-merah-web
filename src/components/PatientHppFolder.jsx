import React, { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase';
import {
  FileTextIcon,
  DownloadIcon,
  TrashIcon,
  EditIcon,
  CheckIcon,
  CloseIcon,
  RefreshCwIcon
} from './icons';

const BUCKET_NAME = 'hpp-documents';
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
const SIGNED_URL_TTL_SECONDS = 60; // Signed URL berumur pendek (60 detik)

const ALLOWED_EXTENSIONS = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png'
};

const ALLOWED_MIME_TYPES = new Set(Object.values(ALLOWED_EXTENSIONS));

function generateUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Fallback RFC4122 v4 untuk browser lama
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function formatFileSize(bytes) {
  const num = Number(bytes) || 0;
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

function formatUploadDate(isoStr) {
  if (!isoStr) return '-';
  try {
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return '-';
    return d.toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return '-';
  }
}

function mapHppError(err, fallbackText = 'Terjadi kesalahan saat memproses dokumen HPP.') {
  const msg = String(err?.message || '').toLowerCase();
  const status = Number(err?.statusCode || err?.status || 0);
  const code = String(err?.code || '');

  if (msg.includes('row-level security') || code === '42501' || status === 403 || msg.includes('unauthorized') || msg.includes('forbidden')) {
    return 'Akses ditolak. Anda tidak memiliki izin untuk tindakan ini.';
  }
  if (msg.includes('bucket not found')) {
    return 'Folder penyimpanan (bucket hpp-documents) belum tersedia. Pastikan migrasi SQL Fase 1 sudah dijalankan.';
  }
  if (msg.includes('relation') && msg.includes('does not exist')) {
    return 'Tabel hpp_documents belum tersedia. Pastikan migrasi SQL Fase 1 sudah dijalankan.';
  }
  if (msg.includes('quota') || msg.includes('storage limit') || msg.includes('exceeded') || msg.includes('full') || status === 507) {
    return 'Penyimpanan Supabase penuh atau melebihi kuota (paket gratis 1 GB). Hapus file lama yang tidak diperlukan atau tingkatkan paket.';
  }
  if (msg.includes('payload too large') || status === 413 || msg.includes('file size')) {
    return 'Ukuran file melebihi batas maksimal 10 MB.';
  }
  if (msg.includes('mime') || msg.includes('invalid file type')) {
    return 'Tipe file tidak didukung. Gunakan PDF, DOCX, JPG, atau PNG.';
  }
  if (msg.includes('failed to fetch') || msg.includes('network')) {
    return 'Koneksi internet bermasalah. Silakan periksa jaringan lalu coba lagi.';
  }
  return fallbackText;
}

export default function PatientHppFolder({
  patientKey,
  patientName,
  canView = false,
  canUpload = false,
  canManage = false, // Edit & Hapus: khusus Admin & Master
  currentUserId = null,
  currentUserName = ''
}) {
  const [docs, setDocs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [editingName, setEditingName] = useState('');
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const fileInputRef = useRef(null);

  const fetchDocuments = useCallback(async () => {
    if (!canView || !patientKey) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('hpp_documents')
        .select('id, patient_key, storage_path, original_filename, mime_type, file_size, uploaded_by_name, created_at')
        .eq('patient_key', patientKey)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setDocs(data || []);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: mapHppError(err, 'Gagal memuat daftar dokumen HPP.')
      });
    } finally {
      setLoading(false);
    }
  }, [canView, patientKey]);

  useEffect(() => {
    if (canView && patientKey) {
      fetchDocuments();
    }
  }, [canView, patientKey, fetchDocuments]);

  // Strict UI guard (database RLS & Storage policy tetap menjadi pengaman utama)
  if (!canView) return null;

  const handleFileSelected = async (e) => {
    const file = e.target.files?.[0];
    // Reset value supaya file yang sama bisa dipilih ulang jika sebelumnya gagal
    if (e.target) e.target.value = '';
    if (!file || !canUpload) return;

    setFeedback({ type: '', text: '' });

    // Validasi ekstensi & MIME di klien
    const rawName = String(file.name || '').trim();
    const dotIdx = rawName.lastIndexOf('.');
    const ext = dotIdx >= 0 ? rawName.slice(dotIdx + 1).toLowerCase() : '';
    const mappedMime = ALLOWED_EXTENSIONS[ext];
    const effectiveMime = ALLOWED_MIME_TYPES.has(file.type) ? file.type : mappedMime;

    if (!mappedMime || !effectiveMime) {
      setFeedback({
        type: 'error',
        text: 'Tipe file tidak didukung. Pilih file PDF, DOCX, JPG, atau PNG.'
      });
      return;
    }

    if (file.size <= 0) {
      setFeedback({
        type: 'error',
        text: 'File kosong dan tidak dapat diunggah.'
      });
      return;
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      setFeedback({
        type: 'error',
        text: `Ukuran file terlalu besar (${formatFileSize(file.size)}). Batas maksimal adalah 10 MB.`
      });
      return;
    }

    // Path berbasis UUID (tidak pernah memakai nama pasien)
    const normalizedExt = ext === 'jpeg' ? 'jpg' : ext;
    const storagePath = `${generateUuid()}/${generateUuid()}.${normalizedExt}`;

    setUploading(true);
    let uploadedToStorage = false;
    try {
      const { error: uploadErr } = await supabase.storage
        .from(BUCKET_NAME)
        .upload(storagePath, file, {
          contentType: effectiveMime,
          upsert: false
        });

      if (uploadErr) throw uploadErr;
      uploadedToStorage = true;

      const { data: insertedDoc, error: metaErr } = await supabase
        .from('hpp_documents')
        .insert([
          {
            patient_key: patientKey,
            patient_name: patientName || null,
            storage_path: storagePath,
            original_filename: rawName.slice(0, 200) || `dokumen.${normalizedExt}`,
            mime_type: effectiveMime,
            file_size: file.size,
            uploaded_by: currentUserId || null,
            uploaded_by_name: currentUserName || null
          }
        ])
        .select('id, patient_key, storage_path, original_filename, mime_type, file_size, uploaded_by_name, created_at')
        .single();

      if (metaErr) throw metaErr;

      setDocs((prev) => [insertedDoc, ...prev]);
      setFeedback({
        type: 'success',
        text: `Dokumen "${insertedDoc.original_filename}" berhasil diunggah.`
      });
    } catch (err) {
      // Cegah file yatim jika metadata gagal (khusus Admin/Master yang punya izin DELETE Storage)
      if (uploadedToStorage && canManage) {
        try {
          await supabase.storage.from(BUCKET_NAME).remove([storagePath]);
        } catch {
          // Diamkan agar pesan error utama tetap jelas
        }
      }
      setFeedback({
        type: 'error',
        text: mapHppError(err, 'Gagal mengunggah dokumen HPP. Silakan coba lagi.')
      });
    } finally {
      setUploading(false);
    }
  };

  const handlePreview = async (doc) => {
  // tab dibuka duluan biar nggak diblok popup blocker
  const tab = window.open('', '_blank');
  if (tab) tab.opener = null;
  setBusyId(doc.id);
  setFeedback({ type: '', text: '' });
  try {
    const { data, error } = await supabase.storage
      .from(BUCKET_NAME)
      .createSignedUrl(doc.storage_path, SIGNED_URL_TTL_SECONDS);
    if (error) throw error;
    if (tab) tab.location.href = data.signedUrl;
    else window.location.assign(data.signedUrl);
  } catch (err) {
    tab?.close();
    setFeedback({ type: 'error', text: mapHppError(err, 'Gagal membuka dokumen.') });
  } finally {
    setBusyId(null);
  }
};

  const handleDownload = async (doc) => {
    setBusyId(doc.id);
    setFeedback({ type: '', text: '' });
    try {
      const { data, error } = await supabase.storage
        .from(BUCKET_NAME)
        .createSignedUrl(doc.storage_path, SIGNED_URL_TTL_SECONDS, {
          download: doc.original_filename || true
        });

      if (error) throw error;
      if (!data?.signedUrl) {
        throw new Error('Signed URL tidak tersedia.');
      }

      const link = document.createElement('a');
      link.href = data.signedUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.download = doc.original_filename || 'dokumen-hpp';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: mapHppError(err, 'Gagal mengunduh dokumen. Tautan mungkin kedaluwarsa atau akses ditolak.')
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleStartEdit = (doc) => {
    if (!canManage) return;
    setEditingId(doc.id);
    setEditingName(doc.original_filename || '');
    setFeedback({ type: '', text: '' });
  };

  const handleSaveRename = async (doc) => {
    if (!canManage) return;
    const trimmed = editingName.trim();
    if (!trimmed) {
      setFeedback({ type: 'error', text: 'Nama dokumen tidak boleh kosong.' });
      return;
    }

    setBusyId(doc.id);
    setFeedback({ type: '', text: '' });
    try {
      const { data, error } = await supabase
        .from('hpp_documents')
        .update({ original_filename: trimmed.slice(0, 200) })
        .eq('id', doc.id)
        .select('id, patient_key, storage_path, original_filename, mime_type, file_size, uploaded_by_name, created_at')
        .single();

      if (error) throw error;
      setDocs((prev) => prev.map((d) => (d.id === doc.id ? data : d)));
      setEditingId(null);
      setEditingName('');
      setFeedback({ type: 'success', text: 'Nama dokumen berhasil diperbarui.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: mapHppError(err, 'Gagal memperbarui nama dokumen.')
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (doc) => {
    if (!canManage) return;
    const confirmed = window.confirm(
      `Hapus dokumen HPP "${doc.original_filename}"? Tindakan ini tidak dapat dibatalkan.`
    );
    if (!confirmed) return;

    setBusyId(doc.id);
    setFeedback({ type: '', text: '' });
    try {
      const { error: storageErr } = await supabase.storage
        .from(BUCKET_NAME)
        .remove([doc.storage_path]);
      if (storageErr) throw storageErr;

      const { error: dbErr } = await supabase
        .from('hpp_documents')
        .delete()
        .eq('id', doc.id);
      if (dbErr) throw dbErr;

      setDocs((prev) => prev.filter((d) => d.id !== doc.id));
      setFeedback({ type: 'success', text: `Dokumen "${doc.original_filename}" berhasil dihapus.` });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: mapHppError(err, 'Gagal menghapus dokumen HPP.')
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-[#EADFD5] p-4 space-y-3">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-lg bg-[#701A24]/10 text-[#701A24] flex items-center justify-center shrink-0">
            <FileTextIcon className="w-4 h-4" />
          </span>
          <div>
            <h6 className="font-bold text-xs text-[#701A24] uppercase tracking-wider">
              Folder HPP ({docs.length})
            </h6>
            <p className="text-[11px] text-gray-500">
              Hasil Pemeriksaan Psikologi · PDF, DOCX, JPG, PNG · Maks. 10 MB · Privat
            </p>
          </div>
        </div>

        {canUpload && (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.jpg,.jpeg,.png,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/jpeg,image/png"
              onChange={handleFileSelected}
              className="hidden"
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] px-4 py-2 bg-[#701A24] hover:bg-[#581524] text-white text-sm sm:text-xs font-bold rounded-xl shadow-xs transition flex items-center justify-center gap-2 disabled:opacity-50 active:scale-95 cursor-pointer"
            >
              {uploading ? (
                <>
                  <RefreshCwIcon className="w-4 h-4 animate-spin" />
                  <span>Mengunggah...</span>
                </>
              ) : (
                <>
                  <FileTextIcon className="w-4 h-4" />
                  <span>Unggah Dokumen HPP</span>
                </>
              )}
            </button>
          </>
        )}
      </div>

      {/* Catatan izin Psikolog */}
      {canUpload && !canManage && (
        <p className="text-[11px] text-gray-500 italic">
          Akses Psikolog: dapat mengunggah, melihat, dan mengunduh dokumen. Perubahan nama &amp; penghapusan hanya untuk Admin/Master.
        </p>
      )}

      {/* Feedback */}
      {feedback.text && (
        <div
          role="status"
          className={`px-3 py-2.5 rounded-xl text-sm sm:text-xs font-medium border ${
            feedback.type === 'error'
              ? 'bg-red-50 text-red-700 border-red-200'
              : 'bg-emerald-50 text-emerald-700 border-emerald-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Daftar Dokumen */}
      {loading ? (
        <div className="py-5 text-center text-sm sm:text-xs text-gray-400 flex items-center justify-center gap-2">
          <RefreshCwIcon className="w-4 h-4 text-[#701A24] animate-spin" />
          <span>Memuat dokumen HPP...</span>
        </div>
      ) : docs.length === 0 ? (
        <div className="py-5 px-4 text-center rounded-xl border border-dashed border-[#EADFD5] bg-[#FAF8F5]/60">
          <p className="text-sm sm:text-xs font-medium text-gray-600">
            Belum ada dokumen HPP di folder ini.
          </p>
          <p className="text-[11px] text-gray-400 mt-0.5">
            Gunakan tombol “Unggah Dokumen HPP” untuk menyimpan file PDF, DOCX, JPG, atau PNG (maks. 10 MB).
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {docs.map((doc) => {
            const isBusy = busyId === doc.id;
            const isEditing = editingId === doc.id;
            return (
              <li
                key={doc.id}
                className="p-3 rounded-xl bg-[#FAF8F5] border border-[#EADFD5]/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
              >
                <div className="min-w-0 flex-1">
                  {isEditing ? (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <input
                        type="text"
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        className="flex-1 min-h-[40px] sm:min-h-[34px] px-3 py-1.5 border border-[#EADFD5] rounded-lg bg-white text-sm sm:text-xs outline-none focus:ring-2 focus:ring-[#701A24]"
                      />
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleSaveRename(doc)}
                          className="min-h-[40px] sm:min-h-[34px] px-3 py-1.5 bg-[#701A24] hover:bg-[#581524] text-white rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <CheckIcon className="w-3.5 h-3.5" />
                          <span>Simpan</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(null);
                            setEditingName('');
                          }}
                          className="min-h-[40px] sm:min-h-[34px] px-3 py-1.5 bg-white text-gray-700 border border-[#EADFD5] rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <CloseIcon className="w-3.5 h-3.5" />
                          <span>Batal</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="text-sm sm:text-xs font-bold text-gray-800 break-words">
                        {doc.original_filename}
                      </p>
                      <p className="text-[11px] text-gray-500 mt-0.5">
                        {formatFileSize(doc.file_size)} · {formatUploadDate(doc.created_at)} · Pengunggah: {doc.uploaded_by_name || 'Tim Klinik'}
                      </p>
                    </>
                  )}
                </div>

                {!isEditing && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {doc.mime_type !== 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handlePreview(doc)}
                      className="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl bg-white hover:bg-stone-100 text-[#701A24] border border-[#EADFD5] text-sm sm:text-xs font-semibold disabled:opacity-50 cursor-pointer"
                    >
                      Lihat
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleDownload(doc)}
                      className="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl bg-white hover:bg-[#701A24] text-[#701A24] hover:text-white border border-[#EADFD5] text-sm sm:text-xs font-semibold transition flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                    >
                      <DownloadIcon className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                      <span>Unduh</span>
                    </button>

                    {canManage && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleStartEdit(doc)}
                          title="Ubah nama dokumen"
                          className="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl bg-white hover:bg-stone-100 text-gray-700 border border-[#EADFD5] text-sm sm:text-xs font-semibold transition flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                        >
                          <EditIcon className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                          <span>Ubah</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDelete(doc)}
                          title="Hapus dokumen"
                          className="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl bg-red-50 hover:bg-red-600 text-red-700 hover:text-white border border-red-200 text-sm sm:text-xs font-semibold transition flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                        >
                          <TrashIcon className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                          <span>Hapus</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
