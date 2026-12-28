import React, { useState } from 'react';
import { Menu } from 'lucide-react';
import { NotificationSettingsScreen } from '../../components/NotificationSettingsScreen';
import { SupportRequestsStaffScreen } from '../../components/SupportRequestsStaffScreen';
import { CustomerDebtsScreen } from '../debts/CustomerDebtsScreen';
import { HistoricalOrderForm } from '../historical_orders/HistoricalOrderForm';
import { V3OperationsHub } from '../v3/V3OperationsHub';
import {
  CurrencyRatesAdminScreen,
  DriverFeesSettingsScreen,
  PhoneVerificationAdminScreen,
  SystemLimitsAdminScreen,
} from './AdminConfigScreens';
import { AdminStatsScreen } from './AdminStatsScreen';
import { BankRefundsScreen } from './BankRefundsScreen';
import { CashSettlementsScreen } from './CashSettlementsScreen';
import { CatalogApprovalScreen } from './CatalogApprovalScreen';
import { CollectorPortalScreen } from './CollectorPortalScreen';
import { DeliveryTasksTabsScreen } from './DeliveryTasksTabsScreen';
import { DispatchControlScreen } from './DispatchControlScreen';
import { SortingGamificationScreen } from './SortingGamificationScreen';
import { AdminAlertsScreen } from './AdminAlertsScreen';
import { ShippingTrackingEnrichmentScreen } from './ShippingTrackingEnrichmentScreen';
import { CouponerWorkspaceScreen } from './CouponerWorkspaceScreen';
import { MarketerWorkspaceScreen } from './MarketerWorkspaceScreen';
import { SplitterWorkspaceScreen } from './SplitterWorkspaceScreen';
import { UploaderWorkspaceScreen } from './UploaderWorkspaceScreen';
import { CsManagerDashboard } from './CsManagerDashboard';
import { CsWorkspaceScreen } from './CsWorkspaceScreen';
import { MyWarningsDirectivesScreen } from './MyWarningsDirectivesScreen';
import { OrderJourneyScreen } from './OrderJourneyScreen';
import { OrderProfitabilityScreen } from './OrderProfitabilityScreen';
import { AccountingExpensesScreen } from './AccountingExpensesScreen';
import { StaffGuideWebScreen } from './StaffGuideWebScreen';
import { MasterShipmentsScreen } from './MasterShipmentsScreen';
import { ReceiptsApprovalScreen } from './ReceiptsApprovalScreen';
import { RoleProtectedRoute } from './RoleProtectedRoute';
import {
  ROLE_LABELS_AR,
  canAccessScreen,
  defaultScreenForPortal,
  type RolePortalScreenKey,
} from './rolePortalUtils';
import { RoleSidebar } from './RoleSidebar';
import { SortingAssignmentScreen } from './SortingAssignmentScreen';
import { UsersManagementScreen } from './UsersManagementScreen';

interface RolePortalShellProps {
  onExit: () => void;
  onOpenOrder?: (orderId: string) => void;
  onOpenTrackingToken?: (token: string) => void;
  initialScreen?: RolePortalScreenKey;
}

export const RolePortalShell: React.FC<RolePortalShellProps> = ({
  onExit,
  onOpenOrder,
  onOpenTrackingToken,
  initialScreen,
}) => {
  const [selectedScreen, setSelectedScreen] = useState<RolePortalScreenKey | null>(
    initialScreen ?? null,
  );
  const [mobileOpen, setMobileOpen] = useState(false);
  const [journeyOrderId, setJourneyOrderId] = useState('');

  return (
    <RoleProtectedRoute onExit={onExit}>
      {(profile, onSignOut) => {
        const fallback = defaultScreenForPortal(profile.allowedPortals[0]);
        const activeScreen =
          selectedScreen && canAccessScreen(profile, selectedScreen)
            ? selectedScreen
            : fallback;

        const navigate = (next: RolePortalScreenKey) => {
          if (canAccessScreen(profile, next)) setSelectedScreen(next);
        };

        const renderScreen = () => {
          switch (activeScreen) {
            case 'adminStats':
              return <AdminStatsScreen />;
            case 'users':
              return <UsersManagementScreen profile={profile} onNavigate={navigate} />;
            case 'currencyRates':
              return <CurrencyRatesAdminScreen />;
            case 'systemLimits':
              return <SystemLimitsAdminScreen />;
            case 'notificationSettings':
              return (
                <NotificationSettingsScreen
                  onBack={() => navigate('adminStats')}
                  onOpenSupportRequests={() => navigate('supportRequests')}
                />
              );
            case 'phoneVerification':
              return <PhoneVerificationAdminScreen profile={profile} />;
            case 'receiptsApproval':
              return (
                <ReceiptsApprovalScreen
                  profile={profile}
                  onOpenDebts={() => navigate('customerDebts')}
                />
              );
            case 'cashSettlements':
              return (
                <CashSettlementsScreen
                  profile={profile}
                  onOpenDebts={() => navigate('customerDebts')}
                />
              );
            case 'bankRefunds':
              return <BankRefundsScreen profile={profile} />;
            case 'accountingExpenses':
              return <AccountingExpensesScreen profile={profile} />;
            case 'orderProfitability':
              return <OrderProfitabilityScreen profile={profile} />;
            case 'customerDebts':
              return (
                <CustomerDebtsScreen
                  onBack={() => navigate(profile.isAccountant ? 'receiptsApproval' : fallback)}
                  onOpenOrder={onOpenOrder}
                />
              );
            case 'csManagerDashboard':
              return (
                <CsManagerDashboard
                  profile={profile}
                  onOpenOrderJourney={(oid) => {
                    setJourneyOrderId(oid);
                    navigate('orderJourney');
                  }}
                />
              );
            case 'orderJourney':
              return (
                <OrderJourneyScreen
                  profile={profile}
                  initialOrderId={journeyOrderId}
                  onBack={() => navigate(profile.isCsManager ? 'csManagerDashboard' : 'csWorkspace')}
                />
              );
            case 'csWorkspace':
              return <CsWorkspaceScreen profile={profile} onNavigate={navigate} />;
            case 'myWarnings':
              return <MyWarningsDirectivesScreen profile={profile} />;
            case 'staffGuides':
              return <StaffGuideWebScreen profile={profile} />;
            case 'supportRequests':
              return <SupportRequestsStaffScreen onBack={() => navigate('csWorkspace')} />;
            case 'historicalOrders':
              return (
                <HistoricalOrderForm
                  onBack={() => navigate('csWorkspace')}
                  onSaved={() => navigate('csWorkspace')}
                />
              );
            case 'masterShipments':
              return <MasterShipmentsScreen />;
            case 'sortingAssignment':
              return <SortingAssignmentScreen />;
            case 'collectorPortal':
              return <CollectorPortalScreen profile={profile} />;
            case 'dispatchControl':
              return <DispatchControlScreen profile={profile} />;
            case 'sortingGamification':
              return <SortingGamificationScreen currentStaffId={profile.uid} />;
            case 'adminAlerts':
              return <AdminAlertsScreen profile={profile} />;
            case 'shippingEnrichment':
              return <ShippingTrackingEnrichmentScreen />;
            case 'deliveryTasksTabs':
              return <DeliveryTasksTabsScreen />;
            case 'driverFeesSettings':
              return <DriverFeesSettingsScreen />;
            case 'couponerWorkspace':
              return <CouponerWorkspaceScreen profile={profile} />;
            case 'splitterWorkspace':
              return <SplitterWorkspaceScreen profile={profile} />;
            case 'uploaderWorkspace':
              return <UploaderWorkspaceScreen profile={profile} />;
            case 'marketerWorkspace':
              return <MarketerWorkspaceScreen profile={profile} />;
            case 'catalogApproval':
              return <CatalogApprovalScreen profile={profile} />;
            case 'v3ops':
              return (
                <V3OperationsHub
                  isAdminUser={profile.isAdmin}
                  onBack={() => navigate('adminStats')}
                  onOpenTrackingToken={onOpenTrackingToken}
                  onOpenSupportRequests={() => navigate('supportRequests')}
                  onOpenNotificationSettings={() => navigate('notificationSettings')}
                  onOpenHistoricalOrders={() => navigate('historicalOrders')}
                  onOpenCustomerDebts={() => navigate('customerDebts')}
                />
              );
          }
        };

        return (
          <div dir="rtl" className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
            <RoleSidebar
              profile={profile}
              activeScreen={activeScreen}
              onSelect={navigate}
              onExit={onExit}
              onSignOut={() => void onSignOut()}
              mobileOpen={mobileOpen}
              onCloseMobile={() => setMobileOpen(false)}
            />
            <div className="flex-1 min-w-0 flex flex-col">
              <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between px-4 py-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setMobileOpen(true)}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 p-2"
                >
                  <Menu className="h-4 w-4" />
                </button>
                <span className="text-sm font-black">بوابة الأدوار — {ROLE_LABELS_AR[profile.role] || profile.role}</span>
                <button
                  type="button"
                  onClick={onExit}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-bold"
                >
                  رجوع
                </button>
              </header>
              <main className="flex-1 p-4 lg:p-6 max-w-6xl w-full mx-auto">
                {renderScreen()}
              </main>
            </div>
          </div>
        );
      }}
    </RoleProtectedRoute>
  );
};
