import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CreditCard,
  FileCheck2,
  Menu,
  Moon,
  Receipt,
  ScanLine,
  Settings,
  Store,
  Sun,
  X,
} from 'lucide-react';
import {
  CloudUserInfo,
  CustomerProfile,
  FirebaseConfigData,
  ModuleId,
  NidOcrData,
  PrintJobPayload,
  UtilityTabId,
} from './types/studio';
import { PassportStudioModule } from './components/modules/PassportStudioModule';
import { IdScannerModule } from './components/modules/IdScannerModule';
import { A4DocumentScannerModule } from './components/modules/A4DocumentScannerModule';
import { TeletalkResizerModule } from './components/modules/TeletalkResizerModule';
import { ShopUtilitiesModule } from './components/modules/ShopUtilitiesModule';
import { FirebaseSettingsModal } from './components/modals/FirebaseSettingsModal';
import { DirectPrintModal } from './components/modals/DirectPrintModal';
import {
  CashMemoPrintableSheet,
  CvPrintableSheet,
} from './components/print/PrintableTemplates';
import {
  printHtmlContentDirect,
  printSheetImageDirect,
} from './utils/directPrint';
import {
  deleteCustomerProfileFromCloud,
  fetchCustomerProfilesFromCloud,
  initFirebaseFromConfig,
  loadStoredFirebaseConfig,
  saveCustomerProfileToCloud,
  saveFirebaseConfig,
  signInWithGoogleCloud,
  signOutCloud,
  subscribeAuthChanges,
} from './utils/firebaseClient';

const STORAGE_CUSTOMERS_KEY = 'abirstudio_customers_v1';

const NAV_ITEMS: Array<{
  id: ModuleId;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'passport',
    label: 'Passport & Stamp AI',
    shortLabel: 'Passport',
    icon: Camera,
  },
  {
    id: 'idscanner',
    label: 'Smart ID Scanner Pro',
    shortLabel: 'ID Scan',
    icon: CreditCard,
  },
  {
    id: 'a4scanner',
    label: 'A4 Page Scanner',
    shortLabel: 'A4 Scan',
    icon: ScanLine,
  },
  {
    id: 'teletalk',
    label: 'Govt Job Resizer',
    shortLabel: 'Teletalk',
    icon: FileCheck2,
  },
  {
    id: 'utilities',
    label: 'Shop, CV & Cash Memo',
    shortLabel: 'Utilities',
    icon: Store,
  },
];

export default function App() {
  const [activeModule, setActiveModule] = useState<ModuleId>('passport');
  const [utilitySubTab, setUtilitySubTab] = useState<UtilityTabId>('cv');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [importedCvPhoto, setImportedCvPhoto] = useState<string | null>(null);
  const [extractedNidOcr, setExtractedNidOcr] = useState<NidOcrData | null>(null);
  const [printJob, setPrintJob] = useState<PrintJobPayload | null>(null);
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const printPortalRef = useRef<HTMLDivElement | null>(null);

  // Firebase Auth + Firestore Cloud Sync state (automatic localStorage fallback)
  const [firebaseConfig, setFirebaseConfig] = useState<FirebaseConfigData | null>(() =>
    loadStoredFirebaseConfig()
  );
  const [cloudUser, setCloudUser] = useState<CloudUserInfo | null>(null);
  const [firebaseModalOpen, setFirebaseModalOpen] = useState(false);

  const [customerProfiles, setCustomerProfiles] = useState<CustomerProfile[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_CUSTOMERS_KEY);
      if (raw) return JSON.parse(raw);
    } catch {
      // ignore
    }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CUSTOMERS_KEY, JSON.stringify(customerProfiles));
    } catch {
      // ignore
    }
  }, [customerProfiles]);

  // Initialize stored Firebase config on mount and subscribe to auth state
  useEffect(() => {
    if (!firebaseConfig) {
      setCloudUser(null);
      return;
    }
    let unsubscribe = () => {};
    let cancelled = false;
    initFirebaseFromConfig(firebaseConfig)
      .then(() => {
        if (cancelled) return;
        unsubscribe = subscribeAuthChanges((user) => {
          setCloudUser(user);
        });
      })
      .catch(() => {
        // Ignore invalid config; localStorage fallback keeps running
      });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [firebaseConfig]);

  // Load saved customer profiles from Firestore when signed in
  useEffect(() => {
    if (!cloudUser?.uid) return;
    let active = true;
    fetchCustomerProfilesFromCloud(cloudUser.uid)
      .then((cloudList) => {
        if (!active || cloudList.length === 0) return;
        setCustomerProfiles((prev) => {
          const map = new Map<string, CustomerProfile>();
          for (const p of prev) map.set(p.id, p);
          for (const p of cloudList) map.set(p.id, p);
          return Array.from(map.values()).sort((a, b) =>
            b.updatedAt.localeCompare(a.updatedAt)
          );
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [cloudUser?.uid]);

  const handleSaveFirebaseConfig = async (cfg: FirebaseConfigData) => {
    await initFirebaseFromConfig(cfg);
    saveFirebaseConfig(cfg);
    setFirebaseConfig(cfg);
  };

  const handleDisconnectFirebase = async () => {
    await signOutCloud().catch(() => {});
    saveFirebaseConfig(null);
    setFirebaseConfig(null);
    setCloudUser(null);
  };

  const handleSaveCustomerProfile = async (
    profileData: Omit<CustomerProfile, 'id' | 'updatedAt'>
  ) => {
    const profile: CustomerProfile = {
      ...profileData,
      id: profileData.nidNo
        ? `nid_${profileData.nidNo.replace(/[^a-zA-Z0-9_-]/g, '')}`
        : `cust_${Date.now()}`,
      updatedAt: new Date().toISOString(),
    };
    setCustomerProfiles((prev) => [
      profile,
      ...prev.filter((p) => p.id !== profile.id),
    ]);
    if (cloudUser?.uid) {
      await saveCustomerProfileToCloud(cloudUser.uid, profile).catch(() => {});
    }
  };

  const handleDeleteCustomerProfile = async (id: string) => {
    setCustomerProfiles((prev) => prev.filter((p) => p.id !== id));
    if (cloudUser?.uid) {
      await deleteCustomerProfileFromCloud(cloudUser.uid, id).catch(() => {});
    }
  };

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('abirstudio_theme');
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
    } catch {
      // ignore
    }
    return false;
  });

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('abirstudio_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [darkMode]);

  // Execute direct print with exact @page size injection + isolated print iframe + auto fallback
  const executeDirectPrint = useCallback(async (payload: PrintJobPayload, allowModalFallback: boolean) => {
    let styleEl = document.getElementById('abirstudio-dynamic-page') as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'abirstudio-dynamic-page';
      document.head.appendChild(styleEl);
    }

    if (payload.type === 'sheet-image' && payload.pageSize === '4R') {
      styleEl.textContent = '@page { size: 4in 6in; margin: 0; }';
    } else if (payload.type === 'sheet-image') {
      styleEl.textContent = '@page { size: A4 portrait; margin: 0; }';
    } else {
      styleEl.textContent = '@page { size: A4 portrait; margin: 10mm; }';
    }

    let openedNativeDialog = false;

    if (payload.type === 'sheet-image') {
      const res = await printSheetImageDirect(
        payload.dataUrl,
        payload.pageSize,
        payload.title
      );
      openedNativeDialog = res.openedNativeDialog;
    } else {
      // Wait for React to commit the print portal DOM before cloning HTML into the print iframe
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      );
      const html = printPortalRef.current?.innerHTML || '';
      const docTitle =
        payload.type === 'cv-html'
          ? payload.template === 'biodata'
            ? 'Marriage Biodata'
            : 'Curriculum Vitae'
          : `Cash Memo #${payload.receipt.invoiceNo}`;

      if (html.trim()) {
        const res = await printHtmlContentDirect(html, docTitle, 10);
        openedNativeDialog = res.openedNativeDialog;
      }
    }

    // Fallback to top-level window.print() if hidden iframe print did not open a native dialog
    if (!openedNativeDialog) {
      try {
        const t0 = performance.now();
        window.focus();
        window.print();
        if (performance.now() - t0 > 80) {
          openedNativeDialog = true;
        }
      } catch {
        // Ignore if sandboxed iframe suppresses window.print()
      }
    }

    // If embedded preview sandbox suppressed native print(), open Direct Print Studio Modal
    if (!openedNativeDialog && allowModalFallback) {
      setPrintModalOpen(true);
    }
  }, []);

  const handleTriggerPrint = useCallback(
    (payload: PrintJobPayload) => {
      setPrintJob(payload);
      void executeDirectPrint(payload, true);
    },
    [executeDirectPrint]
  );

  const handleUseInCv = (dataUrl: string) => {
    setImportedCvPhoto(dataUrl);
    setActiveModule('utilities');
    setUtilitySubTab('cv');
  };

  return (
    <>
      {/* SCREEN UI SHELL (Hidden during @media print) */}
      <div className="no-print flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        {/* Desktop Collapsible Sidebar */}
        <aside
          className={`hidden md:flex flex-col border-r border-slate-200 bg-white transition-all duration-200 dark:border-slate-800 dark:bg-slate-900 shrink-0 ${
            sidebarCollapsed ? 'w-[68px]' : 'w-[244px]'
          }`}
        >
          {/* Brand Crest */}
          <div className="flex h-14 items-center justify-between border-b border-slate-200 px-3.5 dark:border-slate-800">
            <div className="flex items-center gap-2.5 overflow-hidden">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0F4C81] text-sm font-bold text-[#F4B400]">
                AS
              </div>
              {!sidebarCollapsed && (
                <div className="min-w-0">
                  <div className="truncate font-display text-sm font-bold tracking-tight text-slate-900 dark:text-white">
                    AbirStudio AI
                  </div>
                  <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                    Digital Studio Suite
                  </div>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
              title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {sidebarCollapsed ? (
                <ChevronRight className="h-4 w-4" />
              ) : (
                <ChevronLeft className="h-4 w-4" />
              )}
            </button>
          </div>

          {/* Navigation Items */}
          <nav className="flex-1 space-y-1 p-2.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeModule === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveModule(item.id)}
                  title={item.label}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-[#0F4C81] text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                  } ${sidebarCollapsed ? 'justify-center px-0' : ''}`}
                >
                  <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-[#F4B400]' : ''}`} />
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                </button>
              );
            })}
          </nav>

          {/* Sidebar Settings & Cloud Sync Footer */}
          <div className="border-t border-slate-200 p-2.5 space-y-2 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setFirebaseModalOpen(true)}
              title="Firebase Cloud & Account Settings"
              className={`flex w-full items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap ${
                sidebarCollapsed ? 'justify-center px-0' : ''
              }`}
            >
              {cloudUser ? (
                <Cloud className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Settings className="h-4 w-4 shrink-0 text-[#0F4C81] dark:text-[#F4B400]" />
              )}
              {!sidebarCollapsed && (
                <span className="truncate">
                  {cloudUser ? 'Cloud Synced' : 'Firebase Settings'}
                </span>
              )}
            </button>

            {!sidebarCollapsed && (
              <div className="px-1 text-[11px] text-slate-500 dark:text-slate-400">
                <div className="font-medium text-slate-700 dark:text-slate-300">
                  Bangladesh Studio Suite
                </div>
                <div className="mt-0.5">100% Free Local · 300 DPI · CR80</div>
              </div>
            )}
          </div>
        </aside>

        {/* Mobile Drawer Navigation */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 flex md:hidden">
            <div
              className="fixed inset-0 bg-slate-950/60"
              onClick={() => setMobileMenuOpen(false)}
            />
            <div className="relative z-10 flex w-64 flex-col bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
              <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4 dark:border-slate-800">
                <span className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  AbirStudio AI
                </span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-md p-1 text-slate-500"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <nav className="flex-1 space-y-1 p-3">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeModule === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveModule(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-xs font-medium ${
                        isActive
                          ? 'bg-[#0F4C81] text-white'
                          : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
              <div className="border-t border-slate-200 p-3 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setFirebaseModalOpen(true);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                >
                  <Settings className="h-4 w-4 text-[#0F4C81] dark:text-[#F4B400]" />
                  <span>{cloudUser ? 'Cloud Sync Settings' : 'Firebase Settings'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Main Content Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top Bar */}
          <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-xs dark:border-slate-800 dark:bg-slate-900/95">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 md:hidden dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Menu className="h-5 w-5" />
              </button>
              <h1 className="truncate font-display text-sm sm:text-base font-bold tracking-tight text-slate-900 dark:text-white">
                AbirStudio AI - Digital Studio Suite
              </h1>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setActiveModule('utilities');
                  setUtilitySubTab('pos');
                }}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Receipt className="h-3.5 w-3.5 text-[#0F4C81] dark:text-[#F4B400]" />
                Quick Cash Memo
              </button>

              <button
                type="button"
                onClick={() => setDarkMode((d) => !d)}
                aria-label="Toggle color theme"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-amber-300 dark:hover:bg-slate-700 cursor-pointer"
              >
                {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
            </div>
          </header>

          {/* Active Module Viewport (keep mounted or conditionally visible so user work isn't lost when switching tabs!) */}
          <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-5">
            <div className={activeModule === 'passport' ? 'block' : 'hidden'}>
              <PassportStudioModule
                onTriggerPrint={handleTriggerPrint}
                onUseInCv={handleUseInCv}
              />
            </div>

            <div className={activeModule === 'idscanner' ? 'block' : 'hidden'}>
              <IdScannerModule
                onTriggerPrint={handleTriggerPrint}
                onNidExtractedToCv={(ocr) => {
                  setExtractedNidOcr(ocr);
                  setActiveModule('utilities');
                  setUtilitySubTab('cv');
                }}
                onSaveCustomerProfile={(ocr) => {
                  handleSaveCustomerProfile({
                    fullName: ocr.nameEn || ocr.nameBn || 'NID Customer',
                    fatherName: ocr.fatherName,
                    motherName: ocr.motherName,
                    dob: ocr.dob,
                    nidNo: ocr.nidNo,
                    phone: '',
                    address: ocr.address,
                    bloodGroup: ocr.bloodGroup,
                  });
                }}
              />
            </div>

            <div className={activeModule === 'a4scanner' ? 'block' : 'hidden'}>
              <A4DocumentScannerModule onTriggerPrint={handleTriggerPrint} />
            </div>

            <div className={activeModule === 'teletalk' ? 'block' : 'hidden'}>
              <TeletalkResizerModule onTriggerPrint={handleTriggerPrint} />
            </div>

            <div className={activeModule === 'utilities' ? 'block' : 'hidden'}>
              <ShopUtilitiesModule
                activeSubTab={utilitySubTab}
                onChangeSubTab={setUtilitySubTab}
                importedCvPhoto={importedCvPhoto}
                onTriggerPrint={handleTriggerPrint}
                cloudUser={cloudUser}
                isFirebaseConfigured={Boolean(firebaseConfig)}
                onOpenFirebaseSettings={() => setFirebaseModalOpen(true)}
                incomingOcrData={extractedNidOcr}
                customerProfiles={customerProfiles}
                onSaveCustomerProfile={handleSaveCustomerProfile}
                onDeleteCustomerProfile={handleDeleteCustomerProfile}
              />
            </div>
          </main>
        </div>
      </div>

      {/* Firebase Settings & Google Sign-In Modal */}
      <FirebaseSettingsModal
        open={firebaseModalOpen}
        onClose={() => setFirebaseModalOpen(false)}
        config={firebaseConfig}
        cloudUser={cloudUser}
        onSaveConfig={handleSaveFirebaseConfig}
        onDisconnectConfig={handleDisconnectFirebase}
        onGoogleSignIn={async () => {
          const user = await signInWithGoogleCloud();
          setCloudUser(user);
        }}
        onSignOut={async () => {
          await signOutCloud();
          setCloudUser(null);
        }}
      />

      {/* Direct Print Preview & Auto-Print PDF Fallback Modal */}
      <DirectPrintModal
        open={printModalOpen}
        job={printJob}
        onClose={() => setPrintModalOpen(false)}
        onRetryDirectPrint={async () => {
          if (printJob) {
            await executeDirectPrint(printJob, false);
          }
        }}
      />

      {/* DEDICATED @media print PORTAL (Eagerly decoded off-screen; full-page isolated on print) */}
      <div
        ref={printPortalRef}
        className="print-portal print-only bg-white"
      >
        {printJob?.type === 'sheet-image' && (
          <img
            src={printJob.dataUrl}
            alt={printJob.title}
            style={{
              width: printJob.pageSize === '4R' ? '4in' : '210mm',
              height: printJob.pageSize === '4R' ? '6in' : '297mm',
              display: 'block',
              objectFit: 'contain',
              margin: 0,
              padding: 0,
            }}
          />
        )}
        {printJob?.type === 'cv-html' && (
          <CvPrintableSheet data={printJob.cvData} template={printJob.template} />
        )}
        {printJob?.type === 'receipt-html' && (
          <div className="pt-4">
            <CashMemoPrintableSheet
              receipt={printJob.receipt}
              shopProfile={printJob.shopProfile}
            />
          </div>
        )}
      </div>
    </>
  );
}
