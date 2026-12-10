import React, { useEffect } from 'react';
import { useAppStore } from '../../state/useAppStore';
import EnquiryDrawer from './EnquiryDrawer';
import OrderBookingDrawer from './OrderBookingDrawer';
import ContactDrawer from './ContactDrawer';
import TeamMemberDrawer from './TeamMemberDrawer';
import PolicyDrawer from './PolicyDrawer';
import QuickFilterDrawer from './QuickFilterDrawer';
import { ProductDrawer, RoomDrawer } from './ProductRoomDrawers';

const DRAWER_COMPONENTS = {
  enquiry: EnquiryDrawer,
  orderBooking: OrderBookingDrawer,
  product: ProductDrawer,
  room: RoomDrawer,
  contact: ContactDrawer,
  teamMember: TeamMemberDrawer,
  policy: PolicyDrawer,
  quickFilter: QuickFilterDrawer
};

/**
 * Global Master-Detail Drawer Host wired to Zustand `drawerStack` and URL `?drawer=` sync.
 * Supports nested stacked drawers cleanly across every Admin page.
 */
export default function DrawerHost() {
  const drawerStack = useAppStore((s) => s.drawerStack);
  const closeDrawer = useAppStore((s) => s.closeDrawer);
  const syncDrawerFromUrl = useAppStore((s) => s.syncDrawerFromUrl);

  useEffect(() => {
    syncDrawerFromUrl();
    const onPop = () => syncDrawerFromUrl();
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [syncDrawerFromUrl]);

  if (!Array.isArray(drawerStack) || drawerStack.length === 0) return null;

  return (
    <>
      {drawerStack.map((item, idx) => {
        const Component = DRAWER_COMPONENTS[item?.type];
        if (!Component) return null;
        return (
          <Component
            key={item.id || `${item.type}_${idx}`}
            drawer={item}
            stackIndex={idx}
            onClose={closeDrawer}
          />
        );
      })}
    </>
  );
}
