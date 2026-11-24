"use client";

import React from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { 
  CreditCard, 
  AlertTriangle, 
  DollarSign, 
  TrendingDown, 
  ShoppingCart,
  ArrowRight,
  XCircle
} from "lucide-react";
import { useRouter } from "next/navigation";

interface InsufficientCreditsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  errorData: {
    currentBalance: number;
    requiredAmount: number;
    shortfall: number;
    currency: string;
    airlineName?: string;
  } | null;
  onBuyCredits?: () => void;
}

export function InsufficientCreditsDialog({
  open,
  onOpenChange,
  errorData,
  onBuyCredits,
}: InsufficientCreditsDialogProps) {
  const router = useRouter();


  // Don't render if errorData is null
  if (!errorData) {
    return null;
  }


  const handleBuyCredits = () => {
    onOpenChange(false);
    if (onBuyCredits) {
      onBuyCredits();
    } else {
      router.push("/dashboard/agency/credit/buy");
    }
  };

  const formatCurrency = (amount: number, currency: string = "USD") => {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency,
    }).format(amount);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader className="text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-red-100">
            <XCircle className="h-8 w-8 text-red-600" />
          </div>
          <DialogTitle className="text-xl font-semibold text-gray-900">
            Insufficient Credits
          </DialogTitle>
          <DialogDescription className="text-gray-600">
            You don't have enough credits to complete this booking. Please purchase additional credits to continue.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Credit Summary Card */}
          <Card className="border-2 border-red-200 bg-red-50">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-red-100">
                    <CreditCard className="h-5 w-5 text-red-600" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-gray-900">Current Balance</p>
                    <p className="text-lg font-bold text-red-600">
                      {formatCurrency(errorData.currentBalance, errorData.currency)}
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-sm font-medium text-gray-900">Required Amount</p>
                  <p className="text-lg font-bold text-gray-900">
                    {formatCurrency(errorData.requiredAmount, errorData.currency)}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Shortfall Alert */}
          <Card className="border-2 border-orange-200 bg-orange-50">
            <CardContent className="p-4">
              <div className="flex items-center space-x-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-orange-100">
                  <TrendingDown className="h-5 w-5 text-orange-600" />
                </div>
                <div className="flex-1">
                  <p className="text-sm font-medium text-gray-900">Credit Shortfall</p>
                  <p className="text-xl font-bold text-orange-600">
                    {formatCurrency(errorData.shortfall, errorData.currency)}
                  </p>
                  <p className="text-sm text-gray-600">
                    You need {formatCurrency(errorData.shortfall, errorData.currency)} more to complete this booking
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Airline Info */}
          {errorData.airlineName && (
            <div className="flex items-center justify-center space-x-2">
              <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200">
                {errorData.airlineName}
              </Badge>
              <span className="text-sm text-gray-600">Airline Credits</span>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-col space-y-3 pt-4">
            {onBuyCredits && (
              <Button
                onClick={handleBuyCredits}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white"
                size="lg"
              >
                <ShoppingCart className="mr-2 h-5 w-5" />
                Buy Credits Now
                <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
            )}
            
            <Button
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="w-full"
              size="lg"
            >
              {onBuyCredits ? "Cancel Booking" : "Close"}
            </Button>
          </div>

          {/* Help Text */}
          <div className="text-center">
            <p className="text-sm text-gray-500">
              {onBuyCredits 
                ? "Need help? Contact support for assistance with credit purchases."
                : "Please contact your admin to add credits to your account."
              }
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// Hook for handling insufficient credits errors
export function useInsufficientCredits() {
  const [isOpen, setIsOpen] = React.useState(false);
  const [errorData, setErrorData] = React.useState<any>(null);

  const showInsufficientCredits = (error: any) => {
    
    if (error?.error === "INSUFFICIENT_CREDITS" && error?.details) {
      setErrorData(error.details);
      setIsOpen(true);
      return true;
    }
    return false;
  };

  const hideInsufficientCredits = () => {
    setIsOpen(false);
    setErrorData(null);
  };

  return {
    isOpen,
    errorData,
    showInsufficientCredits,
    hideInsufficientCredits,
    setIsOpen,
  };
}
