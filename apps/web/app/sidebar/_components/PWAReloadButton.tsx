"use client";
import React, { useState, useEffect } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';

const PWAReloadButton = () => {
    const [isPWA, setIsPWA] = useState(false);

    // PWA Detection Logic
    useEffect(() => {
        const checkPWA = () => {
            const isStandalone = window.matchMedia('(display-mode: standalone)').matches;
            const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
            const isInStandaloneMode = ('standalone' in window.navigator) && (window.navigator as any).standalone;
            
            setIsPWA(isStandalone || (isIOS && isInStandaloneMode));
        };

        checkPWA();
    }, []);

    // Handle reload function
    const handleReload = () => {
        window.location.reload();
    };

    // Only render if in PWA mode
    if (!isPWA) return null;

    return (
        <Button
            variant="outline"
            size="sm"
            onClick={handleReload}
            className="flex items-center gap-2 text-blue-700 border-blue-300 hover:text-blue-900 hover:bg-blue-50 hover:border-blue-400 transition-all duration-200"
        >
            <RefreshCw className="h-4 w-4" />
            <span className="hidden sm:inline">Reload</span>
        </Button>
    );
};

export default PWAReloadButton;
