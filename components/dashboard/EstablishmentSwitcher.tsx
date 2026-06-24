'use client';

import React, { useState } from 'react';
import { useActiveMerchant } from '@/contexts/ActiveMerchantContext';
import { Building2, MapPin, Check, ChevronsUpDown } from 'lucide-react';

/**
 * Establishment switcher shown in the dashboard sidebar. Only renders when the
 * logged-in account manages more than one establishment (HQ + children).
 * Switching updates the ActiveMerchantContext; data pages re-query accordingly.
 */
export function EstablishmentSwitcher() {
  const { establishments, activeMerchantId, setActiveMerchantId, hasMultipleEstablishments } =
    useActiveMerchant();
  const [open, setOpen] = useState(false);

  if (!hasMultipleEstablishments) return null;

  const active = establishments.find((e) => e.id === activeMerchantId);
  const label = active
    ? active.is_headquarters
      ? active.location_name || active.business_name || 'Siège principal'
      : active.location_name || active.business_name
    : 'Établissement';

  return (
    <div className="px-6 pb-4 relative">
      <p className="text-[11px] uppercase tracking-wide text-slate-500 mb-1.5">Établissement géré</p>
      <button
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl bg-slate-800/60 border border-slate-700/60 hover:border-violet-500/50 transition-colors text-left"
      >
        {active?.is_headquarters ? (
          <Building2 className="w-4 h-4 text-violet-400 flex-shrink-0" />
        ) : (
          <MapPin className="w-4 h-4 text-pink-400 flex-shrink-0" />
        )}
        <span className="flex-1 min-w-0 text-sm font-medium text-white truncate">{label}</span>
        <ChevronsUpDown className="w-4 h-4 text-slate-400 flex-shrink-0" />
      </button>

      {open && (
        <>
          {/* Click-away overlay */}
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute left-6 right-6 z-20 mt-1 rounded-xl bg-[#1B2333] border border-slate-700 shadow-2xl overflow-hidden max-h-72 overflow-y-auto">
            {establishments.map((e) => {
              const isActive = e.id === activeMerchantId;
              const name = e.is_headquarters
                ? e.location_name || e.business_name || 'Siège principal'
                : e.location_name || e.business_name;
              return (
                <button
                  key={e.id}
                  onClick={() => {
                    setActiveMerchantId(e.id);
                    setOpen(false);
                  }}
                  className={`w-full flex items-center gap-2 px-3 py-2.5 text-left hover:bg-slate-700/50 transition-colors ${
                    isActive ? 'bg-slate-700/30' : ''
                  }`}
                >
                  {e.is_headquarters ? (
                    <Building2 className="w-4 h-4 text-violet-400 flex-shrink-0" />
                  ) : (
                    <MapPin className="w-4 h-4 text-pink-400 flex-shrink-0" />
                  )}
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm text-white truncate">{name}</span>
                    {e.is_headquarters && (
                      <span className="block text-[10px] text-violet-400">Siège principal</span>
                    )}
                  </span>
                  {isActive && <Check className="w-4 h-4 text-green-400 flex-shrink-0" />}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
