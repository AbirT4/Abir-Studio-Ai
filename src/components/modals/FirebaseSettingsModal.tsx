import React, { useState } from 'react';
import { Cloud, LogIn, LogOut, Trash2, X } from 'lucide-react';
import { CloudUserInfo, FirebaseConfigData } from '../../types/studio';

interface FirebaseSettingsModalProps {
  open: boolean;
  onClose: () => void;
  config: FirebaseConfigData | null;
  cloudUser: CloudUserInfo | null;
  onSaveConfig: (cfg: FirebaseConfigData) => Promise<void>;
  onDisconnectConfig: () => Promise<void>;
  onGoogleSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

/**
 * Parses either valid JSON or a pasted Firebase Console JS object snippet.
 */
function parseFirebaseSnippet(raw: string): FirebaseConfigData {
  const trimmed = raw.trim();
  // Strip `const firebaseConfig =` or trailing `;` if pasted directly from Firebase Console
  const objMatch = trimmed.match(/\{[\s\S]*\}/);
  if (!objMatch) {
    throw new Error('Could not find a valid { ... } configuration object.');
  }
  const block = objMatch[0];
  try {
    const parsed = JSON.parse(block);
    if (!parsed.apiKey || !parsed.projectId) {
      throw new Error('Missing apiKey or projectId.');
    }
    return parsed;
  } catch {
    // Convert unquoted JS keys (apiKey: "...") to valid JSON
    const normalized = block
      .replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":')
      .replace(/'/g, '"')
      .replace(/,\s*}/g, '}');
    const parsed = JSON.parse(normalized);
    if (!parsed.apiKey || !parsed.projectId) {
      throw new Error('Missing apiKey or projectId.');
    }
    return parsed;
  }
}

export const FirebaseSettingsModal: React.FC<FirebaseSettingsModalProps> = ({
  open,
  onClose,
  config,
  cloudUser,
  onSaveConfig,
  onDisconnectConfig,
  onGoogleSignIn,
  onSignOut,
}) => {
  const [snippet, setSnippet] = useState(() =>
    config ? JSON.stringify(config, null, 2) : ''
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  if (!open) return null;

  const handleSave = async () => {
    setError(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const parsed = parseFirebaseSnippet(snippet);
      await onSaveConfig(parsed);
      setSuccessMsg('Firebase initialized. You can now sign in with Google.');
    } catch (err: any) {
      setError(err?.message || 'Invalid Firebase configuration.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignIn = async () => {
    setError(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      await onGoogleSignIn();
      setSuccessMsg('Signed in with Google. Cloud sync is now active.');
    } catch (err: any) {
      setError(err?.message || 'Google Sign-In failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-slate-900 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Cloud className="h-4 w-4 text-[#0F4C81] dark:text-[#F4B400]" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Firebase Cloud Sync & Google Sign-In
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          Paste your Firebase web app <code className="font-mono">firebaseConfig</code> object below to enable Google Sign-In, Cloud Invoice History, and Saved Customer Profiles. Without Firebase, all data automatically syncs to browser <code className="font-mono">localStorage</code>.
        </p>

        {/* Auth Status Box */}
        {config && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60">
            {cloudUser ? (
              <>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    Connected · {cloudUser.displayName || 'Shop Owner'}
                  </div>
                  <div className="truncate text-[11px] font-mono text-slate-500">
                    {cloudUser.email}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </button>
              </>
            ) : (
              <>
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  Project <span className="font-mono font-semibold">{config.projectId}</span> ready
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSignIn}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3d68] disabled:opacity-50 cursor-pointer"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Sign In with Google
                </button>
              </>
            )}
          </div>
        )}

        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-200">
            Firebase Config JSON / Snippet
          </label>
          <textarea
            rows={7}
            value={snippet}
            onChange={(e) => setSnippet(e.target.value)}
            placeholder={`{\n  "apiKey": "...",\n  "authDomain": "...",\n  "projectId": "...",\n  "appId": "..."\n}`}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-slate-900 focus:border-[#0F4C81] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
            {error}
          </div>
        )}
        {successMsg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-300">
            {successMsg}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {config ? (
            <button
              type="button"
              onClick={async () => {
                await onDisconnectConfig();
                setSnippet('');
                setSuccessMsg('Disconnected Firebase. Switched to local storage mode.');
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50 dark:border-red-900/40 dark:text-red-400 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Remove Config
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200 cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              disabled={busy || !snippet.trim()}
              onClick={handleSave}
              className="rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3d68] disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Connecting...' : 'Save & Initialize'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
