"use client";

import React, { useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "react-hot-toast";
import { Loader2, Trash2, Trash, AlertTriangle, Plane, Users, Calendar } from "lucide-react";
import { apiFetch } from "@/lib/api";

interface DeleteFlightDialogProps {
  flightId: string;
  flightNumber: string;
  variant?: "button" | "icon";
  size?: "default" | "icon" | "sm";
  className?: string;
  onSuccess?: () => void;
}

interface FlightAssociationError {
  error: string;
  associations?: {
    tickets?: number;
    bookings?: number;
    passengers?: number;
  };
  details?: {
    ticketCount?: number;
    bookingCount?: number;
    passengerCount?: number;
  };
  count?: number;
}

const DeleteFlightDialog = ({
  flightId,
  flightNumber,
  variant = "icon",
  size = "default",
  className = "",
  onSuccess,
}: DeleteFlightDialogProps) => {
  const [loading, setLoading] = useState(false);
  const [associationError, setAssociationError] = useState<FlightAssociationError | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  const handleDelete = async () => {
    setLoading(true);
    setAssociationError(null);
    
    try {
      const response = await apiFetch(`/api/v1/airline/admin/flights/${flightId}`, {
        method: 'DELETE',
      });

      if (!response.success) {
        throw new Error(response.error || 'Failed to delete flight');
      }

      toast.success(`Flight ${flightNumber} deleted successfully!`);
      setIsDialogOpen(false);
      
      if (onSuccess) {
        onSuccess();
      }
    } catch (error: any) {
      console.error("Error during flight deletion:", error);

      // Handle 400 Bad Request specifically for associated records
      if (error?.response?.status === 400 || error?.message?.includes('tickets')) {
        setAssociationError({
          error: "Cannot delete flight with active tickets",
          associations: { tickets: 1 },
          details: { ticketCount: 1 }
        });
        toast.error("Cannot delete flight with active tickets");
      } else {
        const errorMessage = error?.message || "Something went wrong";
        toast.error(errorMessage);
        setIsDialogOpen(false);
      }
    } finally {
      setLoading(false);
    }
  };

  // Button variants based on props
  const renderTriggerButton = () => {
    // Icon variant - just the icon button
    if (variant === "icon") {
      return (
        <Button
          variant="outline"
          size={size}
          className={`text-red-600 hover:text-red-700 hover:bg-red-50 transition-all duration-200 ${className}`}
          disabled={loading}
        >
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Trash2 className="h-4 w-4" />
          )}
        </Button>
      );
    }

    // Default button with text and icon
    return (
      <Button
        variant="destructive"
        size={size}
        className={`flex items-center gap-2 px-4 py-2 text-white bg-red-600 hover:bg-red-700 transition-all duration-200 ${className}`}
        disabled={loading}
      >
        <Trash className="h-4 w-4" />
        {loading ? (
          <>
            Deleting...
            <Loader2 className="ml-2 h-4 w-4 animate-spin" />
          </>
        ) : (
          "Delete Flight"
        )}
      </Button>
    );
  };

  // Render details of association conflicts
  const renderAssociationDetails = () => {
    if (!associationError) return null;

    return (
      <div className="mt-4 p-4 bg-amber-50 border border-amber-200 rounded-lg">
        <div className="flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 text-amber-600 mt-0.5 flex-shrink-0" />
          <div className="space-y-2">
            <p className="text-sm font-medium text-amber-800">
              This flight cannot be deleted because it has active bookings
            </p>
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-amber-600" />
                <span className="text-sm text-amber-700">
                  Active tickets exist for this flight
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-amber-600" />
                <span className="text-sm text-amber-700">
                  Passengers have booked seats
                </span>
              </div>
            </div>
            <div className="mt-3 p-3 bg-white border border-amber-200 rounded-md">
              <span className="text-xs text-amber-600 font-medium mb-1 block">To delete this flight:</span>
              <ul className="text-xs text-amber-600 space-y-1">
                <li>• Cancel all existing bookings first</li>
                <li>• Refund passengers if necessary</li>
                <li>• Then delete the flight</li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <AlertDialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
      <AlertDialogTrigger asChild onClick={() => {
        setAssociationError(null);
        setIsDialogOpen(true);
      }}>
        {renderTriggerButton()}
      </AlertDialogTrigger>

      <AlertDialogContent className="max-w-lg w-full rounded-xl overflow-hidden border-0 shadow-2xl animate-in fade-in-0 zoom-in-95 data-[state=open]:animate-in data-[state=closed]:animate-out">
        <AlertDialogHeader className={`${associationError ? "border-l-4 border-amber-500 bg-amber-50" : "bg-gradient-to-r from-red-50 to-pink-50"} pb-4 px-6 pt-6`}>
          <AlertDialogTitle className="text-xl font-semibold flex items-center gap-3">
            {associationError ? (
              <>
                <div className="p-2 bg-amber-100 rounded-full">
                  <AlertTriangle className="h-5 w-5 text-amber-600" />
                </div>
                <span className="text-amber-800">Cannot Delete Flight</span>
              </>
            ) : (
              <>
                <div className="p-2 bg-red-100 rounded-full">
                  <Trash2 className="h-5 w-5 text-red-600" />
                </div>
                <span className="text-red-800">Delete Flight {flightNumber}?</span>
              </>
            )}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-gray-600 mt-3 text-base">
            {associationError ? (
              <div className="space-y-2">
                <span>This flight has active bookings and cannot be deleted.</span>
                <div className="flex items-center gap-2 mt-3">
                  <Plane className="h-4 w-4 text-gray-500" />
                  <Badge variant="outline" className="text-xs">
                    Flight {flightNumber}
                  </Badge>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <span>This action will permanently delete flight <strong>{flightNumber}</strong>.</span>
                <span className="text-sm text-gray-500 block">
                  This cannot be undone. Make sure there are no active bookings.
                </span>
                <div className="flex items-center gap-2 mt-3">
                  <Plane className="h-4 w-4 text-gray-500" />
                  <Badge variant="outline" className="text-xs">
                    Flight {flightNumber}
                  </Badge>
                </div>
              </div>
            )}
          </AlertDialogDescription>
          {renderAssociationDetails()}
        </AlertDialogHeader>
        
        <AlertDialogFooter className="mt-6 gap-3 flex-col sm:flex-row px-6 pb-6">
          <AlertDialogCancel 
            disabled={loading}
            className="mt-0 border-gray-200 hover:bg-gray-50 hover:text-gray-800 transition-all duration-200 px-6"
          >
            {associationError ? "Close" : "Cancel"}
          </AlertDialogCancel>
          
          {!associationError && (
            <AlertDialogAction
              onClick={handleDelete}
              disabled={loading}
              className="bg-red-600 hover:bg-red-700 hover:scale-105 active:scale-95 text-white flex items-center justify-center gap-2 transition-all duration-200 shadow-lg px-6"
            >
              {loading ? (
                <>
                  <span>Deleting</span>
                  <span className="flex gap-[2px]">
                    <span className="animate-bounce">.</span>
                    <span className="animate-bounce" style={{ animationDelay: "0.2s" }}>.</span>
                    <span className="animate-bounce" style={{ animationDelay: "0.4s" }}>.</span>
                  </span>
                  <Loader2 className="h-4 w-4 animate-spin ml-1" />
                </>
              ) : (
                <>
                  <Trash className="h-4 w-4" />
                  Confirm Delete
                </>
              )}
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

export default DeleteFlightDialog;
