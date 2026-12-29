import React, { useEffect, useState } from 'react';
import { Loader2, Lock, X } from 'lucide-react';
import { FIREBASE_PROJECT_ID } from '../../lib/firebase';

interface LoginModalProps {
  onClose: () => void;
  onSubmit: (username: string, password: string) => Promise<void>;
  subtitle?: string;
}

export const LoginModal: React.FC<LoginModalProps> = ({
  onClose,
  onSubmit,
  subtitle = 'Sign in with your archive username and password to edit profiles and add relatives.',
}) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError('Please enter both your username and password.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit(username, password);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
      setBusy(false);
    }
  };

  const isSetupHint =
    error !== null &&
    (error.includes('not yet enabled') || error.includes('not been created'));

  return (
    <div
      className="fixed inset-0 z-[130] bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-[#E5DEC9] dark:border-[#2F2A24] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Lock className="w-4 h-4 text-[#78350F] dark:text-[#D4A373]" />
            <h2 className="font-serif text-2xl font-semibold text-[#1C1917] dark:text-[#F2ECE1]">
              Archive Sign In
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 -mr-2 rounded-lg text-[#57534E] dark:text-[#ADA59A] hover:bg-[#EFEAE0] dark:hover:bg-[#2A2521] cursor-pointer"
            aria-label="Close sign in dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <p className="text-xs text-[#57534E] dark:text-[#ADA59A] leading-relaxed">
            {subtitle}
          </p>

          <div>
            <label
              htmlFor="login-username"
              className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1.5"
            >
              Username
            </label>
            <input
              id="login-username"
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="admin or Hambling"
              className="w-full px-3.5 py-3 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm text-[#1C1917] dark:text-[#F2ECE1] focus:outline-none focus:ring-2 focus:ring-[#1B4332] dark:focus:ring-[#52B788]"
            />
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1.5"
            >
              Password
            </label>
            <input
              id="login-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              className="w-full px-3.5 py-3 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm text-[#1C1917] dark:text-[#F2ECE1] focus:outline-none focus:ring-2 focus:ring-[#1B4332] dark:focus:ring-[#52B788]"
            />
          </div>

          {error && (
            <div className="text-xs text-[#9A3412] dark:text-[#E07A5F] bg-[#9A3412]/10 rounded-lg px-3.5 py-2.5 space-y-1.5 leading-relaxed">
              <p>{error}</p>
              {isSetupHint && (
                <a
                  href={`https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/providers`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block underline underline-offset-2 font-medium"
                >
                  Open Firebase Authentication Settings
                </a>
              )}
            </div>
          )}

          <div className="pt-2 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto px-4 py-3 sm:py-2.5 rounded-lg text-sm text-[#57534E] dark:text-[#ADA59A] hover:bg-[#EFEAE0] dark:hover:bg-[#2A2521] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="w-full sm:w-auto flex items-center justify-center gap-2 px-6 py-3 sm:py-2.5 rounded-lg text-sm font-medium bg-[#1B4332] dark:bg-[#52B788] text-white dark:text-[#151311] hover:opacity-90 disabled:opacity-60 cursor-pointer"
            >
              {busy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Signing In…
                </>
              ) : (
                'Sign In'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
