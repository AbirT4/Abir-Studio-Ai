export type ModuleId = 'passport' | 'idscanner' | 'a4scanner' | 'teletalk' | 'utilities';
export type UtilityTabId = 'cv' | 'calculators' | 'pos';

export interface FirebaseConfigData {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
  firestoreDatabaseId?: string;
}

export interface CloudUserInfo {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
}

export interface NidOcrData {
  nameEn: string;
  nameBn: string;
  fatherName: string;
  motherName: string;
  dob: string;
  nidNo: string;
  address: string;
  bloodGroup: string;
}

export interface CustomerProfile {
  id: string;
  fullName: string;
  fatherName: string;
  motherName: string;
  dob: string;
  nidNo: string;
  phone: string;
  address: string;
  bloodGroup: string;
  updatedAt: string;
}

export type PrintJobPayload =
  | {
      type: 'sheet-image';
      title: string;
      dataUrl: string;
      pageSize: 'A4' | '4R';
    }
  | {
      type: 'cv-html';
      cvData: CVData;
      template: CvTemplateMode;
    }
  | {
      type: 'receipt-html';
      receipt: PosTransaction;
      shopProfile: ShopProfile;
    };

export type PassportCropPreset = 'passport' | 'stamp' | 'visa';

export interface PassportAdjustments {
  brightness: number; // -50 to 50
  contrast: number; // -50 to 50
  saturation: number; // -50 to 50
  warmth: number; // -50 to 50
  exposure: number; // -50 to 50
  smoothing: number; // 0 to 100
  sharpness: number; // 0 to 100
}

export interface SuitOverlayState {
  id: 'none' | 'navy_suit' | 'charcoal_suit' | 'panjabi' | 'female_blazer';
  x: number;
  y: number;
  scale: number;
}

export type SheetPaperType = 'A4' | '4R';
export type SheetPackagePreset = '4p' | '6p4s' | '8p8s' | '12p' | 'custom';

export interface CornerPoint {
  x: number; // normalized 0..1 relative to image width
  y: number; // normalized 0..1 relative to image height
}

export type ScannerFilterMode = 'magic_pro' | 'magic' | 'bw' | 'grayscale' | 'original';

export interface IdSideState {
  originalUrl: string | null;
  imageWidth: number;
  imageHeight: number;
  corners: [CornerPoint, CornerPoint, CornerPoint, CornerPoint]; // TL, TR, BR, BL
  rotation?: 0 | 90 | 180 | 270;
  flattenedCanvas: HTMLCanvasElement | null;
  filteredUrl: string | null;
  filterMode: ScannerFilterMode;
  brightness: number; // -40 to 40
  contrast: number; // -40 to 40
}

export interface EducationRow {
  id: string;
  exam: string;
  group: string;
  board: string;
  year: string;
  gpa: string;
}

export type CvTemplateMode = 'job_cv' | 'biodata';

export interface CVData {
  fullName: string;
  fatherName: string;
  motherName: string;
  dob: string;
  nidNo: string;
  religion: string;
  maritalStatus: string;
  nationality: string;
  bloodGroup: string;
  height?: string;
  occupation?: string;
  phone: string;
  email: string;
  presentAddress: string;
  permanentAddress: string;
  careerObjective: string;
  computerSkills: string;
  languages: string;
  experience: string;
  photoUrl: string | null;
  educations: EducationRow[];
}

export interface PosLineItem {
  id: string;
  name: string;
  rate: number;
  qty: number;
}

export interface PosTransaction {
  id: string;
  invoiceNo: string;
  createdAt: string;
  customerName: string;
  customerPhone: string;
  items: PosLineItem[];
  subtotal: number;
  discount: number;
  total: number;
  paid: number;
  due: number;
  paymentMethod: 'Cash' | 'bKash' | 'Nagad';
}

export interface ShopProfile {
  shopName: string;
  tagline: string;
  address: string;
  phone: string;
}
