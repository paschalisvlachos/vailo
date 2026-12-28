import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { billingCurrentMonthKey } from './useBillingReport';

/** Open billing alerts for the current month (platform admin only). */
export function useBillingAlertCount(enabled: boolean) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!enabled) {
      setCount(0);
      return;
    }

    const monthKey = billingCurrentMonthKey();
    const q = query(collection(db, 'platformBillingAlerts'), where('monthKey', '==', monthKey));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        setCount(snapshot.docs.filter((doc) => doc.data().acknowledged !== true).length);
      },
      (err) => {
        console.error('billing alert listener:', err);
        setCount(0);
      }
    );
    return () => unsubscribe();
  }, [enabled]);

  return count;
}
