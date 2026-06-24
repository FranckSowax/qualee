'use client';

/**
 * ActiveMerchantContext
 *
 * Lets a headquarters (parent) merchant pick which establishment it is currently
 * managing WITHOUT logging out. The selected `activeMerchantId` is what data
 * pages should query with instead of the raw auth user id.
 *
 * `realUserId` is always the logged-in (HQ) account. `activeMerchantId` defaults
 * to it and can be switched to any child establishment. RLS (migration 023)
 * authorizes the parent to read/write its children's rows, so switching is a
 * pure client-side view change.
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase/client';

export interface Establishment {
  id: string;
  business_name: string;
  location_name: string | null;
  location_address: string | null;
  email: string;
  is_headquarters: boolean;
}

interface ActiveMerchantContextValue {
  /** The logged-in (headquarters) account id. Use for account-level pages (billing, etc.). */
  realUserId: string | null;
  /** The establishment currently being managed. Use for operational data queries. */
  activeMerchantId: string | null;
  setActiveMerchantId: (id: string) => void;
  establishments: Establishment[];
  activeEstablishment: Establishment | null;
  hasMultipleEstablishments: boolean;
  loading: boolean;
  refresh: () => Promise<void>;
}

const ActiveMerchantContext = createContext<ActiveMerchantContextValue | undefined>(undefined);

const storageKey = (userId: string) => `qualee_active_merchant_${userId}`;

export function ActiveMerchantProvider({ children }: { children: React.ReactNode }) {
  const [realUserId, setRealUserId] = useState<string | null>(null);
  const [activeMerchantId, setActiveMerchantIdState] = useState<string | null>(null);
  const [establishments, setEstablishments] = useState<Establishment[]>([]);
  const [loading, setLoading] = useState(true);

  const loadEstablishments = useCallback(async (userId: string) => {
    try {
      const res = await fetch(`/api/merchant/locations?merchantId=${userId}`);
      const data = await res.json();
      const locations: Establishment[] = data.locations || [];
      setEstablishments(locations);

      // Restore a previously selected establishment, but only if it's still a
      // valid one for this account (own id or a known child).
      const stored = typeof window !== 'undefined' ? localStorage.getItem(storageKey(userId)) : null;
      const isValid = stored && locations.some((l) => l.id === stored);
      setActiveMerchantIdState(isValid ? (stored as string) : userId);
    } catch {
      setEstablishments([]);
      setActiveMerchantIdState(userId);
    }
  }, []);

  const init = useCallback(async () => {
    setLoading(true);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      setRealUserId(null);
      setActiveMerchantIdState(null);
      setLoading(false);
      return;
    }
    setRealUserId(user.id);
    await loadEstablishments(user.id);
    setLoading(false);
  }, [loadEstablishments]);

  useEffect(() => {
    init();
  }, [init]);

  const setActiveMerchantId = useCallback(
    (id: string) => {
      setActiveMerchantIdState(id);
      if (realUserId && typeof window !== 'undefined') {
        localStorage.setItem(storageKey(realUserId), id);
      }
    },
    [realUserId]
  );

  const refresh = useCallback(async () => {
    if (realUserId) await loadEstablishments(realUserId);
  }, [realUserId, loadEstablishments]);

  const value = useMemo<ActiveMerchantContextValue>(() => {
    const activeEstablishment =
      establishments.find((e) => e.id === activeMerchantId) || null;
    return {
      realUserId,
      activeMerchantId,
      setActiveMerchantId,
      establishments,
      activeEstablishment,
      hasMultipleEstablishments: establishments.length > 1,
      loading,
      refresh,
    };
  }, [realUserId, activeMerchantId, establishments, setActiveMerchantId, loading, refresh]);

  return <ActiveMerchantContext.Provider value={value}>{children}</ActiveMerchantContext.Provider>;
}

/**
 * Access the active-establishment context. Returns the active merchant id to
 * query data with. Safe to call outside the provider (returns nulls) so pages
 * can fall back to the auth user id.
 */
export function useActiveMerchant(): ActiveMerchantContextValue {
  const ctx = useContext(ActiveMerchantContext);
  if (!ctx) {
    return {
      realUserId: null,
      activeMerchantId: null,
      setActiveMerchantId: () => {},
      establishments: [],
      activeEstablishment: null,
      hasMultipleEstablishments: false,
      loading: false,
      refresh: async () => {},
    };
  }
  return ctx;
}
