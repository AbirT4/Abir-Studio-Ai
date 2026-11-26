import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calculator,
  Check,
  Cloud,
  Copy,
  FileText,
  HardDrive,
  ImagePlus,
  Plus,
  Printer,
  Receipt,
  Save,
  Sparkles,
  Trash2,
  Users,
  Wand2,
} from 'lucide-react';
import {
  CloudUserInfo,
  CustomerProfile,
  CVData,
  CvTemplateMode,
  NidOcrData,
  PosLineItem,
  PosTransaction,
  PrintJobPayload,
  ShopProfile,
  UtilityTabId,
} from '../../types/studio';
import { calculateExactAge, formatTakaInWords } from '../../utils/bdHelpers';
import { DEMO_PASSPORT_PORTRAIT_URL } from '../../utils/demoGenerators';
import {
  deleteInvoiceFromCloud,
  fetchInvoicesFromCloud,
  saveInvoiceToCloud,
} from '../../utils/firebaseClient';
import { CashMemoPrintableSheet, CvPrintableSheet } from '../print/PrintableTemplates';

interface ShopUtilitiesModuleProps {
  activeSubTab: UtilityTabId;
  onChangeSubTab: (tab: UtilityTabId) => void;
  importedCvPhoto: string | null;
  onTriggerPrint: (payload: PrintJobPayload) => void;
  cloudUser: CloudUserInfo | null;
  isFirebaseConfigured: boolean;
  onOpenFirebaseSettings: () => void;
  incomingOcrData: NidOcrData | null;
  customerProfiles: CustomerProfile[];
  onSaveCustomerProfile: (
    profile: Omit<CustomerProfile, 'id' | 'updatedAt'>
  ) => Promise<void>;
  onDeleteCustomerProfile: (id: string) => Promise<void>;
}

const STORAGE_TX_KEY = 'abirstudio_pos_transactions_v1';
const STORAGE_SHOP_KEY = 'abirstudio_shop_profile_v1';

const DEFAULT_CV: CVData = {
  fullName: 'MD. ABIR HOSSAIN',
  fatherName: 'Md. Rafiqul Islam',
  motherName: 'Mrs. Anwara Begum',
  dob: '1998-08-15',
  nidNo: '1998261458901',
  religion: 'Islam',
  maritalStatus: 'Unmarried',
  nationality: 'Bangladeshi',
  bloodGroup: 'B+',
  height: "5' 8\"",
  occupation: 'Computer Operator & Executive',
  phone: '+880 1712-345678',
  email: 'abir.hossain@example.com',
  presentAddress: 'House 14, Road 07, Mirpur-10, Dhaka-1216',
  permanentAddress: 'Village: Charpara, Post: Sadar, District: Cumilla',
  careerObjective:
    'To build a challenging career in an esteemed organization where I can apply my analytical abilities, computer proficiency, and dedication to achieve institutional excellence.',
  computerSkills: 'MS Office (Word, Excel, PowerPoint), Bangla & English Typing (40 WPM), Adobe Photoshop, Web Browsing & Online Application Systems.',
  languages: 'Bengali (Native), English (Fluent in Reading, Writing & Speaking).',
  experience: '1 Year experience as Computer Operator & Documentation Assistant.',
  photoUrl: null,
  educations: [
    { id: '1', exam: 'B.B.A (Honours)', group: 'Accounting', board: 'National University', year: '2021', gpa: '3.45 / 4.00' },
    { id: '2', exam: 'H.S.C', group: 'Business Studies', board: 'Dhaka', year: '2017', gpa: '4.58 / 5.00' },
    { id: '3', exam: 'S.S.C', group: 'Business Studies', board: 'Dhaka', year: '2015', gpa: '4.83 / 5.00' },
  ],
};

const QUICK_SERVICES = [
  { name: 'Passport Photo (4 Copies)', rate: 60 },
  { name: 'Passport + Stamp Combo', rate: 100 },
  { name: 'ID Card Print (Both Side)', rate: 30 },
  { name: 'Color Print (Per Page)', rate: 15 },
  { name: 'B&W Photocopy', rate: 3 },
  { name: 'Online Job Application', rate: 150 },
  { name: 'Laminating (A4 / ID)', rate: 30 },
  { name: 'Document Scanning', rate: 20 },
  { name: 'CV Compose & Print', rate: 80 },
];

export const ShopUtilitiesModule: React.FC<ShopUtilitiesModuleProps> = ({
  activeSubTab,
  onChangeSubTab,
  importedCvPhoto,
  onTriggerPrint,
  cloudUser,
  isFirebaseConfigured,
  onOpenFirebaseSettings,
  incomingOcrData,
  customerProfiles,
  onSaveCustomerProfile,
  onDeleteCustomerProfile,
}) => {
  // ---------------- CV BUILDER STATE ----------------
  const [cv, setCv] = useState<CVData>(DEFAULT_CV);
  const [cvTemplate, setCvTemplate] = useState<CvTemplateMode>('job_cv');
  const [targetRole, setTargetRole] = useState('Bank Officer / Govt Office Assistant');
  const [selectedProfileId, setSelectedProfileId] = useState<string>('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSavedToast, setProfileSavedToast] = useState(false);
  const cvPhotoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (importedCvPhoto) {
      setCv((prev) => ({ ...prev, photoUrl: importedCvPhoto }));
    }
  }, [importedCvPhoto]);

  const applyNidOcrToCv = useCallback((ocr: NidOcrData) => {
    setCv((prev) => ({
      ...prev,
      fullName: ocr.nameEn || prev.fullName,
      fatherName: ocr.fatherName || prev.fatherName,
      motherName: ocr.motherName || prev.motherName,
      dob: ocr.dob || prev.dob,
      nidNo: ocr.nidNo || prev.nidNo,
      presentAddress: ocr.address || prev.presentAddress,
      permanentAddress: ocr.address || prev.permanentAddress,
      bloodGroup: ocr.bloodGroup || prev.bloodGroup,
    }));
  }, []);

  useEffect(() => {
    if (incomingOcrData) {
      applyNidOcrToCv(incomingOcrData);
    }
  }, [incomingOcrData, applyNidOcrToCv]);

  const handleCvPhotoUpload = (files: FileList | null) => {
    if (!files || !files[0]) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCv((prev) => ({ ...prev, photoUrl: reader.result as string }));
      }
    };
    reader.readAsDataURL(files[0]);
  };

  // 100% Free Instant Local Role-Based CV Objective & Skills Polish
  const handleLocalPolishCv = () => {
    const role = targetRole.trim() || 'Executive / Office Assistant';
    const rLow = role.toLowerCase();
    let objective = `To build a dynamic and responsible career as a ${role} in a reputed organization where my academic background, computer proficiency, and strong work ethic will contribute effectively to organizational growth.`;
    let skills =
      'MS Word, MS Excel (Formulas & Data Entry), MS PowerPoint, Bangla (Bijoy & Avro) & English Fast Typing, Email Correspondence, and Online Portal Operations.';

    if (rLow.includes('bank') || rLow.includes('account') || rLow.includes('finance')) {
      objective = `To pursue a challenging career in the banking and financial sector as a ${role}, utilizing my analytical skills, accounting fundamentals, and digital banking proficiency to deliver accurate customer and institutional service.`;
      skills =
        'Advanced MS Excel (Financial Modeling, VLOOKUP, Pivot Tables), MS Word, Accounting Software & ERP Basics, Bilingual Typing (Bangla & English), and Digital Documentation.';
    } else if (rLow.includes('teacher') || rLow.includes('lecturer') || rLow.includes('school')) {
      objective = `To serve as a dedicated ${role} in a progressive educational institution, fostering academic excellence, moral discipline, and interactive learning among students.`;
      skills =
        'MS PowerPoint (Multimedia Lesson Preparation), MS Word, MS Excel (Result Sheet Processing), Online Classroom Tools, and Bangla/English Typing.';
    } else if (rLow.includes('computer') || rLow.includes('govt') || rLow.includes('office')) {
      objective = `To render honest, punctual, and accurate service as a ${role} by applying my high-speed Bangla & English typing, official drafting, and modern office automation skills.`;
      skills =
        'MS Office Suite (Word, Excel, PowerPoint), Bangla (Bijoy Bayanno & Avro) 40+ WPM & English 45+ WPM Typing, Official File Management, Scanner/Printer Operation & E-Filing.';
    }

    setCv((prev) => ({
      ...prev,
      occupation: role,
      careerObjective: objective,
      computerSkills: skills,
      languages: 'Bengali (Mother Tongue — Fluent), English (Proficient in Reading, Writing & Official Communication).',
    }));
  };

  const handleSaveCurrentToProfile = async () => {
    setSavingProfile(true);
    try {
      await onSaveCustomerProfile({
        fullName: cv.fullName,
        fatherName: cv.fatherName,
        motherName: cv.motherName,
        dob: cv.dob,
        nidNo: cv.nidNo,
        phone: cv.phone,
        address: cv.presentAddress || cv.permanentAddress,
        bloodGroup: cv.bloodGroup,
      });
      setProfileSavedToast(true);
      setTimeout(() => setProfileSavedToast(false), 2000);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSelectCustomerProfile = (id: string) => {
    setSelectedProfileId(id);
    const found = customerProfiles.find((p) => p.id === id);
    if (!found) return;
    setCv((prev) => ({
      ...prev,
      fullName: found.fullName || prev.fullName,
      fatherName: found.fatherName || prev.fatherName,
      motherName: found.motherName || prev.motherName,
      dob: found.dob || prev.dob,
      nidNo: found.nidNo || prev.nidNo,
      phone: found.phone || prev.phone,
      presentAddress: found.address || prev.presentAddress,
      permanentAddress: found.address || prev.permanentAddress,
      bloodGroup: found.bloodGroup || prev.bloodGroup,
    }));
  };

  const addEduRow = () => {
    setCv((prev) => ({
      ...prev,
      educations: [
        ...prev.educations,
        { id: String(Date.now()), exam: '', group: '', board: '', year: '', gpa: '' },
      ],
    }));
  };

  const updateEduRow = (id: string, key: keyof CVData['educations'][number], val: string) => {
    setCv((prev) => ({
      ...prev,
      educations: prev.educations.map((r) => (r.id === id ? { ...r, [key]: val } : r)),
    }));
  };

  const removeEduRow = (id: string) => {
    setCv((prev) => ({
      ...prev,
      educations: prev.educations.filter((r) => r.id !== id),
    }));
  };

  // ---------------- CALCULATORS STATE ----------------
  const [dobInput, setDobInput] = useState('1998-08-15');
  const [targetDateInput, setTargetDateInput] = useState(() => {
    const d = new Date();
    return d.toISOString().slice(0, 10);
  });
  const ageResult = useMemo(
    () => calculateExactAge(dobInput, targetDateInput),
    [dobInput, targetDateInput]
  );

  const [takaInput, setTakaInput] = useState('125450');
  const takaWords = useMemo(() => formatTakaInWords(takaInput), [takaInput]);
  const [copiedLang, setCopiedLang] = useState<'en' | 'bn' | null>(null);

  const copyText = (text: string, lang: 'en' | 'bn') => {
    navigator.clipboard?.writeText(text);
    setCopiedLang(lang);
    setTimeout(() => setCopiedLang(null), 1500);
  };

  // ---------------- POS CASH MEMO & TRACKER STATE ----------------
  const [shopProfile, setShopProfile] = useState<ShopProfile>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_SHOP_KEY);
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore storage errors
    }
    return {
      shopName: 'AbirStudio AI - Digital Studio Suite',
      tagline: 'Computer Compose · Studio Photography · Online Services',
      address: 'Station Road, Dhaka-1200, Bangladesh',
      phone: '+880 1700-000000',
    };
  });

  const [transactions, setTransactions] = useState<PosTransaction[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_TX_KEY);
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_TX_KEY, JSON.stringify(transactions));
    } catch {
      // ignore
    }
  }, [transactions]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SHOP_KEY, JSON.stringify(shopProfile));
    } catch {
      // ignore
    }
  }, [shopProfile]);

  // Sync POS transactions from Firebase Firestore when authenticated
  useEffect(() => {
    if (!cloudUser?.uid) return;
    let active = true;
    fetchInvoicesFromCloud(cloudUser.uid)
      .then((cloudTxs) => {
        if (!active || cloudTxs.length === 0) return;
        setTransactions((prev) => {
          const map = new Map<string, PosTransaction>();
          for (const t of prev) map.set(t.id, t);
          for (const t of cloudTxs) map.set(t.id, t);
          return Array.from(map.values()).sort((a, b) =>
            b.createdAt.localeCompare(a.createdAt)
          );
        });
      })
      .catch(() => {
        // Fallback silently to localStorage if Firestore rules/network fail
      });
    return () => {
      active = false;
    };
  }, [cloudUser?.uid]);

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [items, setItems] = useState<PosLineItem[]>([
    { id: 'init-1', name: 'Passport Photo (4 Copies)', rate: 60, qty: 1 },
  ]);
  const [discount, setDiscount] = useState(0);
  const [paidInput, setPaidInput] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<'Cash' | 'bKash' | 'Nagad'>('Cash');
  const [ledgerFilter, setLedgerFilter] = useState('');

  const subtotal = useMemo(
    () => items.reduce((sum, it) => sum + it.rate * it.qty, 0),
    [items]
  );
  const netTotal = Math.max(0, subtotal - discount);
  const paidAmount = paidInput === '' ? netTotal : Math.max(0, parseFloat(paidInput) || 0);
  const dueAmount = netTotal - paidAmount;

  const previewReceipt: PosTransaction = useMemo(
    () => ({
      id: 'preview',
      invoiceNo: `INV-${String(transactions.length + 101)}`,
      createdAt: new Date().toISOString(),
      customerName: customerName.trim() || 'Walk-in Customer',
      customerPhone: customerPhone.trim(),
      items,
      subtotal,
      discount,
      total: netTotal,
      paid: paidAmount,
      due: dueAmount,
      paymentMethod,
    }),
    [
      transactions.length,
      customerName,
      customerPhone,
      items,
      subtotal,
      discount,
      netTotal,
      paidAmount,
      dueAmount,
      paymentMethod,
    ]
  );

  const addQuickService = (name: string, rate: number) => {
    setItems((prev) => {
      const existing = prev.find((p) => p.name === name && p.rate === rate);
      if (existing) {
        return prev.map((p) => (p.id === existing.id ? { ...p, qty: p.qty + 1 } : p));
      }
      return [...prev, { id: `${Date.now()}-${Math.random()}`, name, rate, qty: 1 }];
    });
  };

  const handleSaveAndPrintReceipt = (shouldPrint: boolean) => {
    if (items.length === 0) return;
    const savedTx: PosTransaction = {
      ...previewReceipt,
      id: String(Date.now()),
    };
    setTransactions((prev) => [savedTx, ...prev]);

    if (cloudUser?.uid) {
      saveInvoiceToCloud(cloudUser.uid, savedTx).catch(() => {});
    }

    if (shouldPrint) {
      onTriggerPrint({
        type: 'receipt-html',
        receipt: savedTx,
        shopProfile,
      });
    }

    // Reset cart for next customer
    setCustomerName('');
    setCustomerPhone('');
    setItems([]);
    setDiscount(0);
    setPaidInput('');
  };

  const todayStats = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    const todays = transactions.filter((t) => t.createdAt.slice(0, 10) === todayStr);
    const revenue = todays.reduce((s, t) => s + t.total, 0);
    const collected = todays.reduce((s, t) => s + Math.min(t.total, t.paid), 0);
    const due = todays.reduce((s, t) => s + Math.max(0, t.due), 0);
    return { count: todays.length, revenue, collected, due };
  }, [transactions]);

  const filteredLedger = useMemo(() => {
    const q = ledgerFilter.trim().toLowerCase();
    if (!q) return transactions;
    return transactions.filter(
      (t) =>
        t.invoiceNo.toLowerCase().includes(q) ||
        t.customerName.toLowerCase().includes(q) ||
        t.customerPhone.toLowerCase().includes(q)
    );
  }, [transactions, ledgerFilter]);

  return (
    <div className="space-y-4">
      {/* Module Sub-Navigation Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
            Shop Utilities, CV Maker & POS Cash Memo
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            1-Click A4 Job CV · BD Job Age & Taka-in-Words · Studio POS Billing & Daily Revenue Ledger
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => onChangeSubTab('cv')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap ${
              activeSubTab === 'cv'
                ? 'bg-[#0F4C81] text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            CV / Biodata Builder
          </button>
          <button
            type="button"
            onClick={() => onChangeSubTab('calculators')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap ${
              activeSubTab === 'calculators'
                ? 'bg-[#0F4C81] text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
            }`}
          >
            <Calculator className="h-3.5 w-3.5" />
            Age & Taka Words
          </button>
          <button
            type="button"
            onClick={() => onChangeSubTab('pos')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap ${
              activeSubTab === 'pos'
                ? 'bg-[#0F4C81] text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
            }`}
          >
            <Receipt className="h-3.5 w-3.5" />
            POS Cash Memo
          </button>
        </div>
      </div>

      {/* ---------------- SUB-TAB 1: 1-CLICK PRINTABLE CV & BIODATA BUILDER ---------------- */}
      {activeSubTab === 'cv' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
          {/* Left Form (5 cols) */}
          <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setCvTemplate('job_cv')}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                    cvTemplate === 'job_cv'
                      ? 'bg-[#0F4C81] text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Job CV
                </button>
                <button
                  type="button"
                  onClick={() => setCvTemplate('biodata')}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                    cvTemplate === 'biodata'
                      ? 'bg-[#0F4C81] text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Marriage Biodata
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  ref={cvPhotoInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleCvPhotoUpload(e.target.files)}
                />
                <button
                  type="button"
                  onClick={() => cvPhotoInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  Photo
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setCv({ ...DEFAULT_CV, photoUrl: DEMO_PASSPORT_PORTRAIT_URL })
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-[#F4B400]/50 bg-[#F4B400]/15 px-2.5 py-1.5 text-xs font-semibold text-amber-900 dark:text-amber-300 cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Sample
                </button>
              </div>
            </div>

            {/* Saved Customer Profiles */}
            <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-700 dark:bg-slate-800/50">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                  <Users className="h-3.5 w-3.5 text-[#0F4C81] dark:text-[#F4B400]" />
                  Customer Profiles ({customerProfiles.length})
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={savingProfile || !cv.fullName.trim()}
                    onClick={handleSaveCurrentToProfile}
                    className="inline-flex items-center gap-1 rounded-md bg-[#0F4C81] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0c3d68] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    <Save className="h-3 w-3" />
                    {profileSavedToast ? 'Saved!' : 'Save Profile'}
                  </button>
                </div>
              </div>

              {customerProfiles.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <select
                    value={selectedProfileId}
                    onChange={(e) => handleSelectCustomerProfile(e.target.value)}
                    className="flex-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="">Load saved customer profile...</option>
                    {customerProfiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.fullName} {p.nidNo ? `· NID ${p.nidNo}` : ''}
                      </option>
                    ))}
                  </select>
                  {selectedProfileId && (
                    <button
                      type="button"
                      onClick={async () => {
                        await onDeleteCustomerProfile(selectedProfileId);
                        setSelectedProfileId('');
                      }}
                      title="Delete selected customer profile"
                      className="rounded-md border border-red-200 bg-white p-1.5 text-red-500 hover:bg-red-50 dark:border-red-900/40 dark:bg-slate-900 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {(
                [
                  { key: 'fullName', label: 'Full Name', span: true },
                  { key: 'fatherName', label: "Father's Name" },
                  { key: 'motherName', label: "Mother's Name" },
                  { key: 'dob', label: 'Date of Birth' },
                  { key: 'nidNo', label: 'NID / Birth Reg No' },
                  { key: 'occupation', label: 'Occupation / Title' },
                  { key: 'height', label: 'Height (Biodata)' },
                  { key: 'religion', label: 'Religion' },
                  { key: 'maritalStatus', label: 'Marital Status' },
                  { key: 'nationality', label: 'Nationality' },
                  { key: 'bloodGroup', label: 'Blood Group' },
                  { key: 'phone', label: 'Mobile Number' },
                  { key: 'email', label: 'Email Address' },
                  { key: 'presentAddress', label: 'Present Address', span: true },
                  { key: 'permanentAddress', label: 'Permanent Address', span: true },
                ] as const
              ).map((field) => (
                <div key={field.key} className={'span' in field && field.span ? 'sm:col-span-2' : ''}>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    {field.label}
                  </label>
                  <input
                    type={field.key === 'dob' ? 'date' : 'text'}
                    value={cv[field.key] ?? ''}
                    onChange={(e) => setCv((prev) => ({ ...prev, [field.key]: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#0F4C81] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
              ))}
            </div>

            {/* Instant Role-Based Objective & Skills Enhancer */}
            <div className="space-y-2 rounded-lg border border-[#0F4C81]/20 bg-[#0F4C81]/5 p-3 dark:border-[#F4B400]/20 dark:bg-slate-800/70">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[#0F4C81] dark:text-[#F4B400]">
                  Instant Role Objective &amp; Skills Generator
                </span>
                <button
                  type="button"
                  onClick={handleLocalPolishCv}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0c3d68] cursor-pointer whitespace-nowrap"
                >
                  <Wand2 className="h-3.5 w-3.5 text-[#F4B400]" />
                  Auto-Format Objective &amp; Skills
                </button>
              </div>
              <input
                type="text"
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                placeholder="Target Role (e.g. Govt Office Assistant / Bank MTO / Teacher)"
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                {cvTemplate === 'biodata' ? 'About Candidate / Personal Note' : 'Career Objective'}
              </label>
              <textarea
                rows={2}
                value={cv.careerObjective}
                onChange={(e) => setCv((p) => ({ ...p, careerObjective: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#0F4C81] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            {/* Dynamic Education Rows */}
            <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Educational Qualifications
                </span>
                <button
                  type="button"
                  onClick={addEduRow}
                  className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  Add Row
                </button>
              </div>
              <div className="space-y-2">
                {cv.educations.map((row) => (
                  <div
                    key={row.id}
                    className="grid grid-cols-12 gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2 dark:border-slate-700 dark:bg-slate-800/50"
                  >
                    <input
                      placeholder="Exam"
                      value={row.exam}
                      onChange={(e) => updateEduRow(row.id, 'exam', e.target.value)}
                      className="col-span-3 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] dark:border-slate-600 dark:bg-slate-900"
                    />
                    <input
                      placeholder="Group"
                      value={row.group}
                      onChange={(e) => updateEduRow(row.id, 'group', e.target.value)}
                      className="col-span-3 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] dark:border-slate-600 dark:bg-slate-900"
                    />
                    <input
                      placeholder="Board/Univ"
                      value={row.board}
                      onChange={(e) => updateEduRow(row.id, 'board', e.target.value)}
                      className="col-span-3 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] dark:border-slate-600 dark:bg-slate-900"
                    />
                    <input
                      placeholder="Year"
                      value={row.year}
                      onChange={(e) => updateEduRow(row.id, 'year', e.target.value)}
                      className="col-span-1 rounded border border-slate-200 bg-white px-1 py-1 text-[11px] font-mono dark:border-slate-600 dark:bg-slate-900"
                    />
                    <input
                      placeholder="GPA"
                      value={row.gpa}
                      onChange={(e) => updateEduRow(row.id, 'gpa', e.target.value)}
                      className="col-span-1 rounded border border-slate-200 bg-white px-1 py-1 text-[11px] font-mono dark:border-slate-600 dark:bg-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => removeEduRow(row.id)}
                      className="col-span-1 flex items-center justify-center text-red-500 hover:text-red-700 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2.5">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Computer Skills
                </label>
                <input
                  type="text"
                  value={cv.computerSkills}
                  onChange={(e) => setCv((p) => ({ ...p, computerSkills: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Languages
                </label>
                <input
                  type="text"
                  value={cv.languages}
                  onChange={(e) => setCv((p) => ({ ...p, languages: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Work Experience
                </label>
                <input
                  type="text"
                  value={cv.experience}
                  onChange={(e) => setCv((p) => ({ ...p, experience: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>
          </div>

          {/* Right Live A4 CV / Biodata Preview (7 cols) */}
          <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                {cvTemplate === 'biodata'
                  ? 'Live A4 Bangladeshi Marriage Biodata Preview'
                  : 'Live A4 Bangladeshi Job CV Preview'}
              </span>
              <button
                type="button"
                onClick={() =>
                  onTriggerPrint({ type: 'cv-html', cvData: cv, template: cvTemplate })
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3d68] cursor-pointer whitespace-nowrap"
              >
                <Printer className="h-3.5 w-3.5" />
                {cvTemplate === 'biodata' ? 'Print A4 Biodata' : 'Print A4 CV'}
              </button>
            </div>
            <div className="overflow-auto rounded-lg border border-slate-200 bg-slate-100 p-3 dark:border-slate-700 dark:bg-slate-800/60">
              <div className="shadow-sm">
                <CvPrintableSheet data={cv} template={cvTemplate} />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ---------------- SUB-TAB 2: BD JOB AGE CALCULATOR & TAKA IN WORDS ---------------- */}
      {activeSubTab === 'calculators' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 items-start">
          {/* Age Calculator */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
            <div className="border-b border-slate-100 pb-3 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Bangladesh Govt Job Age Calculator
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Calculate exact Years, Months & Days between Date of Birth and Job Circular Target Date
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Applicant Date of Birth
                </label>
                <input
                  type="date"
                  value={dobInput}
                  onChange={(e) => setDobInput(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-mono dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Circular Target Date
                </label>
                <input
                  type="date"
                  value={targetDateInput}
                  onChange={(e) => setTargetDateInput(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-mono dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            {ageResult.isValid ? (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/60">
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="rounded-lg bg-white p-3 border border-slate-200 dark:border-slate-700 dark:bg-slate-900">
                    <div className="text-2xl font-bold font-mono tabular-nums text-[#0F4C81] dark:text-[#F4B400]">
                      {ageResult.years}
                    </div>
                    <div className="text-xs text-slate-500">Years</div>
                  </div>
                  <div className="rounded-lg bg-white p-3 border border-slate-200 dark:border-slate-700 dark:bg-slate-900">
                    <div className="text-2xl font-bold font-mono tabular-nums text-[#0F4C81] dark:text-[#F4B400]">
                      {ageResult.months}
                    </div>
                    <div className="text-xs text-slate-500">Months</div>
                  </div>
                  <div className="rounded-lg bg-white p-3 border border-slate-200 dark:border-slate-700 dark:bg-slate-900">
                    <div className="text-2xl font-bold font-mono tabular-nums text-[#0F4C81] dark:text-[#F4B400]">
                      {ageResult.days}
                    </div>
                    <div className="text-xs text-slate-500">Days</div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <span className="font-mono tabular-nums">
                    Total Days: {ageResult.totalDays.toLocaleString()} days
                  </span>
                  <span className="font-medium">
                    {ageResult.years < 30 || (ageResult.years === 30 && ageResult.months === 0 && ageResult.days === 0)
                      ? 'Eligible under 30 Yr General Limit'
                      : ageResult.years < 32 || (ageResult.years === 32 && ageResult.months === 0 && ageResult.days === 0)
                      ? 'Eligible under 32 Yr Quota / Extended Limit'
                      : 'Above 32 Yr Govt Circular Limit'}
                  </span>
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-300">
                Select a valid Date of Birth earlier than the Circular Target Date.
              </div>
            )}
          </div>

          {/* Taka-in-Words Converter */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
            <div className="border-b border-slate-100 pb-3 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                BDT Taka-in-Words Converter (English & বাংলা)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                South Asian Lakh / Crore system for bank cheques, invoices & office memos
              </p>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Amount in BDT (৳)
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={takaInput}
                onChange={(e) => setTakaInput(e.target.value)}
                placeholder="e.g. 125450"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-base font-mono font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div className="space-y-3">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60">
                <div className="mb-1 flex items-center justify-between text-xs text-slate-500">
                  <span>Formatted BDT</span>
                  <span className="font-mono font-semibold text-[#0F4C81] dark:text-[#F4B400]">
                    {takaWords.formattedBDT}
                  </span>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60">
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    English Words (Cheque / Invoice)
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText(takaWords.english, 'en')}
                    className="inline-flex items-center gap-1 text-xs text-[#0F4C81] hover:underline dark:text-[#F4B400] cursor-pointer"
                  >
                    {copiedLang === 'en' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedLang === 'en' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <p className="text-sm font-medium text-slate-900 dark:text-white">
                  {takaWords.english}
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60">
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    বাংলায় কথায় (Bengali Words)
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText(takaWords.bengali, 'bn')}
                    className="inline-flex items-center gap-1 text-xs text-[#0F4C81] hover:underline dark:text-[#F4B400] cursor-pointer"
                  >
                    {copiedLang === 'bn' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedLang === 'bn' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <p className="text-sm font-medium text-slate-900 dark:text-white">
                  {takaWords.bengali}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ---------------- SUB-TAB 3: POS CASH MEMO & DAILY INCOME TRACKER ---------------- */}
      {activeSubTab === 'pos' && (
        <div className="space-y-4">
          {/* Today's Revenue Summary Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs text-slate-500 dark:text-slate-400">Today&apos;s Revenue</div>
              <div className="mt-1 text-xl font-bold font-mono tabular-nums text-[#0F4C81] dark:text-[#F4B400]">
                ৳ {todayStats.revenue.toLocaleString()}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs text-slate-500 dark:text-slate-400">Cash / Wallet Collected</div>
              <div className="mt-1 text-xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                ৳ {todayStats.collected.toLocaleString()}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs text-slate-500 dark:text-slate-400">Customer Due</div>
              <div className="mt-1 text-xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">
                ৳ {todayStats.due.toLocaleString()}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs text-slate-500 dark:text-slate-400">Today&apos;s Memos</div>
              <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {todayStats.count}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
            {/* Left: POS Billing Builder (7 cols) */}
            <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 space-y-4">
              {/* Quick Services */}
              <div>
                <label className="mb-2 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Quick Studio & Computer Shop Services
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_SERVICES.map((srv) => (
                    <button
                      key={srv.name}
                      type="button"
                      onClick={() => addQuickService(srv.name, srv.rate)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-[#0F4C81] hover:bg-[#0F4C81]/5 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                    >
                      + {srv.name} <span className="font-mono text-[#0F4C81] dark:text-[#F4B400]">৳{srv.rate}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Customer & Cloud Sync Details */}
              <div className="space-y-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    {cloudUser ? (
                      <>
                        <Cloud className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>Synced to Firestore ({cloudUser.email || 'Google Account'})</span>
                      </>
                    ) : (
                      <>
                        <HardDrive className="h-3.5 w-3.5 text-slate-500" />
                        <span>
                          {isFirebaseConfigured
                            ? 'Firebase ready — Sign in to enable cloud invoice history'
                            : 'Saved locally in browser storage'}
                        </span>
                      </>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={onOpenFirebaseSettings}
                    className="text-[11px] font-semibold text-[#0F4C81] hover:underline dark:text-[#F4B400] cursor-pointer whitespace-nowrap"
                  >
                    {cloudUser ? 'Cloud Settings' : 'Connect Firebase'}
                  </button>
                </div>

                {customerProfiles.length > 0 && (
                  <select
                    value=""
                    onChange={(e) => {
                      const found = customerProfiles.find((c) => c.id === e.target.value);
                      if (found) {
                        setCustomerName(found.fullName);
                        setCustomerPhone(found.phone);
                      }
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <option value="">Quick-fill from Saved Customer Profile...</option>
                    {customerProfiles.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.fullName} {c.phone ? `(${c.phone})` : ''}
                      </option>
                    ))}
                  </select>
                )}

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <input
                    type="text"
                    placeholder="Customer Name (optional)"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <input
                    type="text"
                    placeholder="Customer Phone (optional)"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              {/* Line Items Table */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Invoice Items
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setItems((prev) => [
                        ...prev,
                        { id: String(Date.now()), name: 'Custom Service', rate: 50, qty: 1 },
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                  >
                    <Plus className="h-3 w-3" />
                    Add Custom Item
                  </button>
                </div>

                {items.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-300 py-6 text-center text-xs text-slate-500 dark:border-slate-700">
                    Click a Quick Service button above to start building a Cash Memo.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {items.map((item) => (
                      <div
                        key={item.id}
                        className="grid grid-cols-12 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2 dark:border-slate-700 dark:bg-slate-800/50"
                      >
                        <input
                          value={item.name}
                          onChange={(e) =>
                            setItems((p) =>
                              p.map((x) => (x.id === item.id ? { ...x, name: e.target.value } : x))
                            )
                          }
                          className="col-span-5 rounded border border-slate-200 bg-white px-2 py-1 text-xs dark:border-slate-600 dark:bg-slate-900"
                        />
                        <div className="col-span-2 flex items-center gap-1">
                          <span className="text-[11px] text-slate-400">৳</span>
                          <input
                            type="number"
                            min={0}
                            value={item.rate}
                            onChange={(e) =>
                              setItems((p) =>
                                p.map((x) =>
                                  x.id === item.id
                                    ? { ...x, rate: Math.max(0, parseFloat(e.target.value) || 0) }
                                    : x
                                )
                              )
                            }
                            className="w-full rounded border border-slate-200 bg-white px-1.5 py-1 text-xs font-mono tabular-nums dark:border-slate-600 dark:bg-slate-900"
                          />
                        </div>
                        <input
                          type="number"
                          min={1}
                          value={item.qty}
                          onChange={(e) =>
                            setItems((p) =>
                              p.map((x) =>
                                x.id === item.id
                                  ? { ...x, qty: Math.max(1, parseInt(e.target.value || '1', 10)) }
                                  : x
                              )
                            )
                          }
                          className="col-span-2 rounded border border-slate-200 bg-white px-1.5 py-1 text-center text-xs font-mono tabular-nums dark:border-slate-600 dark:bg-slate-900"
                        />
                        <div className="col-span-2 text-right font-mono text-xs font-semibold tabular-nums">
                          ৳{(item.rate * item.qty).toFixed(0)}
                        </div>
                        <button
                          type="button"
                          onClick={() => setItems((p) => p.filter((x) => x.id !== item.id))}
                          className="col-span-1 flex justify-center text-red-500 hover:text-red-700 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Payment & Totals Controls */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 border-t border-slate-100 pt-3 dark:border-slate-800">
                <div>
                  <label className="mb-1 block text-[11px] text-slate-500">Discount (৳)</label>
                  <input
                    type="number"
                    min={0}
                    value={discount}
                    onChange={(e) => setDiscount(Math.max(0, parseFloat(e.target.value) || 0))}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-500">Paid Amount (৳)</label>
                  <input
                    type="number"
                    min={0}
                    placeholder={String(netTotal)}
                    value={paidInput}
                    onChange={(e) => setPaidInput(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-500">Method</label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as 'Cash' | 'bKash' | 'Nagad')}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="Cash">Cash</option>
                    <option value="bKash">bKash</option>
                    <option value="Nagad">Nagad</option>
                  </select>
                </div>
                <div className="flex flex-col justify-end text-right">
                  <div className="text-[11px] text-slate-500">
                    {dueAmount > 0 ? 'Balance Due' : 'Net Total'}
                  </div>
                  <div className="text-base font-bold font-mono tabular-nums text-[#0F4C81] dark:text-[#F4B400]">
                    ৳ {netTotal.toFixed(0)}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={items.length === 0}
                  onClick={() => handleSaveAndPrintReceipt(true)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0c3d68] disabled:opacity-50 cursor-pointer"
                >
                  <Printer className="h-4 w-4" />
                  Save & Print Cash Memo
                </button>
                <button
                  type="button"
                  disabled={items.length === 0}
                  onClick={() => handleSaveAndPrintReceipt(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Save Entry Only
                </button>
              </div>
            </div>

            {/* Right: Live Branded Cash Memo Preview (5 cols) */}
            <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5 dark:border-slate-800">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Live Printable Cash Memo
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={shopProfile.address}
                    onChange={(e) => setShopProfile((p) => ({ ...p, address: e.target.value }))}
                    placeholder="Shop address..."
                    className="w-36 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-800"
                  />
                  <button
                    type="button"
                    disabled={items.length === 0}
                    onClick={() =>
                      onTriggerPrint({
                        type: 'receipt-html',
                        receipt: previewReceipt,
                        shopProfile,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-md bg-[#0F4C81] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0c3d68] disabled:opacity-45 cursor-pointer whitespace-nowrap"
                  >
                    <Printer className="h-3 w-3 text-[#F4B400]" />
                    Direct Print
                  </button>
                </div>
              </div>
              <div className="overflow-auto rounded-lg bg-slate-100 p-2 dark:bg-slate-800/60">
                <CashMemoPrintableSheet receipt={previewReceipt} shopProfile={shopProfile} />
              </div>
            </div>
          </div>

          {/* Daily Income Tracker Ledger */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Daily Income Tracker & Saved Memos
              </h3>
              <input
                type="text"
                placeholder="Search invoice # or customer..."
                value={ledgerFilter}
                onChange={(e) => setLedgerFilter(e.target.value)}
                className="w-56 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            {filteredLedger.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500 dark:border-slate-700">
                No saved cash memos yet. Save an invoice above to track daily studio income.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-700">
                      <th className="py-2 px-2 font-medium">Memo #</th>
                      <th className="py-2 px-2 font-medium">Date & Time</th>
                      <th className="py-2 px-2 font-medium">Customer</th>
                      <th className="py-2 px-2 font-medium">Method</th>
                      <th className="py-2 px-2 text-right font-medium">Total</th>
                      <th className="py-2 px-2 text-right font-medium">Due</th>
                      <th className="py-2 px-2 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLedger.map((tx) => (
                      <tr
                        key={tx.id}
                        className="border-b border-slate-100 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40"
                      >
                        <td className="py-2 px-2 font-mono font-semibold text-[#0F4C81] dark:text-[#F4B400]">
                          {tx.invoiceNo}
                        </td>
                        <td className="py-2 px-2 font-mono text-slate-500">
                          {new Date(tx.createdAt).toLocaleString('en-BD', {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                        </td>
                        <td className="py-2 px-2 font-medium text-slate-800 dark:text-slate-200">
                          {tx.customerName}
                        </td>
                        <td className="py-2 px-2 text-slate-600 dark:text-slate-300">
                          {tx.paymentMethod}
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold">
                          ৳{tx.total.toFixed(0)}
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums text-amber-600">
                          {tx.due > 0 ? `৳${tx.due.toFixed(0)}` : '—'}
                        </td>
                        <td className="py-2 px-2 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                onTriggerPrint({
                                  type: 'receipt-html',
                                  receipt: tx,
                                  shopProfile,
                                })
                              }
                              className="text-[#0F4C81] hover:underline dark:text-[#F4B400] cursor-pointer"
                            >
                              Reprint
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setTransactions((prev) => prev.filter((x) => x.id !== tx.id));
                                if (cloudUser?.uid) {
                                  deleteInvoiceFromCloud(cloudUser.uid, tx.id).catch(() => {});
                                }
                              }}
                              className="text-red-500 hover:text-red-700 cursor-pointer"
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
