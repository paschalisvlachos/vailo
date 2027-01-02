import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { confirmPasswordReset, verifyPasswordResetCode } from 'firebase/auth';
import { AlertCircle, Check } from 'lucide-react';
import { auth } from '../../lib/firebase';
import { adminPath } from '../../lib/adminRoutes';
import VailoMark from '../../components/guest/VailoMark';
import {
  AdminAlert,
  AdminButton,
  AdminInput,
  AdminLabel,
} from '../../components/admin/AdminPageHeader';

const MIN_PASSWORD_LENGTH = 8;

function resetErrorMessage(error: unknown): string {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: string }).code)
      : '';
  if (code === 'auth/expired-action-code') {
    return 'This reset link has expired. Request a new one from the sign-in page.';
  }
  if (code === 'auth/invalid-action-code') {
    return 'This reset link is invalid or has already been used. Request a new one from the sign-in page.';
  }
  if (code === 'auth/weak-password') {
    return `Choose a stronger password (at least ${MIN_PASSWORD_LENGTH} characters).`;
  }
  return 'Could not update your password. Request a new reset link and try again.';
}

export default function ResetPasswordPage() {
  const [params] = useSearchParams();
  const oobCode = String(params.get('oobCode') || '').trim();
  const missingCodeMessage =
    'This reset link is missing or incomplete. Request a new one from the sign-in page.';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState(oobCode ? '' : missingCodeMessage);
  const [checking, setChecking] = useState(Boolean(oobCode));
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!oobCode) return;
    let cancelled = false;
    void verifyPasswordResetCode(auth, oobCode)
      .then((accountEmail) => {
        if (!cancelled) setEmail(accountEmail);
      })
      .catch((err) => {
        if (!cancelled) setError(resetErrorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [oobCode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`New password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (password !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    setSaving(true);
    try {
      await confirmPasswordReset(auth, oobCode, password);
      setDone(true);
    } catch (err) {
      setError(resetErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="admin-auth min-h-screen flex items-center justify-center py-10 px-4 bg-[#f5f6f8]">
      <div className="w-full max-w-3xl grid grid-cols-1 md:grid-cols-2 bg-white overflow-hidden rounded-lg border border-[#e1e1e1] shadow-[0_10px_10px_0_rgba(0,0,0,0.08)]">
        <div className="relative min-h-[220px] md:min-h-full bg-[#08141e] p-8 md:p-10 flex flex-col justify-between text-white">
          <div>
            <div className="h-12 w-12 rounded-md bg-[#2ec4b6]/20 flex items-center justify-center p-2 mb-6">
              <VailoMark className="h-full w-full object-contain" alt="Vailo" />
            </div>
            <h2 className="text-2xl font-bold text-white mb-4">Reset password</h2>
            <p className="text-white/70 text-sm leading-relaxed">
              Choose a new password for your Vailo admin account, then sign in again.
            </p>
          </div>
        </div>

        <div className="p-8 md:p-10">
          <h3 className="text-xl font-bold text-vailo-dark mb-6">
            {done ? 'Password updated' : 'Choose a new password'}
          </h3>

          {checking ? (
            <p className="text-sm text-gray-500">Checking your reset link…</p>
          ) : done ? (
            <div className="space-y-5">
              <AdminAlert variant="info" icon={<Check size={18} />}>
                Your password was updated. Sign in with your new password.
              </AdminAlert>
              <Link
                to={adminPath()}
                className="inline-flex items-center justify-center w-full rounded-md bg-vailo-teal text-white text-sm font-semibold px-4 py-2.5"
              >
                Back to sign in
              </Link>
            </div>
          ) : error && !email ? (
            <div className="space-y-5">
              <AdminAlert variant="warning" icon={<AlertCircle size={18} />}>
                {error}
              </AdminAlert>
              <Link to={adminPath()} className="text-sm font-semibold text-vailo-teal underline">
                Back to sign in
              </Link>
            </div>
          ) : (
            <form className="space-y-5" onSubmit={handleSubmit}>
              {error && (
                <AdminAlert variant="warning" icon={<AlertCircle size={18} />}>
                  {error}
                </AdminAlert>
              )}
              {email && (
                <p className="text-sm text-gray-500">
                  Resetting password for <span className="font-medium text-vailo-dark">{email}</span>
                </p>
              )}
              <div>
                <AdminLabel htmlFor="newPassword">New password*</AdminLabel>
                <AdminInput
                  id="newPassword"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password"
                  placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
                />
              </div>
              <div>
                <AdminLabel htmlFor="confirmPassword">Confirm password*</AdminLabel>
                <AdminInput
                  id="confirmPassword"
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                />
              </div>
              <AdminButton type="submit" disabled={saving} className="w-full">
                <span>{saving ? 'Saving…' : 'Save new password'}</span>
                {!saving && <Check className="h-4 w-4" />}
              </AdminButton>
              <Link to={adminPath()} className="block text-center text-sm font-semibold text-vailo-teal">
                Back to sign in
              </Link>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
