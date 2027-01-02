import { httpsCallable } from 'firebase/functions';
import { cloudFunctions } from './firebase';

export async function requestPasswordReset(email: string): Promise<string> {
  const callable = httpsCallable<
    { email: string; origin: string },
    { ok?: boolean; message?: string }
  >(cloudFunctions, 'requestPasswordReset');
  const result = await callable({
    email,
    origin: typeof window !== 'undefined' ? window.location.origin : 'https://vailo.app',
  });
  return (
    result.data?.message ||
    'If an account exists for that email, we sent a reset link.'
  );
}
