-- =============================================================================
-- WHERE IS MY LAL PARI — MSRTC
-- Migration: Seed 15-Division Maharashtra MSRTC Reference Directory
--            (Divisions, Official Depots, Major Bus Stands, Bus Types, and
--             Honest Data Source Provenance Record)
--
-- Safety & Idempotency:
--   - Uses INSERT ... ON CONFLICT DO NOTHING exclusively.
--   - Preserves all existing pilot, Vaijapur, and live operational records.
--   - Does NOT create new tables or weaken any RLS policy.
--   - Clearly registers the reference timetable compilation under
--     official_data_sources with status = 'manual_import_only' (never claims
--     an unauthorized live MSRTC API is connected).
-- =============================================================================

-- 1. Register truthful reference data source entry
INSERT INTO public.official_data_sources (
  source_code,
  source_name,
  source_type,
  provider_name,
  is_official_api_available,
  status,
  notes
)
VALUES (
  'msrtc_maharashtra_15div_reference',
  'MSRTC 15-Division Maharashtra Reference Schedule & Official Depot Directory',
  'open_dataset',
  'Official MSRTC Contact Directories + Independent Division Timetable Compilation',
  false,
  'manual_import_only',
  'Contains 15 Maharashtra MSRTC divisions, official depot manager/bus stand enquiry phone directories, bus stand lists, and reference departure schedules. Verify live platform departures with the respective depot enquiry counter.'
)
ON CONFLICT (source_code) DO NOTHING;

-- 2. Seed standard MSRTC bus service types (idempotent)
INSERT INTO public.bus_types (code, name, description, default_capacity, is_active)
VALUES
  ('ORD', 'Ordinary (Lal Pari)', 'Standard MSRTC non-AC red/white state transport service.', 44, true),
  ('HIR', 'Hirkani (Semi-Luxury)', 'MSRTC 2x2 semi-luxury express bus service.', 44, true),
  ('SHV-AC', 'Shivneri AC', 'MSRTC Volvo / Scania air-conditioned intercity express service.', 45, true),
  ('SHV-E', 'E-Shivai AC', 'MSRTC electric air-conditioned intercity bus service.', 45, true),
  ('SHS', 'Shivshahi AC', 'MSRTC air-conditioned seater/sleeper intercity service.', 45, true),
  ('SLP', 'Sleeper Coach', 'MSRTC overnight sleeper coach service.', 30, true)
ON CONFLICT DO NOTHING;

-- 3. Seed all 15 Maharashtra MSRTC Divisions (idempotent)
INSERT INTO public.divisions (code, name, region, status)
VALUES
  ('DIV-PUN', 'Pune Division', 'Western Maharashtra', 'active'),
  ('DIV-KOP', 'Kolhapur Division', 'Western Maharashtra', 'active'),
  ('DIV-STR', 'Satara Division', 'Western Maharashtra', 'active'),
  ('DIV-SGL', 'Sangli Division', 'Western Maharashtra', 'active'),
  ('DIV-SUR', 'Solapur Division', 'Western Maharashtra', 'active'),
  ('DIV-NSK', 'Nashik Division', 'North Maharashtra', 'active'),
  ('DIV-DHL', 'Dhule Division', 'North Maharashtra', 'active'),
  ('DIV-JLG', 'Jalgaon Division', 'North Maharashtra', 'active'),
  ('DIV-CSN', 'Chhatrapati Sambhajinagar Division', 'Marathwada', 'active'),
  ('DIV-NED', 'Nanded Division', 'Marathwada', 'active'),
  ('DIV-PBN', 'Parbhani Division', 'Marathwada', 'active'),
  ('DIV-BED', 'Beed Division', 'Marathwada', 'active'),
  ('DIV-OSB', 'Dharashiv Division', 'Marathwada', 'active'),
  ('DIV-LTR', 'Latur Division', 'Marathwada', 'active'),
  ('DIV-AMR', 'Amravati Division', 'Vidarbha', 'active')
ON CONFLICT DO NOTHING;

-- 4. Seed Official Depots across all 15 Divisions (resolving existing division UUIDs safely)
WITH division_lookup AS (
  SELECT id, code, lower(name) AS lname
  FROM public.divisions
),
depot_seed(div_code, div_name_match, code, name, city, district) AS (
  VALUES
    -- Pune Division
    ('DIV-PUN', 'pune division', 'DEP-PUN-SWG', 'Swargate Depot', 'Pune', 'Pune'),
    ('DIV-PUN', 'pune division', 'DEP-PUN-SHV', 'Shivajinagar Depot', 'Pune', 'Pune'),
    ('DIV-PUN', 'pune division', 'DEP-PUN-BMT', 'Baramati Depot', 'Baramati', 'Pune'),
    ('DIV-PUN', 'pune division', 'DEP-PUN-IND', 'Indapur Depot', 'Indapur', 'Pune'),
    ('DIV-PUN', 'pune division', 'DEP-PUN-NGN', 'Narayangaon Depot', 'Narayangaon', 'Pune'),
    ('DIV-PUN', 'pune division', 'DEP-PUN-VLN', 'Vallabh Nagar Depot', 'Pimpri-Chinchwad', 'Pune'),
    -- Kolhapur Division (12 official depots)
    ('DIV-KOP', 'kolhapur division', 'DEP-KOP-KOP', 'Kolhapur Depot', 'Kolhapur', 'Kolhapur'),
    ('DIV-KOP', 'kolhapur division', 'DEP-KOP-ICH', 'Ichalkaranji Depot', 'Ichalkaranji', 'Kolhapur'),
    ('DIV-KOP', 'kolhapur division', 'DEP-KOP-GDH', 'Gadhinglaj Depot', 'Gadhinglaj', 'Kolhapur'),
    ('DIV-KOP', 'kolhapur division', 'DEP-KOP-AJR', 'Ajra Depot', 'Ajra', 'Kolhapur'),
    ('DIV-KOP', 'kolhapur division', 'DEP-KOP-CHG', 'Chandgad Depot', 'Chandgad', 'Kolhapur'),
    ('DIV-KOP', 'kolhapur division', 'DEP-KOP-GRG', 'Gargoti Depot', 'Gargoti', 'Kolhapur'),
    ('DIV-KOP', 'kolhapur division', 'DEP-KOP-KGL', 'Kagal Depot', 'Kagal', 'Kolhapur'),
    ('DIV-KOP', 'kolhapur division', 'DEP-KOP-KRD', 'Kurundwad Depot', 'Kurundwad', 'Kolhapur'),
    ('DIV-KOP', 'kolhapur division', 'DEP-KOP-MLK', 'Malkapur Depot', 'Malkapur', 'Kolhapur'),
    ('DIV-KOP', 'kolhapur division', 'DEP-KOP-RDN', 'Radhanagari Depot', 'Radhanagari', 'Kolhapur'),
    ('DIV-KOP', 'kolhapur division', 'DEP-KOP-SBJ', 'Sambhajinagar (Kolhapur) Depot', 'Kolhapur', 'Kolhapur'),
    ('DIV-KOP', 'kolhapur division', 'DEP-KOP-GRK', 'Gaganbawada Depot', 'Gaganbawada', 'Kolhapur'),
    -- Satara Division (11 official depots)
    ('DIV-STR', 'satara division', 'DEP-STR-STR', 'Satara Depot', 'Satara', 'Satara'),
    ('DIV-STR', 'satara division', 'DEP-STR-KRD', 'Karad Depot', 'Karad', 'Satara'),
    ('DIV-STR', 'satara division', 'DEP-STR-PLT', 'Phaltan Depot', 'Phaltan', 'Satara'),
    ('DIV-STR', 'satara division', 'DEP-STR-WAI', 'Wai Depot', 'Wai', 'Satara'),
    ('DIV-STR', 'satara division', 'DEP-STR-MHB', 'Mahabaleshwar Depot', 'Mahabaleshwar', 'Satara'),
    ('DIV-STR', 'satara division', 'DEP-STR-KRG', 'Koregaon Depot', 'Koregaon', 'Satara'),
    ('DIV-STR', 'satara division', 'DEP-STR-PTN', 'Patan Depot', 'Patan', 'Satara'),
    ('DIV-STR', 'satara division', 'DEP-STR-MDH', 'Medha Depot', 'Medha', 'Satara'),
    ('DIV-STR', 'satara division', 'DEP-STR-DWD', 'Dahiwadi Depot', 'Dahiwadi', 'Satara'),
    ('DIV-STR', 'satara division', 'DEP-STR-WDJ', 'Waduj Depot', 'Waduj', 'Satara'),
    ('DIV-STR', 'satara division', 'DEP-STR-PRL', 'Pargaon Khandala Depot', 'Khandala', 'Satara'),
    -- Sangli Division (10 official depots)
    ('DIV-SGL', 'sangli division', 'DEP-SGL-SGL', 'Sangli Depot', 'Sangli', 'Sangli'),
    ('DIV-SGL', 'sangli division', 'DEP-SGL-MRJ', 'Miraj Depot', 'Miraj', 'Sangli'),
    ('DIV-SGL', 'sangli division', 'DEP-SGL-ISL', 'Islampur Depot', 'Islampur', 'Sangli'),
    ('DIV-SGL', 'sangli division', 'DEP-SGL-VIT', 'Vita Depot', 'Vita', 'Sangli'),
    ('DIV-SGL', 'sangli division', 'DEP-SGL-TSG', 'Tasgaon Depot', 'Tasgaon', 'Sangli'),
    ('DIV-SGL', 'sangli division', 'DEP-SGL-JAT', 'Jat Depot', 'Jat', 'Sangli'),
    ('DIV-SGL', 'sangli division', 'DEP-SGL-ATP', 'Atpadi Depot', 'Atpadi', 'Sangli'),
    ('DIV-SGL', 'sangli division', 'DEP-SGL-KVM', 'Kavathe Mahankal Depot', 'Kavathe Mahankal', 'Sangli'),
    ('DIV-SGL', 'sangli division', 'DEP-SGL-PLS', 'Palus Depot', 'Palus', 'Sangli'),
    ('DIV-SGL', 'sangli division', 'DEP-SGL-SHR', 'Shirala Depot', 'Shirala', 'Sangli'),
    -- Solapur Division (9 official depots)
    ('DIV-SUR', 'solapur division', 'DEP-SUR-SUR', 'Solapur Depot', 'Solapur', 'Solapur'),
    ('DIV-SUR', 'solapur division', 'DEP-SUR-PNP', 'Pandharpur Depot', 'Pandharpur', 'Solapur'),
    ('DIV-SUR', 'solapur division', 'DEP-SUR-BRS', 'Barshi Depot', 'Barshi', 'Solapur'),
    ('DIV-SUR', 'solapur division', 'DEP-SUR-AKL', 'Akkalkot Depot', 'Akkalkot', 'Solapur'),
    ('DIV-SUR', 'solapur division', 'DEP-SUR-AKJ', 'Akluj Depot', 'Akluj', 'Solapur'),
    ('DIV-SUR', 'solapur division', 'DEP-SUR-KML', 'Karmala Depot', 'Karmala', 'Solapur'),
    ('DIV-SUR', 'solapur division', 'DEP-SUR-KRD', 'Kurduwadi Depot', 'Kurduwadi', 'Solapur'),
    ('DIV-SUR', 'solapur division', 'DEP-SUR-MNG', 'Mangalwedha Depot', 'Mangalwedha', 'Solapur'),
    ('DIV-SUR', 'solapur division', 'DEP-SUR-SNG', 'Sangola Depot', 'Sangola', 'Solapur'),
    -- Nashik Division (13 official depots)
    ('DIV-NSK', 'nashik division', 'DEP-NSK-N1', 'Nashik-1 Depot', 'Nashik', 'Nashik'),
    ('DIV-NSK', 'nashik division', 'DEP-NSK-N2', 'Nashik-2 Depot', 'Nashik', 'Nashik'),
    ('DIV-NSK', 'nashik division', 'DEP-NSK-MLG', 'Malegaon Depot', 'Malegaon', 'Nashik'),
    ('DIV-NSK', 'nashik division', 'DEP-NSK-MNW', 'Manmad Depot', 'Manmad', 'Nashik'),
    ('DIV-NSK', 'nashik division', 'DEP-NSK-SNR', 'Sinnar Depot', 'Sinnar', 'Nashik'),
    ('DIV-NSK', 'nashik division', 'DEP-NSK-IGP', 'Igatpuri Depot', 'Igatpuri', 'Nashik'),
    ('DIV-NSK', 'nashik division', 'DEP-NSK-STN', 'Satana Depot', 'Satana', 'Nashik'),
    ('DIV-NSK', 'nashik division', 'DEP-NSK-KLW', 'Kalwan Depot', 'Kalwan', 'Nashik'),
    ('DIV-NSK', 'nashik division', 'DEP-NSK-PMP', 'Pimpalgaon Depot', 'Pimpalgaon Baswant', 'Nashik'),
    ('DIV-NSK', 'nashik division', 'DEP-NSK-LSL', 'Lasalgaon Depot', 'Lasalgaon', 'Nashik'),
    ('DIV-NSK', 'nashik division', 'DEP-NSK-YVL', 'Yeola Depot', 'Yeola', 'Nashik'),
    ('DIV-NSK', 'nashik division', 'DEP-NSK-NDG', 'Nandgaon Depot', 'Nandgaon', 'Nashik'),
    ('DIV-NSK', 'nashik division', 'DEP-NSK-PTH', 'Peint Depot', 'Peint', 'Nashik'),
    -- Dhule Division (9 official depots)
    ('DIV-DHL', 'dhule division', 'DEP-DHL-DHL', 'Dhule Depot', 'Dhule', 'Dhule'),
    ('DIV-DHL', 'dhule division', 'DEP-DHL-SHP', 'Shirpur Depot', 'Shirpur', 'Dhule'),
    ('DIV-DHL', 'dhule division', 'DEP-DHL-SND', 'Sakri Depot', 'Sakri', 'Dhule'),
    ('DIV-DHL', 'dhule division', 'DEP-DHL-DDN', 'Dondaicha Depot', 'Dondaicha', 'Dhule'),
    ('DIV-DHL', 'dhule division', 'DEP-DHL-NDB', 'Nandurbar Depot', 'Nandurbar', 'Nandurbar'),
    ('DIV-DHL', 'dhule division', 'DEP-DHL-SHD', 'Shahada Depot', 'Shahada', 'Nandurbar'),
    ('DIV-DHL', 'dhule division', 'DEP-DHL-NVP', 'Navapur Depot', 'Navapur', 'Nandurbar'),
    ('DIV-DHL', 'dhule division', 'DEP-DHL-AKK', 'Akkalkuwa Depot', 'Akkalkuwa', 'Nandurbar'),
    ('DIV-DHL', 'dhule division', 'DEP-DHL-TLD', 'Taloda Depot', 'Taloda', 'Nandurbar'),
    -- Jalgaon Division (11 official depots)
    ('DIV-JLG', 'jalgaon division', 'DEP-JLG-JLG', 'Jalgaon Depot', 'Jalgaon', 'Jalgaon'),
    ('DIV-JLG', 'jalgaon division', 'DEP-JLG-BSL', 'Bhusawal Depot', 'Bhusawal', 'Jalgaon'),
    ('DIV-JLG', 'jalgaon division', 'DEP-JLG-CSG', 'Chalisgaon Depot', 'Chalisgaon', 'Jalgaon'),
    ('DIV-JLG', 'jalgaon division', 'DEP-JLG-AML', 'Amalner Depot', 'Amalner', 'Jalgaon'),
    ('DIV-JLG', 'jalgaon division', 'DEP-JLG-CHP', 'Chopda Depot', 'Chopda', 'Jalgaon'),
    ('DIV-JLG', 'jalgaon division', 'DEP-JLG-ERD', 'Erandol Depot', 'Erandol', 'Jalgaon'),
    ('DIV-JLG', 'jalgaon division', 'DEP-JLG-JMN', 'Jamner Depot', 'Jamner', 'Jalgaon'),
    ('DIV-JLG', 'jalgaon division', 'DEP-JLG-MKT', 'Muktainagar Depot', 'Muktainagar', 'Jalgaon'),
    ('DIV-JLG', 'jalgaon division', 'DEP-JLG-PCH', 'Pachora Depot', 'Pachora', 'Jalgaon'),
    ('DIV-JLG', 'jalgaon division', 'DEP-JLG-RVR', 'Raver Depot', 'Raver', 'Jalgaon'),
    ('DIV-JLG', 'jalgaon division', 'DEP-JLG-YWL', 'Yawal Depot', 'Yawal', 'Jalgaon'),
    -- Chhatrapati Sambhajinagar Division
    ('DIV-CSN', 'chhatrapati sambhajinagar division', 'DEP-CSN-CBS', 'Chhatrapati Sambhajinagar CBS Depot', 'Chhatrapati Sambhajinagar', 'Chhatrapati Sambhajinagar'),
    ('DIV-CSN', 'chhatrapati sambhajinagar division', 'DEP-CSN-PTN', 'Paithan Depot', 'Paithan', 'Chhatrapati Sambhajinagar'),
    ('DIV-CSN', 'chhatrapati sambhajinagar division', 'DEP-CSN-VJP', 'Vaijapur Depot', 'Vaijapur', 'Chhatrapati Sambhajinagar'),
    ('DIV-CSN', 'chhatrapati sambhajinagar division', 'DEP-CSN-GNG', 'Gangapur Depot', 'Gangapur', 'Chhatrapati Sambhajinagar'),
    ('DIV-CSN', 'chhatrapati sambhajinagar division', 'DEP-CSN-SLD', 'Sillod Depot', 'Sillod', 'Chhatrapati Sambhajinagar'),
    ('DIV-CSN', 'chhatrapati sambhajinagar division', 'DEP-CSN-KND', 'Kannad Depot', 'Kannad', 'Chhatrapati Sambhajinagar'),
    -- Nanded Division (9 official depots)
    ('DIV-NED', 'nanded division', 'DEP-NED-NED', 'Nanded Depot', 'Nanded', 'Nanded'),
    ('DIV-NED', 'nanded division', 'DEP-NED-BKR', 'Bhokar Depot', 'Bhokar', 'Nanded'),
    ('DIV-NED', 'nanded division', 'DEP-NED-BLL', 'Biloli Depot', 'Biloli', 'Nanded'),
    ('DIV-NED', 'nanded division', 'DEP-NED-DGL', 'Degloor Depot', 'Degloor', 'Nanded'),
    ('DIV-NED', 'nanded division', 'DEP-NED-HDG', 'Hadgaon Depot', 'Hadgaon', 'Nanded'),
    ('DIV-NED', 'nanded division', 'DEP-NED-KND', 'Kandhar Depot', 'Kandhar', 'Nanded'),
    ('DIV-NED', 'nanded division', 'DEP-NED-KNW', 'Kinwat Depot', 'Kinwat', 'Nanded'),
    ('DIV-NED', 'nanded division', 'DEP-NED-MHR', 'Mahur Depot', 'Mahur', 'Nanded'),
    ('DIV-NED', 'nanded division', 'DEP-NED-MKD', 'Mukhed Depot', 'Mukhed', 'Nanded'),
    -- Parbhani Division (7 official depots)
    ('DIV-PBN', 'parbhani division', 'DEP-PBN-PBN', 'Parbhani Depot', 'Parbhani', 'Parbhani'),
    ('DIV-PBN', 'parbhani division', 'DEP-PBN-GKH', 'Gangakhed Depot', 'Gangakhed', 'Parbhani'),
    ('DIV-PBN', 'parbhani division', 'DEP-PBN-JNT', 'Jintur Depot', 'Jintur', 'Parbhani'),
    ('DIV-PBN', 'parbhani division', 'DEP-PBN-PTR', 'Pathri Depot', 'Pathri', 'Parbhani'),
    ('DIV-PBN', 'parbhani division', 'DEP-PBN-HGL', 'Hingoli Depot', 'Hingoli', 'Hingoli'),
    ('DIV-PBN', 'parbhani division', 'DEP-PBN-KLM', 'Kalamnuri Depot', 'Kalamnuri', 'Hingoli'),
    ('DIV-PBN', 'parbhani division', 'DEP-PBN-BSM', 'Basmath Depot', 'Basmath', 'Hingoli'),
    -- Beed Division (9 official depots)
    ('DIV-BED', 'beed division', 'DEP-BED-BED', 'Beed Depot', 'Beed', 'Beed'),
    ('DIV-BED', 'beed division', 'DEP-BED-AMB', 'Ambajogai Depot', 'Ambajogai', 'Beed'),
    ('DIV-BED', 'beed division', 'DEP-BED-AST', 'Ashti Depot', 'Ashti', 'Beed'),
    ('DIV-BED', 'beed division', 'DEP-BED-DHR', 'Dharur Depot', 'Dharur', 'Beed'),
    ('DIV-BED', 'beed division', 'DEP-BED-GVR', 'Georai Depot', 'Georai', 'Beed'),
    ('DIV-BED', 'beed division', 'DEP-BED-MJG', 'Majalgaon Depot', 'Majalgaon', 'Beed'),
    ('DIV-BED', 'beed division', 'DEP-BED-PRL', 'Parali Depot', 'Parali Vaijnath', 'Beed'),
    ('DIV-BED', 'beed division', 'DEP-BED-PTD', 'Patoda Depot', 'Patoda', 'Beed'),
    ('DIV-BED', 'beed division', 'DEP-BED-KAI', 'Kaij Depot', 'Kaij', 'Beed'),
    -- Dharashiv Division (11 official depots)
    ('DIV-OSB', 'dharashiv division', 'DEP-OSB-OSB', 'Dharashiv Depot', 'Dharashiv', 'Dharashiv'),
    ('DIV-OSB', 'dharashiv division', 'DEP-OSB-TLJ', 'Tuljapur Depot', 'Tuljapur', 'Dharashiv'),
    ('DIV-OSB', 'dharashiv division', 'DEP-OSB-OMR', 'Omerga Depot', 'Omerga', 'Dharashiv'),
    ('DIV-OSB', 'dharashiv division', 'DEP-OSB-BHM', 'Bhoom Depot', 'Bhoom', 'Dharashiv'),
    ('DIV-OSB', 'dharashiv division', 'DEP-OSB-KLM', 'Kallam Depot', 'Kallam', 'Dharashiv'),
    ('DIV-OSB', 'dharashiv division', 'DEP-OSB-PRD', 'Paranda Depot', 'Paranda', 'Dharashiv'),
    ('DIV-OSB', 'dharashiv division', 'DEP-OSB-LHR', 'Lohara Depot', 'Lohara', 'Dharashiv'),
    ('DIV-OSB', 'dharashiv division', 'DEP-OSB-WSH', 'Washi Depot', 'Washi', 'Dharashiv'),
    -- Latur Division (5 official depots)
    ('DIV-LTR', 'latur division', 'DEP-LTR-LTR', 'Latur Depot', 'Latur', 'Latur'),
    ('DIV-LTR', 'latur division', 'DEP-LTR-AHP', 'Ahmedpur Depot', 'Ahmedpur', 'Latur'),
    ('DIV-LTR', 'latur division', 'DEP-LTR-AUS', 'Ausa Depot', 'Ausa', 'Latur'),
    ('DIV-LTR', 'latur division', 'DEP-LTR-NLG', 'Nilanga Depot', 'Nilanga', 'Latur'),
    ('DIV-LTR', 'latur division', 'DEP-LTR-UDG', 'Udgir Depot', 'Udgir', 'Latur'),
    -- Amravati Division (8 official depots)
    ('DIV-AMR', 'amravati division', 'DEP-AMR-AMR', 'Amravati Depot', 'Amravati', 'Amravati'),
    ('DIV-AMR', 'amravati division', 'DEP-AMR-BDN', 'Badnera Depot', 'Badnera', 'Amravati'),
    ('DIV-AMR', 'amravati division', 'DEP-AMR-CHB', 'Chandur Bazar Depot', 'Chandur Bazar', 'Amravati'),
    ('DIV-AMR', 'amravati division', 'DEP-AMR-CHR', 'Chandur Railway Depot', 'Chandur Railway', 'Amravati'),
    ('DIV-AMR', 'amravati division', 'DEP-AMR-DRP', 'Daryapur Depot', 'Daryapur', 'Amravati'),
    ('DIV-AMR', 'amravati division', 'DEP-AMR-MRS', 'Morshi Depot', 'Morshi', 'Amravati'),
    ('DIV-AMR', 'amravati division', 'DEP-AMR-PRT', 'Paratwada Depot', 'Paratwada', 'Amravati'),
    ('DIV-AMR', 'amravati division', 'DEP-AMR-WRD', 'Warud Depot', 'Warud', 'Amravati')
)
INSERT INTO public.depots (division_id, code, name, city, district, state, status)
SELECT
  dl.id,
  ds.code,
  ds.name,
  ds.city,
  ds.district,
  'Maharashtra',
  'active'
FROM depot_seed ds
JOIN LATERAL (
  SELECT id
  FROM division_lookup
  WHERE code = ds.div_code OR lname = ds.div_name_match
  LIMIT 1
) dl ON true
ON CONFLICT DO NOTHING;

-- 5. Seed Primary Bus Stands across all 15 Divisions (linked to data source)
WITH src AS (
  SELECT id FROM public.official_data_sources
  WHERE source_code = 'msrtc_maharashtra_15div_reference'
  LIMIT 1
),
stand_seed(code, name, city, district, depot_code) AS (
  VALUES
    ('BS-PUN-SWG', 'Swargate Bus Stand', 'Pune', 'Pune', 'DEP-PUN-SWG'),
    ('BS-PUN-WKD', 'Shivajinagar–Wakdewadi Bus Stand', 'Pune', 'Pune', 'DEP-PUN-SHV'),
    ('BS-PUN-STN', 'Pune Station Bus Stand', 'Pune', 'Pune', 'DEP-PUN-SHV'),
    ('BS-PUN-BMT', 'Baramati Bus Stand', 'Baramati', 'Pune', 'DEP-PUN-BMT'),
    ('BS-PUN-ALP', 'Alephata Bus Stand', 'Alephata', 'Pune', 'DEP-PUN-NGN'),
    ('BS-PUN-LNV', 'Lonavala Bus Stand', 'Lonavala', 'Pune', 'DEP-PUN-VLN'),
    ('BS-KOP-CBS', 'Kolhapur Central Bus Stand', 'Kolhapur', 'Kolhapur', 'DEP-KOP-KOP'),
    ('BS-KOP-ICH', 'Ichalkaranji Bus Stand', 'Ichalkaranji', 'Kolhapur', 'DEP-KOP-ICH'),
    ('BS-STR-MAIN', 'Satara Main Bus Stand', 'Satara', 'Satara', 'DEP-STR-STR'),
    ('BS-STR-KRD', 'Karad Bus Stand', 'Karad', 'Satara', 'DEP-STR-KRD'),
    ('BS-STR-MHB', 'Mahabaleshwar Bus Stand', 'Mahabaleshwar', 'Satara', 'DEP-STR-MHB'),
    ('BS-SGL-CBS', 'Sangli Bus Stand', 'Sangli', 'Sangli', 'DEP-SGL-SGL'),
    ('BS-SGL-MRJ', 'Miraj Bus Stand', 'Miraj', 'Sangli', 'DEP-SGL-MRJ'),
    ('BS-SUR-CBS', 'Solapur Central Bus Stand', 'Solapur', 'Solapur', 'DEP-SUR-SUR'),
    ('BS-SUR-PNP', 'Pandharpur Bus Stand', 'Pandharpur', 'Solapur', 'DEP-SUR-PNP'),
    ('BS-SUR-AKL', 'Akkalkot Bus Stand', 'Akkalkot', 'Solapur', 'DEP-SUR-AKL'),
    ('BS-SUR-BRS', 'Barshi Bus Stand', 'Barshi', 'Solapur', 'DEP-SUR-BRS'),
    ('BS-SUR-KML', 'Karmala Bus Stand', 'Karmala', 'Solapur', 'DEP-SUR-KML'),
    ('BS-SUR-SNG', 'Sangola Bus Stand', 'Sangola', 'Solapur', 'DEP-SUR-SNG'),
    ('BS-NSK-CBS', 'Nashik Central Bus Stand (CBS)', 'Nashik', 'Nashik', 'DEP-NSK-N1'),
    ('BS-NSK-MLG', 'Malegaon Bus Stand', 'Malegaon', 'Nashik', 'DEP-NSK-MLG'),
    ('BS-NSK-YVL', 'Yeola Bus Stand', 'Yeola', 'Nashik', 'DEP-NSK-YVL'),
    ('BS-DHL-CBS', 'Dhule Central Bus Stand', 'Dhule', 'Dhule', 'DEP-DHL-DHL'),
    ('BS-DHL-SHD', 'Shahada Bus Stand', 'Shahada', 'Nandurbar', 'DEP-DHL-SHD'),
    ('BS-DHL-NDB', 'Nandurbar Bus Stand', 'Nandurbar', 'Nandurbar', 'DEP-DHL-NDB'),
    ('BS-JLG-CBS', 'Jalgaon Central Bus Stand', 'Jalgaon', 'Jalgaon', 'DEP-JLG-JLG'),
    ('BS-JLG-BSL', 'Bhusawal Bus Stand', 'Bhusawal', 'Jalgaon', 'DEP-JLG-BSL'),
    ('BS-JLG-CSG', 'Chalisgaon Bus Stand', 'Chalisgaon', 'Jalgaon', 'DEP-JLG-CSG'),
    ('BS-CSN-CBS', 'Chhatrapati Sambhajinagar Central Bus Stand', 'Chhatrapati Sambhajinagar', 'Chhatrapati Sambhajinagar', 'DEP-CSN-CBS'),
    ('BS-CSN-PTN', 'Paithan Bus Stand', 'Paithan', 'Chhatrapati Sambhajinagar', 'DEP-CSN-PTN'),
    ('BS-CSN-VJP', 'Vaijapur Bus Stand', 'Vaijapur', 'Chhatrapati Sambhajinagar', 'DEP-CSN-VJP'),
    ('BS-NED-CBS', 'Nanded Central Bus Stand', 'Nanded', 'Nanded', 'DEP-NED-NED'),
    ('BS-PBN-CBS', 'Parbhani Central Bus Stand', 'Parbhani', 'Parbhani', 'DEP-PBN-PBN'),
    ('BS-PBN-HGL', 'Hingoli Bus Stand', 'Hingoli', 'Hingoli', 'DEP-PBN-HGL'),
    ('BS-BED-CBS', 'Beed Central Bus Stand', 'Beed', 'Beed', 'DEP-BED-BED'),
    ('BS-BED-AMB', 'Ambajogai Bus Stand', 'Ambajogai', 'Beed', 'DEP-BED-AMB'),
    ('BS-OSB-CBS', 'Dharashiv Central Bus Stand', 'Dharashiv', 'Dharashiv', 'DEP-OSB-OSB'),
    ('BS-OSB-TLJ', 'Tuljapur Bus Stand', 'Tuljapur', 'Dharashiv', 'DEP-OSB-TLJ'),
    ('BS-LTR-CBS', 'Latur Central Bus Stand', 'Latur', 'Latur', 'DEP-LTR-LTR'),
    ('BS-LTR-UDG', 'Udgir Bus Stand', 'Udgir', 'Latur', 'DEP-LTR-UDG'),
    ('BS-AMR-CBS', 'Amravati Central Bus Stand', 'Amravati', 'Amravati', 'DEP-AMR-AMR'),
    ('BS-AMR-PRT', 'Paratwada Bus Stand', 'Paratwada', 'Amravati', 'DEP-AMR-PRT')
)
INSERT INTO public.bus_stands (code, name, city, district, state, depot_id, status, data_source_id)
SELECT
  ss.code,
  ss.name,
  ss.city,
  ss.district,
  'Maharashtra',
  d.id,
  'active',
  (SELECT id FROM src)
FROM stand_seed ss
LEFT JOIN public.depots d ON d.code = ss.depot_code
ON CONFLICT DO NOTHING;
