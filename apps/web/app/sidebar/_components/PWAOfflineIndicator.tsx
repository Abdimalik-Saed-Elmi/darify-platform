"use client";
import React, { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { 
  Wifi, 
  WifiOff, 
  RefreshCw, 
  AlertTriangle,
  Smartphone
} from 'lucide-react';

const PWAOfflineIndicator = () => {
  const [isOnline, setIsOnline] = useState(true);
  const [isPWA, setIsPWA] = useState(false);
  const [showOfflineMessage, setShowOfflineMessage] = useState(false);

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

  // Internet Connectivity Detection
  useEffect(() => {
    const updateOnlineStatus = () => {
      setIsOnline(navigator.onLine);
      
      // Show offline message only if in PWA mode and offline
      if (isPWA && !navigator.onLine) {
        setShowOfflineMessage(true);
      } else {
        setShowOfflineMessage(false);
      }
    };

    // Set initial status
    updateOnlineStatus();

    // Add event listeners
    window.addEventListener('online', updateOnlineStatus);
    window.addEventListener('offline', updateOnlineStatus);

    // Cleanup
    return () => {
      window.removeEventListener('online', updateOnlineStatus);
      window.removeEventListener('offline', updateOnlineStatus);
    };
  }, [isPWA]);

  // Handle retry connection
  const handleRetryConnection = () => {
    if (navigator.onLine) {
      setShowOfflineMessage(false);
      // Optionally reload the page to refresh data
      window.location.reload();
    } else {
      // Show a brief message that connection is still offline
      alert('Still offline. Please check your internet connection.');
    }
  };

  // Don't show anything if not in PWA mode or if online
  if (!isPWA || isOnline || !showOfflineMessage) {
    return null;
  }
  

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
      <Card className="w-full max-w-md bg-white shadow-2xl border-red-200">
        <CardContent className="p-6 text-center">
          {/* Offline Icon */}
          <div className="flex justify-center mb-4">
            <div className="p-4 bg-gradient-to-r from-red-100 to-orange-100 rounded-full">
              <WifiOff className="h-12 w-12 text-red-500 animate-pulse" />
            </div>
          </div>

          {/* PWA Icon */}
          <div className="flex justify-center mb-4">
            <div className="flex items-center gap-2 text-sm text-blue-900 bg-gradient-to-r from-blue-50 to-sky-50 px-3 py-1 rounded-full border border-sky-200">
              <Smartphone className="h-4 w-4 text-sky-600" />
              <span>PWA Mode</span>
            </div>
          </div>

          {/* Title */}
          <h2 className="text-2xl font-bold text-gray-800 mb-3">
            No Internet Connection
          </h2>

          {/* Message */}
          <p className="text-gray-600 mb-6 leading-relaxed">
            You're currently offline. Please connect to the internet to continue using SkyProperty.
          </p>

          {/* Connection Status */}
          <div className="flex items-center justify-center gap-2 mb-6 p-3 bg-red-50 rounded-lg">
            <AlertTriangle className="h-5 w-5 text-red-500" />
            <span className="text-sm text-red-700 font-medium">
              Connection Required
            </span>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-col gap-3">
            <Button 
              onClick={handleRetryConnection}
              className="w-full bg-gradient-to-r from-blue-600 to-sky-500 hover:from-blue-700 hover:to-sky-600 text-white shadow-lg shadow-blue-500/30"
            >
              <RefreshCw className="h-4 w-4 mr-2" />
              Check Connection
            </Button>
            
            <Button 
              variant="outline"
              onClick={() => setShowOfflineMessage(false)}
              className="w-full border-blue-300 text-blue-900 hover:bg-blue-50"
            >
              Continue Offline
            </Button>
          </div>

          {/* Help Text */}
          <p className="text-xs text-gray-500 mt-4">
            Some features may not work without an internet connection
          </p>
        </CardContent>
      </Card>
    </div>
  );
};

export default PWAOfflineIndicator;
