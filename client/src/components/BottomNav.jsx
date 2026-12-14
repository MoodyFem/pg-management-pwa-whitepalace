import React from 'react';
import { BedDouble, CalendarPlus, IndianRupee, LayoutDashboard, Menu } from 'lucide-react';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'rooms', label: 'Rooms', icon: BedDouble },
  { id: 'bookings', label: 'Bookings', icon: CalendarPlus },
  { id: 'payments', label: 'Payments', icon: IndianRupee },
  { id: 'more', label: 'More', icon: Menu }
];

/**
 * Mobile-first bottom navigation bar with minimum 44x44px touch targets and badge counters.
 * @param {object} props
 * @param {string} props.activeTab
 * @param {Function} props.onChangeTab
 * @param {Record<string, number>} [props.badges]
 */
export function BottomNav({ activeTab, onChangeTab, badges = {} }) {
  return (
    <nav className="fixed bottom-0 left-0 right-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur safe-pb">
      <div className="mx-auto grid max-w-lg grid-cols-5">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          const badge = badges[item.id] || 0;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeTab(item.id)}
              className={`tap-target relative flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium transition ${
                active ? 'font-bold text-teal-700' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <div className="relative">
                <Icon className="h-5 w-5" />
                {badge > 0 && (
                  <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                    {badge > 99 ? '99+' : badge}
                  </span>
                )}
              </div>
              <span>{item.label}</span>
              {active && <span className="absolute top-0 h-0.5 w-8 rounded-b-full bg-teal-600" />}
            </button>
          );
        })}
      </div>
    </nav>
  );
}