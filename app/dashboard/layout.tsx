'use client';

import { ActiveMerchantProvider } from '@/contexts/ActiveMerchantContext';

export default function DashboardSegmentLayout({ children }: { children: React.ReactNode }) {
  return <ActiveMerchantProvider>{children}</ActiveMerchantProvider>;
}
