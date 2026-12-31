-- Ruangan percobaan dulu biar tidak menimpa tabel lama di schema public
CREATE SCHEMA IF NOT EXISTS staging_3nf;

CREATE TABLE IF NOT EXISTS staging_3nf.profiles (
  id uuid PRIMARY KEY,
  full_name text NOT NULL,
  role text NOT NULL CHECK (
    role IN ('pasien', 'psikolog', 'admin', 'terapis', 'master', 'it_admin')
  ),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS staging_3nf.patients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id uuid UNIQUE,
  full_name text NOT NULL,
  birth_date date,
  phone text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS staging_3nf.services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  name text NOT NULL,
  category text NOT NULL DEFAULT 'konseling',
  session_count integer NOT NULL DEFAULT 1 CHECK (session_count >= 1),
  default_price numeric(12,2) NOT NULL DEFAULT 0 CHECK (default_price >= 0),
  default_admin_fee numeric(12,2) NOT NULL DEFAULT 30000 CHECK (default_admin_fee >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS staging_3nf.appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES staging_3nf.patients(id) ON DELETE RESTRICT,
  service_id uuid REFERENCES staging_3nf.services(id) ON DELETE RESTRICT,
  psychologist_id uuid REFERENCES staging_3nf.profiles(id) ON DELETE RESTRICT,
  therapist_id uuid REFERENCES staging_3nf.profiles(id) ON DELETE RESTRICT,
  booking_date date NOT NULL,
  booking_time text NOT NULL,
  visit_number integer NOT NULL DEFAULT 1 CHECK (visit_number >= 1),
  status text NOT NULL DEFAULT 'pending',
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS staging_3nf.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL REFERENCES staging_3nf.appointments(id) ON DELETE RESTRICT,
  service_price numeric(12,2) NOT NULL DEFAULT 0 CHECK (service_price >= 0),
  admin_fee numeric(12,2) NOT NULL DEFAULT 30000 CHECK (admin_fee >= 0),
  overtime_minutes integer NOT NULL DEFAULT 0 CHECK (overtime_minutes >= 0),
  overtime_fee numeric(12,2) NOT NULL DEFAULT 0 CHECK (overtime_fee >= 0),
  total_amount numeric(12,2) GENERATED ALWAYS AS (
    service_price + admin_fee + overtime_fee
  ) STORED,
  payment_status text NOT NULL DEFAULT 'pending' CHECK (
    payment_status IN ('pending', 'partial', 'paid', 'refunded', 'cancelled')
  ),
  payment_method text,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
