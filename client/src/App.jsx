import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { usePGData } from './hooks/usePGData.js';
import { TopStatusBar } from './components/TopStatusBar.jsx';
import { BottomNav } from './components/BottomNav.jsx';
import { PinSwitchModal } from './components/PinSwitchModal.jsx';
import { LogInvoicePaymentModal } from './components/PaymentModals.jsx';
import { DashboardTab } from './pages/DashboardTab.jsx';
import { RoomsTab } from './pages/RoomsTab.jsx';
import { BookingsTab } from './pages/BookingsTab.jsx';
import { PaymentsTab } from './pages/PaymentsTab.jsx';
import { MoreTab } from './pages/MoreTab.jsx';

/**
 * Root mobile-first PWA shell coordinating SQLite Web Worker initialization,
 * WebSocket sync state, PIN role switching, and 5-tab navigation.
 */
export function App() {
  const { ready, syncState, data } = usePGData();
  const [activeTab, setActiveTab] = useState('dashboard');
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [quickPayInvoice, setQuickPayInvoice] = useState(null);

  if (!ready) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-slate-50 px-6 text-center">
        <Loader2 className="h-8 w-8 animate-spin text-teal-700" />
        <h1 className="text-base font-bold text-slate-900">Starting PG Manager</h1>
        <p className="text-xs text-slate-500">
          Loading offline SQLite engine &amp; restoring IndexedDB snapshot...
        </p>
      </div>
    );
  }

  const role = syncState.role;
  const pgName = data.settingsMap?.pg_name || 'PG Manager';

  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      <TopStatusBar
        syncState={syncState}
        pgName={pgName}
        onOpenPinModal={() => setPinModalOpen(true)}
      />

      <main className="mx-auto max-w-lg px-3 py-3.5">
        {activeTab === 'dashboard' && (
          <DashboardTab
            data={data}
            role={role}
            onNavigateTab={setActiveTab}
            onQuickPayInvoice={(inv) => setQuickPayInvoice(inv)}
          />
        )}
        {activeTab === 'rooms' && <RoomsTab data={data} role={role} />}
        {activeTab === 'bookings' && <BookingsTab data={data} role={role} />}
        {activeTab === 'payments' && <PaymentsTab data={data} role={role} />}
        {activeTab === 'more' && (
          <MoreTab
            data={data}
            syncState={syncState}
            role={role}
            onOpenPinModal={() => setPinModalOpen(true)}
          />
        )}
      </main>

      <BottomNav
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        badges={{
          bookings: data.stats.reservedCount,
          payments: data.stats.overdueInvoicesCount
        }}
      />

      <PinSwitchModal
        open={pinModalOpen}
        onClose={() => setPinModalOpen(false)}
        syncState={syncState}
      />

      {quickPayInvoice && (
        <LogInvoicePaymentModal
          invoice={quickPayInvoice}
          stay={data.stayById[quickPayInvoice.stay_id] || null}
          role={role}
          settingsMap={data.settingsMap}
          onClose={() => setQuickPayInvoice(null)}
        />
      )}
    </div>
  );
}

export default App;