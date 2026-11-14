import React from 'react';
import Navbar from './Navbar';
import MainSidebarWrapper from './MainSidebarWrapper';
import PWAOfflineIndicator from './PWAOfflineIndicator';
import SidebarLayoutClient from './SidebarLayoutClient';
import { MobileSidebarDrawer } from './MobileSidebarDrawer';
import { CompanyCurrencyProvider } from '@/components/providers/company-currency-provider';

const Layout = async ({ children }: { children: React.ReactNode }) => {

    return (
        <SidebarLayoutClient>
            <div className='h-full overflow-x-hidden'>

                {/* constant */}
                <div
                    className='sidebar-navbar fixed z-50 h-[60px] w-full bg-[var(--navy-deep)] pl-4 transition-all duration-300 print:hidden md:pl-[var(--sidebar-width,13.5rem)]'
                    style={{ top: 'var(--banner-height, 0px)' }}
                >
                    <Navbar />
                </div>
                <div
                    className='fixed z-50 hidden flex-col transition-all duration-300 print:hidden md:flex'
                    style={{
                        top: 'var(--banner-height, 0px)',
                        width: 'var(--sidebar-width, 13.5rem)',
                        height: 'calc(100vh - var(--banner-height, 0px))',
                    }}
                >
                    <MainSidebarWrapper />
                </div>

                <MobileSidebarDrawer />

                <main
                    className='sidebar-main-content min-h-screen w-full min-w-0 max-w-full bg-[var(--bg)] px-4 py-5 transition-all duration-300 print:bg-white print:p-0 print:pt-0 md:px-8 md:py-8 md:pl-[calc(var(--sidebar-width,13.5rem)+1.5rem)]'
                    style={{ paddingTop: 'calc(var(--banner-height, 0px) + 76px)' }}
                >
                    <CompanyCurrencyProvider>{children}</CompanyCurrencyProvider>
                </main>

                {/* PWA Offline Indicator - Shows when offline in PWA mode */}
                <PWAOfflineIndicator />
            </div>
        </SidebarLayoutClient>
    );
};

export default Layout;
