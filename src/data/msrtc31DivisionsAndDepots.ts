/**
 * Canonical Catalog of All 31 Official MSRTC Divisions & Their Depots
 * across Maharashtra's 6 Administrative Regions.
 *
 * Shared by:
 * - Express backend (`POST /api/staff/sync-msrtc-divisions-depots`)
 * - Corporation Admin Divisions & Depots management screens
 * - Passenger Directory ("All 31 MSRTC Divisions & Depots")
 * - Automated verification tests
 *
 * All division codes (`DIV-*`) and depot codes (`DEP-*`) remain 100% compatible
 * with existing migrations (`20261207000200_seed_maharashtra_reference_timetables.sql`).
 */

export type MsrtcRegionName =
  | 'Mumbai Region'
  | 'Pune Region'
  | 'Nashik Region'
  | 'Chhatrapati Sambhajinagar Region'
  | 'Amravati Region'
  | 'Nagpur Region';

export interface MsrtcOfficialDepotSeed {
  code: string;
  name: string;
  city: string;
  district: string;
}

export interface MsrtcOfficialDivisionSeed {
  code: string;
  name: string;
  region: MsrtcRegionName;
  legacyNames?: string[];
  referenceDivisionId?: string;
  depots: MsrtcOfficialDepotSeed[];
}

export const MSRTC_31_DIVISIONS_CATALOG: MsrtcOfficialDivisionSeed[] = [
  // ===========================================================================
  // 1. MUMBAI REGION (6 Divisions)
  // ===========================================================================
  {
    code: 'DIV-MUM',
    name: 'Mumbai Division',
    region: 'Mumbai Region',
    depots: [
      { code: 'DEP-MUM-MCT', name: 'Mumbai Central Depot', city: 'Mumbai', district: 'Mumbai City' },
      { code: 'DEP-MUM-PRL', name: 'Parel Depot', city: 'Mumbai', district: 'Mumbai City' },
      { code: 'DEP-MUM-KRL', name: 'Kurla Nehru Nagar Depot', city: 'Mumbai', district: 'Mumbai Suburban' },
      { code: 'DEP-MUM-PNV', name: 'Panvel Depot', city: 'Panvel', district: 'Raigad' },
      { code: 'DEP-MUM-URN', name: 'Uran Depot', city: 'Uran', district: 'Raigad' },
    ],
  },
  {
    code: 'DIV-THN',
    name: 'Thane Division',
    region: 'Mumbai Region',
    depots: [
      { code: 'DEP-THN-TH1', name: 'Thane-1 (Khopat) Depot', city: 'Thane', district: 'Thane' },
      { code: 'DEP-THN-TH2', name: 'Thane-2 (Vandana) Depot', city: 'Thane', district: 'Thane' },
      { code: 'DEP-THN-KYN', name: 'Kalyan Depot', city: 'Kalyan', district: 'Thane' },
      { code: 'DEP-THN-VTW', name: 'Vitthalwadi Depot', city: 'Ulhasnagar', district: 'Thane' },
      { code: 'DEP-THN-BWD', name: 'Bhiwandi Depot', city: 'Bhiwandi', district: 'Thane' },
      { code: 'DEP-THN-SHP', name: 'Shahapur Depot', city: 'Shahapur', district: 'Thane' },
      { code: 'DEP-THN-MRB', name: 'Murbad Depot', city: 'Murbad', district: 'Thane' },
      { code: 'DEP-THN-WDA', name: 'Wada Depot', city: 'Wada', district: 'Palghar' },
      { code: 'DEP-THN-BRV', name: 'Borivali Depot', city: 'Mumbai', district: 'Mumbai Suburban' },
    ],
  },
  {
    code: 'DIV-PLG',
    name: 'Palghar Division',
    region: 'Mumbai Region',
    depots: [
      { code: 'DEP-PLG-PLG', name: 'Palghar Depot', city: 'Palghar', district: 'Palghar' },
      { code: 'DEP-PLG-VSI', name: 'Vasai Depot', city: 'Vasai', district: 'Palghar' },
      { code: 'DEP-PLG-ARN', name: 'Arnala Depot', city: 'Virar', district: 'Palghar' },
      { code: 'DEP-PLG-DHN', name: 'Dahanu Depot', city: 'Dahanu', district: 'Palghar' },
      { code: 'DEP-PLG-SFL', name: 'Saphale Depot', city: 'Saphale', district: 'Palghar' },
      { code: 'DEP-PLG-JWH', name: 'Jawhar Depot', city: 'Jawhar', district: 'Palghar' },
      { code: 'DEP-PLG-BSR', name: 'Boisar Depot', city: 'Boisar', district: 'Palghar' },
      { code: 'DEP-PLG-NSP', name: 'Nalasopara Depot', city: 'Nalasopara', district: 'Palghar' },
    ],
  },
  {
    code: 'DIV-RGD',
    name: 'Raigad Division',
    region: 'Mumbai Region',
    depots: [
      { code: 'DEP-RGD-ALB', name: 'Alibag Depot', city: 'Alibag', district: 'Raigad' },
      { code: 'DEP-RGD-PEN', name: 'Pen Depot', city: 'Pen', district: 'Raigad' },
      { code: 'DEP-RGD-MHD', name: 'Mahad Depot', city: 'Mahad', district: 'Raigad' },
      { code: 'DEP-RGD-RHA', name: 'Roha Depot', city: 'Roha', district: 'Raigad' },
      { code: 'DEP-RGD-KJT', name: 'Karjat Depot', city: 'Karjat', district: 'Raigad' },
      { code: 'DEP-RGD-MNG', name: 'Mangaon Depot', city: 'Mangaon', district: 'Raigad' },
      { code: 'DEP-RGD-SRW', name: 'Shrivardhan Depot', city: 'Shrivardhan', district: 'Raigad' },
      { code: 'DEP-RGD-MRD', name: 'Murud Depot', city: 'Murud', district: 'Raigad' },
    ],
  },
  {
    code: 'DIV-RTG',
    name: 'Ratnagiri Division',
    region: 'Mumbai Region',
    depots: [
      { code: 'DEP-RTG-RTG', name: 'Ratnagiri Depot', city: 'Ratnagiri', district: 'Ratnagiri' },
      { code: 'DEP-RTG-CHP', name: 'Chiplun Depot', city: 'Chiplun', district: 'Ratnagiri' },
      { code: 'DEP-RTG-DPL', name: 'Dapoli Depot', city: 'Dapoli', district: 'Ratnagiri' },
      { code: 'DEP-RTG-KHD', name: 'Khed Depot', city: 'Khed', district: 'Ratnagiri' },
      { code: 'DEP-RTG-DRK', name: 'Deorukh Depot', city: 'Deorukh', district: 'Ratnagiri' },
      { code: 'DEP-RTG-RJP', name: 'Rajapur Depot', city: 'Rajapur', district: 'Ratnagiri' },
      { code: 'DEP-RTG-GHG', name: 'Guhagar Depot', city: 'Guhagar', district: 'Ratnagiri' },
      { code: 'DEP-RTG-LNJ', name: 'Lanja Depot', city: 'Lanja', district: 'Ratnagiri' },
      { code: 'DEP-RTG-MND', name: 'Mandangad Depot', city: 'Mandangad', district: 'Ratnagiri' },
    ],
  },
  {
    code: 'DIV-SND',
    name: 'Sindhudurg Division',
    region: 'Mumbai Region',
    depots: [
      { code: 'DEP-SND-SWD', name: 'Sawantwadi Depot', city: 'Sawantwadi', district: 'Sindhudurg' },
      { code: 'DEP-SND-KDL', name: 'Kudal Depot', city: 'Kudal', district: 'Sindhudurg' },
      { code: 'DEP-SND-VNG', name: 'Vengurla Depot', city: 'Vengurla', district: 'Sindhudurg' },
      { code: 'DEP-SND-MLV', name: 'Malvan Depot', city: 'Malvan', district: 'Sindhudurg' },
      { code: 'DEP-SND-KNK', name: 'Kankavali Depot', city: 'Kankavali', district: 'Sindhudurg' },
      { code: 'DEP-SND-DVG', name: 'Devgad Depot', city: 'Devgad', district: 'Sindhudurg' },
      { code: 'DEP-SND-VJD', name: 'Vijaydurg Depot', city: 'Vijaydurg', district: 'Sindhudurg' },
    ],
  },

  // ===========================================================================
  // 2. PUNE REGION (5 Divisions)
  // ===========================================================================
  {
    code: 'DIV-PUN',
    name: 'Pune Division',
    region: 'Pune Region',
    referenceDivisionId: 'pune',
    depots: [
      { code: 'DEP-PUN-SWG', name: 'Swargate Depot', city: 'Pune', district: 'Pune' },
      { code: 'DEP-PUN-SHV', name: 'Shivajinagar Depot', city: 'Pune', district: 'Pune' },
      { code: 'DEP-PUN-PST', name: 'Pune Station Depot', city: 'Pune', district: 'Pune' },
      { code: 'DEP-PUN-VLN', name: 'Vallabh Nagar Depot', city: 'Pimpri-Chinchwad', district: 'Pune' },
      { code: 'DEP-PUN-BMT', name: 'Baramati Depot', city: 'Baramati', district: 'Pune' },
      { code: 'DEP-PUN-IND', name: 'Indapur Depot', city: 'Indapur', district: 'Pune' },
      { code: 'DEP-PUN-NGN', name: 'Narayangaon Depot', city: 'Narayangaon', district: 'Pune' },
      { code: 'DEP-PUN-BHR', name: 'Bhor Depot', city: 'Bhor', district: 'Pune' },
      { code: 'DEP-PUN-DND', name: 'Daund Depot', city: 'Daund', district: 'Pune' },
      { code: 'DEP-PUN-RGN', name: 'Rajgurunagar Depot', city: 'Rajgurunagar', district: 'Pune' },
      { code: 'DEP-PUN-SSW', name: 'Saswad Depot', city: 'Saswad', district: 'Pune' },
      { code: 'DEP-PUN-SHR', name: 'Shirur Depot', city: 'Shirur', district: 'Pune' },
      { code: 'DEP-PUN-TLG', name: 'Talegaon Dabhade Depot', city: 'Talegaon Dabhade', district: 'Pune' },
      { code: 'DEP-PUN-MNC', name: 'Manchar Depot', city: 'Manchar', district: 'Pune' },
    ],
  },
  {
    code: 'DIV-STR',
    name: 'Satara Division',
    region: 'Pune Region',
    referenceDivisionId: 'satara',
    depots: [
      { code: 'DEP-STR-STR', name: 'Satara Depot', city: 'Satara', district: 'Satara' },
      { code: 'DEP-STR-KRD', name: 'Karad Depot', city: 'Karad', district: 'Satara' },
      { code: 'DEP-STR-PLT', name: 'Phaltan Depot', city: 'Phaltan', district: 'Satara' },
      { code: 'DEP-STR-WAI', name: 'Wai Depot', city: 'Wai', district: 'Satara' },
      { code: 'DEP-STR-MHB', name: 'Mahabaleshwar Depot', city: 'Mahabaleshwar', district: 'Satara' },
      { code: 'DEP-STR-KRG', name: 'Koregaon Depot', city: 'Koregaon', district: 'Satara' },
      { code: 'DEP-STR-PTN', name: 'Patan Depot', city: 'Patan', district: 'Satara' },
      { code: 'DEP-STR-MDH', name: 'Medha Depot', city: 'Medha', district: 'Satara' },
      { code: 'DEP-STR-DWD', name: 'Dahiwadi Depot', city: 'Dahiwadi', district: 'Satara' },
      { code: 'DEP-STR-WDJ', name: 'Waduj Depot', city: 'Waduj', district: 'Satara' },
      { code: 'DEP-STR-PRL', name: 'Pargaon Khandala Depot', city: 'Khandala', district: 'Satara' },
    ],
  },
  {
    code: 'DIV-SGL',
    name: 'Sangli Division',
    region: 'Pune Region',
    referenceDivisionId: 'sangli',
    depots: [
      { code: 'DEP-SGL-SGL', name: 'Sangli Depot', city: 'Sangli', district: 'Sangli' },
      { code: 'DEP-SGL-MRJ', name: 'Miraj Depot', city: 'Miraj', district: 'Sangli' },
      { code: 'DEP-SGL-ISL', name: 'Islampur Depot', city: 'Islampur', district: 'Sangli' },
      { code: 'DEP-SGL-VIT', name: 'Vita Depot', city: 'Vita', district: 'Sangli' },
      { code: 'DEP-SGL-TSG', name: 'Tasgaon Depot', city: 'Tasgaon', district: 'Sangli' },
      { code: 'DEP-SGL-JAT', name: 'Jat Depot', city: 'Jat', district: 'Sangli' },
      { code: 'DEP-SGL-ATP', name: 'Atpadi Depot', city: 'Atpadi', district: 'Sangli' },
      { code: 'DEP-SGL-KVM', name: 'Kavathe Mahankal Depot', city: 'Kavathe Mahankal', district: 'Sangli' },
      { code: 'DEP-SGL-PLS', name: 'Palus Depot', city: 'Palus', district: 'Sangli' },
      { code: 'DEP-SGL-SHR', name: 'Shirala Depot', city: 'Shirala', district: 'Sangli' },
    ],
  },
  {
    code: 'DIV-KOP',
    name: 'Kolhapur Division',
    region: 'Pune Region',
    referenceDivisionId: 'kolhapur',
    depots: [
      { code: 'DEP-KOP-KOP', name: 'Kolhapur Depot', city: 'Kolhapur', district: 'Kolhapur' },
      { code: 'DEP-KOP-ICH', name: 'Ichalkaranji Depot', city: 'Ichalkaranji', district: 'Kolhapur' },
      { code: 'DEP-KOP-GDH', name: 'Gadhinglaj Depot', city: 'Gadhinglaj', district: 'Kolhapur' },
      { code: 'DEP-KOP-AJR', name: 'Ajra Depot', city: 'Ajra', district: 'Kolhapur' },
      { code: 'DEP-KOP-CHG', name: 'Chandgad Depot', city: 'Chandgad', district: 'Kolhapur' },
      { code: 'DEP-KOP-GRG', name: 'Gargoti Depot', city: 'Gargoti', district: 'Kolhapur' },
      { code: 'DEP-KOP-KGL', name: 'Kagal Depot', city: 'Kagal', district: 'Kolhapur' },
      { code: 'DEP-KOP-KRD', name: 'Kurundwad Depot', city: 'Kurundwad', district: 'Kolhapur' },
      { code: 'DEP-KOP-MLK', name: 'Malkapur Depot', city: 'Malkapur', district: 'Kolhapur' },
      { code: 'DEP-KOP-RDN', name: 'Radhanagari Depot', city: 'Radhanagari', district: 'Kolhapur' },
      { code: 'DEP-KOP-SBJ', name: 'Sambhajinagar (Kolhapur) Depot', city: 'Kolhapur', district: 'Kolhapur' },
      { code: 'DEP-KOP-GRK', name: 'Gaganbawada Depot', city: 'Gaganbawada', district: 'Kolhapur' },
    ],
  },
  {
    code: 'DIV-SUR',
    name: 'Solapur Division',
    region: 'Pune Region',
    referenceDivisionId: 'solapur',
    depots: [
      { code: 'DEP-SUR-SUR', name: 'Solapur Depot', city: 'Solapur', district: 'Solapur' },
      { code: 'DEP-SUR-PNP', name: 'Pandharpur Depot', city: 'Pandharpur', district: 'Solapur' },
      { code: 'DEP-SUR-BRS', name: 'Barshi Depot', city: 'Barshi', district: 'Solapur' },
      { code: 'DEP-SUR-AKL', name: 'Akkalkot Depot', city: 'Akkalkot', district: 'Solapur' },
      { code: 'DEP-SUR-AKJ', name: 'Akluj Depot', city: 'Akluj', district: 'Solapur' },
      { code: 'DEP-SUR-KML', name: 'Karmala Depot', city: 'Karmala', district: 'Solapur' },
      { code: 'DEP-SUR-KRD', name: 'Kurduwadi Depot', city: 'Kurduwadi', district: 'Solapur' },
      { code: 'DEP-SUR-MNG', name: 'Mangalwedha Depot', city: 'Mangalwedha', district: 'Solapur' },
      { code: 'DEP-SUR-SNG', name: 'Sangola Depot', city: 'Sangola', district: 'Solapur' },
    ],
  },

  // ===========================================================================
  // 3. NASHIK REGION (4 Divisions)
  // ===========================================================================
  {
    code: 'DIV-NSK',
    name: 'Nashik Division',
    region: 'Nashik Region',
    referenceDivisionId: 'nashik',
    depots: [
      { code: 'DEP-NSK-N1', name: 'Nashik-1 Depot', city: 'Nashik', district: 'Nashik' },
      { code: 'DEP-NSK-N2', name: 'Nashik-2 Depot', city: 'Nashik', district: 'Nashik' },
      { code: 'DEP-NSK-MLG', name: 'Malegaon Depot', city: 'Malegaon', district: 'Nashik' },
      { code: 'DEP-NSK-MNW', name: 'Manmad Depot', city: 'Manmad', district: 'Nashik' },
      { code: 'DEP-NSK-SNR', name: 'Sinnar Depot', city: 'Sinnar', district: 'Nashik' },
      { code: 'DEP-NSK-IGP', name: 'Igatpuri Depot', city: 'Igatpuri', district: 'Nashik' },
      { code: 'DEP-NSK-STN', name: 'Satana Depot', city: 'Satana', district: 'Nashik' },
      { code: 'DEP-NSK-KLW', name: 'Kalwan Depot', city: 'Kalwan', district: 'Nashik' },
      { code: 'DEP-NSK-PMP', name: 'Pimpalgaon Depot', city: 'Pimpalgaon Baswant', district: 'Nashik' },
      { code: 'DEP-NSK-LSL', name: 'Lasalgaon Depot', city: 'Lasalgaon', district: 'Nashik' },
      { code: 'DEP-NSK-YVL', name: 'Yeola Depot', city: 'Yeola', district: 'Nashik' },
      { code: 'DEP-NSK-NDG', name: 'Nandgaon Depot', city: 'Nandgaon', district: 'Nashik' },
      { code: 'DEP-NSK-PTH', name: 'Peint Depot', city: 'Peint', district: 'Nashik' },
    ],
  },
  {
    code: 'DIV-DHL',
    name: 'Dhule Division',
    region: 'Nashik Region',
    referenceDivisionId: 'dhule',
    depots: [
      { code: 'DEP-DHL-DHL', name: 'Dhule Depot', city: 'Dhule', district: 'Dhule' },
      { code: 'DEP-DHL-SHP', name: 'Shirpur Depot', city: 'Shirpur', district: 'Dhule' },
      { code: 'DEP-DHL-SND', name: 'Sakri Depot', city: 'Sakri', district: 'Dhule' },
      { code: 'DEP-DHL-DDN', name: 'Dondaicha Depot', city: 'Dondaicha', district: 'Dhule' },
      { code: 'DEP-DHL-NDB', name: 'Nandurbar Depot', city: 'Nandurbar', district: 'Nandurbar' },
      { code: 'DEP-DHL-SHD', name: 'Shahada Depot', city: 'Shahada', district: 'Nandurbar' },
      { code: 'DEP-DHL-NVP', name: 'Navapur Depot', city: 'Navapur', district: 'Nandurbar' },
      { code: 'DEP-DHL-AKK', name: 'Akkalkuwa Depot', city: 'Akkalkuwa', district: 'Nandurbar' },
      { code: 'DEP-DHL-TLD', name: 'Taloda Depot', city: 'Taloda', district: 'Nandurbar' },
    ],
  },
  {
    code: 'DIV-JLG',
    name: 'Jalgaon Division',
    region: 'Nashik Region',
    referenceDivisionId: 'jalgaon',
    depots: [
      { code: 'DEP-JLG-JLG', name: 'Jalgaon Depot', city: 'Jalgaon', district: 'Jalgaon' },
      { code: 'DEP-JLG-BSL', name: 'Bhusawal Depot', city: 'Bhusawal', district: 'Jalgaon' },
      { code: 'DEP-JLG-CSG', name: 'Chalisgaon Depot', city: 'Chalisgaon', district: 'Jalgaon' },
      { code: 'DEP-JLG-AML', name: 'Amalner Depot', city: 'Amalner', district: 'Jalgaon' },
      { code: 'DEP-JLG-CHP', name: 'Chopda Depot', city: 'Chopda', district: 'Jalgaon' },
      { code: 'DEP-JLG-ERD', name: 'Erandol Depot', city: 'Erandol', district: 'Jalgaon' },
      { code: 'DEP-JLG-JMN', name: 'Jamner Depot', city: 'Jamner', district: 'Jalgaon' },
      { code: 'DEP-JLG-MKT', name: 'Muktainagar Depot', city: 'Muktainagar', district: 'Jalgaon' },
      { code: 'DEP-JLG-PCH', name: 'Pachora Depot', city: 'Pachora', district: 'Jalgaon' },
      { code: 'DEP-JLG-RVR', name: 'Raver Depot', city: 'Raver', district: 'Jalgaon' },
      { code: 'DEP-JLG-YWL', name: 'Yawal Depot', city: 'Yawal', district: 'Jalgaon' },
    ],
  },
  {
    code: 'DIV-AHN',
    name: 'Ahilyanagar Division',
    region: 'Nashik Region',
    legacyNames: ['Ahmednagar Division', 'Ahmednagar'],
    depots: [
      { code: 'DEP-AHN-TRK', name: 'Ahilyanagar Tarakpur Depot', city: 'Ahilyanagar', district: 'Ahilyanagar' },
      { code: 'DEP-AHN-MLW', name: 'Ahilyanagar Maliwada Depot', city: 'Ahilyanagar', district: 'Ahilyanagar' },
      { code: 'DEP-AHN-AKL', name: 'Akole Depot', city: 'Akole', district: 'Ahilyanagar' },
      { code: 'DEP-AHN-JMK', name: 'Jamkhed Depot', city: 'Jamkhed', district: 'Ahilyanagar' },
      { code: 'DEP-AHN-KJT', name: 'Karjat (Ahilyanagar) Depot', city: 'Karjat', district: 'Ahilyanagar' },
      { code: 'DEP-AHN-KPG', name: 'Kopargaon Depot', city: 'Kopargaon', district: 'Ahilyanagar' },
      { code: 'DEP-AHN-NWS', name: 'Newasa Depot', city: 'Newasa', district: 'Ahilyanagar' },
      { code: 'DEP-AHN-PRN', name: 'Parner Depot', city: 'Parner', district: 'Ahilyanagar' },
      { code: 'DEP-AHN-PTD', name: 'Pathardi Depot', city: 'Pathardi', district: 'Ahilyanagar' },
      { code: 'DEP-AHN-RHR', name: 'Rahuri Depot', city: 'Rahuri', district: 'Ahilyanagar' },
      { code: 'DEP-AHN-SGM', name: 'Sangamner Depot', city: 'Sangamner', district: 'Ahilyanagar' },
      { code: 'DEP-AHN-SVG', name: 'Shevgaon Depot', city: 'Shevgaon', district: 'Ahilyanagar' },
      { code: 'DEP-AHN-SRD', name: 'Shirdi Depot', city: 'Shirdi', district: 'Ahilyanagar' },
      { code: 'DEP-AHN-SRP', name: 'Shrirampur Depot', city: 'Shrirampur', district: 'Ahilyanagar' },
      { code: 'DEP-AHN-SRG', name: 'Shrigonda Depot', city: 'Shrigonda', district: 'Ahilyanagar' },
    ],
  },

  // ===========================================================================
  // 4. CHHATRAPATI SAMBHAJINAGAR REGION (7 Divisions)
  // ===========================================================================
  {
    code: 'DIV-CSN',
    name: 'Chhatrapati Sambhajinagar Division',
    region: 'Chhatrapati Sambhajinagar Region',
    legacyNames: ['Aurangabad Division', 'Aurangabad'],
    referenceDivisionId: 'chhatrapati-sambhajinagar',
    depots: [
      { code: 'DEP-CSN-CBS', name: 'Chhatrapati Sambhajinagar CBS Depot', city: 'Chhatrapati Sambhajinagar', district: 'Chhatrapati Sambhajinagar' },
      { code: 'DEP-CSN-CID', name: 'CIDCO Depot', city: 'Chhatrapati Sambhajinagar', district: 'Chhatrapati Sambhajinagar' },
      { code: 'DEP-CSN-VJP', name: 'Vaijapur Depot', city: 'Vaijapur', district: 'Chhatrapati Sambhajinagar' },
      { code: 'DEP-CSN-PTN', name: 'Paithan Depot', city: 'Paithan', district: 'Chhatrapati Sambhajinagar' },
      { code: 'DEP-CSN-GNG', name: 'Gangapur Depot', city: 'Gangapur', district: 'Chhatrapati Sambhajinagar' },
      { code: 'DEP-CSN-SLD', name: 'Sillod Depot', city: 'Sillod', district: 'Chhatrapati Sambhajinagar' },
      { code: 'DEP-CSN-KND', name: 'Kannad Depot', city: 'Kannad', district: 'Chhatrapati Sambhajinagar' },
      { code: 'DEP-CSN-SYG', name: 'Soygaon Depot', city: 'Soygaon', district: 'Chhatrapati Sambhajinagar' },
    ],
  },
  {
    code: 'DIV-JLN',
    name: 'Jalna Division',
    region: 'Chhatrapati Sambhajinagar Region',
    depots: [
      { code: 'DEP-JLN-JLN', name: 'Jalna Depot', city: 'Jalna', district: 'Jalna' },
      { code: 'DEP-JLN-AMB', name: 'Ambad Depot', city: 'Ambad', district: 'Jalna' },
      { code: 'DEP-JLN-BHK', name: 'Bhokardan Depot', city: 'Bhokardan', district: 'Jalna' },
      { code: 'DEP-JLN-JFR', name: 'Jafrabad Depot', city: 'Jafrabad', district: 'Jalna' },
      { code: 'DEP-JLN-PRT', name: 'Partur Depot', city: 'Partur', district: 'Jalna' },
    ],
  },
  {
    code: 'DIV-BED',
    name: 'Beed Division',
    region: 'Chhatrapati Sambhajinagar Region',
    referenceDivisionId: 'beed',
    depots: [
      { code: 'DEP-BED-BED', name: 'Beed Depot', city: 'Beed', district: 'Beed' },
      { code: 'DEP-BED-AMB', name: 'Ambajogai Depot', city: 'Ambajogai', district: 'Beed' },
      { code: 'DEP-BED-AST', name: 'Ashti Depot', city: 'Ashti', district: 'Beed' },
      { code: 'DEP-BED-DHR', name: 'Dharur Depot', city: 'Dharur', district: 'Beed' },
      { code: 'DEP-BED-GVR', name: 'Georai Depot', city: 'Georai', district: 'Beed' },
      { code: 'DEP-BED-MJG', name: 'Majalgaon Depot', city: 'Majalgaon', district: 'Beed' },
      { code: 'DEP-BED-PRL', name: 'Parali Depot', city: 'Parali Vaijnath', district: 'Beed' },
      { code: 'DEP-BED-PTD', name: 'Patoda Depot', city: 'Patoda', district: 'Beed' },
      { code: 'DEP-BED-KAI', name: 'Kaij Depot', city: 'Kaij', district: 'Beed' },
    ],
  },
  {
    code: 'DIV-OSB',
    name: 'Dharashiv Division',
    region: 'Chhatrapati Sambhajinagar Region',
    legacyNames: ['Osmanabad Division', 'Osmanabad'],
    referenceDivisionId: 'dharashiv',
    depots: [
      { code: 'DEP-OSB-OSB', name: 'Dharashiv Depot', city: 'Dharashiv', district: 'Dharashiv' },
      { code: 'DEP-OSB-TLJ', name: 'Tuljapur Depot', city: 'Tuljapur', district: 'Dharashiv' },
      { code: 'DEP-OSB-OMR', name: 'Omerga Depot', city: 'Omerga', district: 'Dharashiv' },
      { code: 'DEP-OSB-BHM', name: 'Bhoom Depot', city: 'Bhoom', district: 'Dharashiv' },
      { code: 'DEP-OSB-KLM', name: 'Kallam Depot', city: 'Kallam', district: 'Dharashiv' },
      { code: 'DEP-OSB-PRD', name: 'Paranda Depot', city: 'Paranda', district: 'Dharashiv' },
      { code: 'DEP-OSB-LHR', name: 'Lohara Depot', city: 'Lohara', district: 'Dharashiv' },
      { code: 'DEP-OSB-WSH', name: 'Washi Depot', city: 'Washi', district: 'Dharashiv' },
    ],
  },
  {
    code: 'DIV-LTR',
    name: 'Latur Division',
    region: 'Chhatrapati Sambhajinagar Region',
    referenceDivisionId: 'latur',
    depots: [
      { code: 'DEP-LTR-LTR', name: 'Latur Depot', city: 'Latur', district: 'Latur' },
      { code: 'DEP-LTR-AHP', name: 'Ahmedpur Depot', city: 'Ahmedpur', district: 'Latur' },
      { code: 'DEP-LTR-AUS', name: 'Ausa Depot', city: 'Ausa', district: 'Latur' },
      { code: 'DEP-LTR-NLG', name: 'Nilanga Depot', city: 'Nilanga', district: 'Latur' },
      { code: 'DEP-LTR-UDG', name: 'Udgir Depot', city: 'Udgir', district: 'Latur' },
    ],
  },
  {
    code: 'DIV-NED',
    name: 'Nanded Division',
    region: 'Chhatrapati Sambhajinagar Region',
    referenceDivisionId: 'nanded',
    depots: [
      { code: 'DEP-NED-NED', name: 'Nanded Depot', city: 'Nanded', district: 'Nanded' },
      { code: 'DEP-NED-BKR', name: 'Bhokar Depot', city: 'Bhokar', district: 'Nanded' },
      { code: 'DEP-NED-BLL', name: 'Biloli Depot', city: 'Biloli', district: 'Nanded' },
      { code: 'DEP-NED-DGL', name: 'Degloor Depot', city: 'Degloor', district: 'Nanded' },
      { code: 'DEP-NED-HDG', name: 'Hadgaon Depot', city: 'Hadgaon', district: 'Nanded' },
      { code: 'DEP-NED-KND', name: 'Kandhar Depot', city: 'Kandhar', district: 'Nanded' },
      { code: 'DEP-NED-KNW', name: 'Kinwat Depot', city: 'Kinwat', district: 'Nanded' },
      { code: 'DEP-NED-MHR', name: 'Mahur Depot', city: 'Mahur', district: 'Nanded' },
      { code: 'DEP-NED-MKD', name: 'Mukhed Depot', city: 'Mukhed', district: 'Nanded' },
    ],
  },
  {
    code: 'DIV-PBN',
    name: 'Parbhani Division',
    region: 'Chhatrapati Sambhajinagar Region',
    referenceDivisionId: 'parbhani',
    depots: [
      { code: 'DEP-PBN-PBN', name: 'Parbhani Depot', city: 'Parbhani', district: 'Parbhani' },
      { code: 'DEP-PBN-GKH', name: 'Gangakhed Depot', city: 'Gangakhed', district: 'Parbhani' },
      { code: 'DEP-PBN-JNT', name: 'Jintur Depot', city: 'Jintur', district: 'Parbhani' },
      { code: 'DEP-PBN-PTR', name: 'Pathri Depot', city: 'Pathri', district: 'Parbhani' },
      { code: 'DEP-PBN-HGL', name: 'Hingoli Depot', city: 'Hingoli', district: 'Hingoli' },
      { code: 'DEP-PBN-KLM', name: 'Kalamnuri Depot', city: 'Kalamnuri', district: 'Hingoli' },
      { code: 'DEP-PBN-BSM', name: 'Basmath Depot', city: 'Basmath', district: 'Hingoli' },
    ],
  },

  // ===========================================================================
  // 5. AMRAVATI REGION (4 Divisions)
  // ===========================================================================
  {
    code: 'DIV-AMR',
    name: 'Amravati Division',
    region: 'Amravati Region',
    referenceDivisionId: 'amravati',
    depots: [
      { code: 'DEP-AMR-AMR', name: 'Amravati Depot', city: 'Amravati', district: 'Amravati' },
      { code: 'DEP-AMR-BDN', name: 'Badnera Depot', city: 'Badnera', district: 'Amravati' },
      { code: 'DEP-AMR-CHB', name: 'Chandur Bazar Depot', city: 'Chandur Bazar', district: 'Amravati' },
      { code: 'DEP-AMR-CHR', name: 'Chandur Railway Depot', city: 'Chandur Railway', district: 'Amravati' },
      { code: 'DEP-AMR-DRP', name: 'Daryapur Depot', city: 'Daryapur', district: 'Amravati' },
      { code: 'DEP-AMR-MRS', name: 'Morshi Depot', city: 'Morshi', district: 'Amravati' },
      { code: 'DEP-AMR-PRT', name: 'Paratwada Depot', city: 'Paratwada', district: 'Amravati' },
      { code: 'DEP-AMR-WRD', name: 'Warud Depot', city: 'Warud', district: 'Amravati' },
    ],
  },
  {
    code: 'DIV-AKL',
    name: 'Akola Division',
    region: 'Amravati Region',
    depots: [
      { code: 'DEP-AKL-AK1', name: 'Akola-1 Depot', city: 'Akola', district: 'Akola' },
      { code: 'DEP-AKL-AK2', name: 'Akola-2 Depot', city: 'Akola', district: 'Akola' },
      { code: 'DEP-AKL-AKT', name: 'Akot Depot', city: 'Akot', district: 'Akola' },
      { code: 'DEP-AKL-MRT', name: 'Murtijapur Depot', city: 'Murtijapur', district: 'Akola' },
      { code: 'DEP-AKL-TLH', name: 'Telhara Depot', city: 'Telhara', district: 'Akola' },
      { code: 'DEP-AKL-WSM', name: 'Washim Depot', city: 'Washim', district: 'Washim' },
      { code: 'DEP-AKL-KRJ', name: 'Karanja Lad Depot', city: 'Karanja', district: 'Washim' },
      { code: 'DEP-AKL-MGP', name: 'Mangrulpir Depot', city: 'Mangrulpir', district: 'Washim' },
      { code: 'DEP-AKL-RSD', name: 'Risod Depot', city: 'Risod', district: 'Washim' },
    ],
  },
  {
    code: 'DIV-BLD',
    name: 'Buldhana Division',
    region: 'Amravati Region',
    depots: [
      { code: 'DEP-BLD-BLD', name: 'Buldhana Depot', city: 'Buldhana', district: 'Buldhana' },
      { code: 'DEP-BLD-CHK', name: 'Chikhli Depot', city: 'Chikhli', district: 'Buldhana' },
      { code: 'DEP-BLD-JGJ', name: 'Jalgaon Jamod Depot', city: 'Jalgaon Jamod', district: 'Buldhana' },
      { code: 'DEP-BLD-KMG', name: 'Khamgaon Depot', city: 'Khamgaon', district: 'Buldhana' },
      { code: 'DEP-BLD-MLK', name: 'Malkapur (Buldhana) Depot', city: 'Malkapur', district: 'Buldhana' },
      { code: 'DEP-BLD-MHK', name: 'Mehkar Depot', city: 'Mehkar', district: 'Buldhana' },
      { code: 'DEP-BLD-SHG', name: 'Shegaon Depot', city: 'Shegaon', district: 'Buldhana' },
    ],
  },
  {
    code: 'DIV-YVT',
    name: 'Yavatmal Division',
    region: 'Amravati Region',
    depots: [
      { code: 'DEP-YVT-YVT', name: 'Yavatmal Depot', city: 'Yavatmal', district: 'Yavatmal' },
      { code: 'DEP-YVT-DRW', name: 'Darwha Depot', city: 'Darwha', district: 'Yavatmal' },
      { code: 'DEP-YVT-DGR', name: 'Digras Depot', city: 'Digras', district: 'Yavatmal' },
      { code: 'DEP-YVT-NER', name: 'Ner Depot', city: 'Ner', district: 'Yavatmal' },
      { code: 'DEP-YVT-PKW', name: 'Pandharkawada Depot', city: 'Pandharkawada', district: 'Yavatmal' },
      { code: 'DEP-YVT-PSD', name: 'Pusad Depot', city: 'Pusad', district: 'Yavatmal' },
      { code: 'DEP-YVT-RLG', name: 'Ralegaon Depot', city: 'Ralegaon', district: 'Yavatmal' },
      { code: 'DEP-YVT-UMK', name: 'Umarkhed Depot', city: 'Umarkhed', district: 'Yavatmal' },
      { code: 'DEP-YVT-WNI', name: 'Wani Depot', city: 'Wani', district: 'Yavatmal' },
    ],
  },

  // ===========================================================================
  // 6. NAGPUR REGION (5 Divisions)
  // ===========================================================================
  {
    code: 'DIV-NGP',
    name: 'Nagpur Division',
    region: 'Nagpur Region',
    depots: [
      { code: 'DEP-NGP-GNP', name: 'Nagpur Ganeshpeth (CBS) Depot', city: 'Nagpur', district: 'Nagpur' },
      { code: 'DEP-NGP-IMW', name: 'Nagpur Imamwada Depot', city: 'Nagpur', district: 'Nagpur' },
      { code: 'DEP-NGP-GHT', name: 'Nagpur Ghat Road Depot', city: 'Nagpur', district: 'Nagpur' },
      { code: 'DEP-NGP-WRD', name: 'Wardhaman Nagar Depot', city: 'Nagpur', district: 'Nagpur' },
      { code: 'DEP-NGP-KTL', name: 'Katol Depot', city: 'Katol', district: 'Nagpur' },
      { code: 'DEP-NGP-RMT', name: 'Ramtek Depot', city: 'Ramtek', district: 'Nagpur' },
      { code: 'DEP-NGP-SNR', name: 'Saoner Depot', city: 'Saoner', district: 'Nagpur' },
      { code: 'DEP-NGP-UMR', name: 'Umred Depot', city: 'Umred', district: 'Nagpur' },
    ],
  },
  {
    code: 'DIV-WRD',
    name: 'Wardha Division',
    region: 'Nagpur Region',
    depots: [
      { code: 'DEP-WRD-WRD', name: 'Wardha Depot', city: 'Wardha', district: 'Wardha' },
      { code: 'DEP-WRD-ARV', name: 'Arvi Depot', city: 'Arvi', district: 'Wardha' },
      { code: 'DEP-WRD-HNG', name: 'Hinganghat Depot', city: 'Hinganghat', district: 'Wardha' },
      { code: 'DEP-WRD-PLG', name: 'Pulgaon Depot', city: 'Pulgaon', district: 'Wardha' },
      { code: 'DEP-WRD-TLG', name: 'Talegaon (Wardha) Depot', city: 'Talegaon', district: 'Wardha' },
    ],
  },
  {
    code: 'DIV-BHD',
    name: 'Bhandara Division',
    region: 'Nagpur Region',
    depots: [
      { code: 'DEP-BHD-BHD', name: 'Bhandara Depot', city: 'Bhandara', district: 'Bhandara' },
      { code: 'DEP-BHD-PNI', name: 'Pauni Depot', city: 'Pauni', district: 'Bhandara' },
      { code: 'DEP-BHD-SKL', name: 'Sakoli Depot', city: 'Sakoli', district: 'Bhandara' },
      { code: 'DEP-BHD-TMS', name: 'Tumsar Depot', city: 'Tumsar', district: 'Bhandara' },
      { code: 'DEP-BHD-GND', name: 'Gondia Depot', city: 'Gondia', district: 'Gondia' },
      { code: 'DEP-BHD-TRD', name: 'Tiroda Depot', city: 'Tiroda', district: 'Gondia' },
    ],
  },
  {
    code: 'DIV-CHD',
    name: 'Chandrapur Division',
    region: 'Nagpur Region',
    depots: [
      { code: 'DEP-CHD-CHD', name: 'Chandrapur Depot', city: 'Chandrapur', district: 'Chandrapur' },
      { code: 'DEP-CHD-BRP', name: 'Brahmapuri Depot', city: 'Brahmapuri', district: 'Chandrapur' },
      { code: 'DEP-CHD-CMR', name: 'Chimur Depot', city: 'Chimur', district: 'Chandrapur' },
      { code: 'DEP-CHD-RJR', name: 'Rajura Depot', city: 'Rajura', district: 'Chandrapur' },
      { code: 'DEP-CHD-WRR', name: 'Warora Depot', city: 'Warora', district: 'Chandrapur' },
    ],
  },
  {
    code: 'DIV-GDC',
    name: 'Gadchiroli Division',
    region: 'Nagpur Region',
    depots: [
      { code: 'DEP-GDC-GDC', name: 'Gadchiroli Depot', city: 'Gadchiroli', district: 'Gadchiroli' },
      { code: 'DEP-GDC-AHR', name: 'Aheri Depot', city: 'Aheri', district: 'Gadchiroli' },
    ],
  },
];

export const MSRTC_REGIONS_ORDER: MsrtcRegionName[] = [
  'Mumbai Region',
  'Pune Region',
  'Nashik Region',
  'Chhatrapati Sambhajinagar Region',
  'Amravati Region',
  'Nagpur Region',
];

export function getMsrtc31CatalogStats(): {
  divisionCount: number;
  depotCount: number;
  regionCount: number;
} {
  const depotCount = MSRTC_31_DIVISIONS_CATALOG.reduce((sum, d) => sum + d.depots.length, 0);
  return {
    divisionCount: MSRTC_31_DIVISIONS_CATALOG.length,
    depotCount,
    regionCount: MSRTC_REGIONS_ORDER.length,
  };
}
