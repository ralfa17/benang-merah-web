-- ============================================================================
-- BENANG MERAH - ROLLBACK MIGRASI FASE 1
-- Membatalkan seluruh perubahan dari 20261230_01_intake_hpp_blocks.sql
--
-- PERINGATAN:
--   - Menjalankan rollback ini akan MENGHAPUS tabel patient_intake,
--     hpp_documents, therapy_blocks, serta kolom block_id / block_number /
--     session_in_block pada public.appointments (beserta isinya).
--   - Backup data terlebih dahulu jika tabel sudah berisi data produksi.
--   - Supabase mencegah penghapusan bucket langsung jika masih berisi file.
--     Kosongkan & hapus bucket 'hpp-documents' dari menu Storage di Dashboard
--     Supabase (atau via Storage API) jika sudah ada file yang diunggah.
-- ============================================================================

begin;

-- 1) Hapus policy Storage untuk bucket 'hpp-documents'
drop policy if exists "hpp_storage_delete_admin_master" on storage.objects;
drop policy if exists "hpp_storage_update_admin_master" on storage.objects;
drop policy if exists "hpp_storage_insert_authorized" on storage.objects;
drop policy if exists "hpp_storage_select_authorized" on storage.objects;

-- 2) Hapus kolom tambahan di public.appointments (data kolom lama tetap aman)
drop index if exists public.idx_appointments_block_id;
alter table public.appointments
  drop column if exists session_in_block,
  drop column if exists block_number,
  drop column if exists block_id;

-- 3) Hapus tabel-tabel baru
drop table if exists public.therapy_blocks;
drop table if exists public.hpp_documents;
drop table if exists public.patient_intake;

-- 4) Hapus trigger helper function jika tidak dipakai tabel lain
drop function if exists public.bm_set_updated_at();

commit;

-- Opsional (hanya jika bucket 'hpp-documents' sudah KOSONG dari file):
-- delete from storage.buckets where id = 'hpp-documents';
