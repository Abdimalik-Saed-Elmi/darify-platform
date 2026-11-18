import React from 'react';
import Navbar from './Navbar';
import MainSidebarWrapper from './MainSidebarWrapper';
import PWAOfflineIndicator from './PWAOfflineIndicator';
import SidebarLayoutClient from './SidebarLayoutClient';
import ClientChrome from './ClientChrome';
import { MobileSidebarDrawer } from './MobileSidebarDrawer';
import { CompanyCurrencyProvider } from '@/components/providers/company-currency-provider';

/**
 * `chrome` says whose screen this is (the owner, 18 November 2026, section 9).
 *   'client'  - a company's own dashboard: its navy by default, its own colours when it has chosen.
 *               Every role layout except the platform console passes this.
 *   'product' - ours: the platform console at /dashboard/global, which stays on Darify's green.
 * The default is 'product' so that a layout nobody has thought about is left exactly as it was.
 */
const Layout = async ({
    children,
    chrome = 'product',
}: {
    children: React.ReactNode;
    chrome?: 'client' | 'product';
}) => {
    // The wrapper is the same element either way; the client one also carries the scope.
    const Wrapper = chrome === 'client' ? ClientChrome : ProductChrome;

    return (
        <SidebarLayoutClient>
            <Wrapper>

                {/* constant */}
                <div
                    className='sidebar-navbar fixed z-50 h-[60px] w-full bg-[var(--card)] pl-4 transition-all duration-300 print:hidden md:pl-[var(--sidebar-width,13.5rem)]'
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
            </Wrapper>
        </SidebarLayoutClient>
    );
};

const ProductChrome = ({ children }: { children: React.ReactNode }) => (
    <div className='h-full overflow-x-hidden'>{children}</div>
);

export default Layout;
