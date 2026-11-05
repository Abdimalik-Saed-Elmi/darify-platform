"use client";

import * as React from "react";
import { Check, ChevronsUpDown, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

interface Airport {
  code: string;
  name: string;
  city: string;
  country: string;
  latitude: number;
  longitude: number;
}

interface AirportSelectorProps {
  airports: Airport[];
  value: string;
  onValueChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  excludeAirport?: string; // Airport code to exclude from options
}

export function AirportSelector({
  airports,
  value,
  onValueChange,
  placeholder = "Select airport...",
  disabled = false,
  excludeAirport,
}: AirportSelectorProps) {
  const [open, setOpen] = React.useState(false);
  const [searchTerm, setSearchTerm] = React.useState("");

  const selectedAirport = airports.find((airport) => airport.code === value);
  
  // Filter out excluded airport and apply search filter
  const availableAirports = airports
    .filter(airport => airport.code !== excludeAirport)
    .filter(airport => 
      airport.code.toLowerCase().includes(searchTerm.toLowerCase()) ||
      airport.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      airport.city.toLowerCase().includes(searchTerm.toLowerCase()) ||
      airport.country.toLowerCase().includes(searchTerm.toLowerCase())
    );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className={cn(
            "w-full justify-between font-normal",
            !value && "text-muted-foreground"
          )}
          disabled={disabled}
        >
          <div className="flex items-center gap-2">
            <Search className="h-4 w-4 text-muted-foreground" />
            {selectedAirport ? (
              <div className="flex flex-col items-start">
                <span className="font-medium">{selectedAirport.code}</span>
                <span className="text-xs text-muted-foreground">
                  {selectedAirport.name}, {selectedAirport.city}
                </span>
              </div>
            ) : (
              placeholder
            )}
          </div>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[400px] p-0 z-50" align="start">
        <div className="p-3">
          <Input
            placeholder="Search airports..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="mb-3"
          />
          <div className="max-h-[300px] overflow-y-auto space-y-1">
            {availableAirports.length === 0 ? (
              <div className="py-6 text-center text-sm text-muted-foreground">
                No airport found.
              </div>
            ) : (
              availableAirports.map((airport) => (
                <div
                  key={airport.code}
                  className={cn(
                    "flex items-center justify-between p-2 rounded-md cursor-pointer hover:bg-accent transition-colors",
                    value === airport.code && "bg-accent"
                  )}
                  onClick={() => {
                    onValueChange(airport.code);
                    setOpen(false);
                    setSearchTerm("");
                  }}
                >
                  <div className="flex flex-col">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{airport.code}</span>
                      <span className="text-sm text-muted-foreground">
                        {airport.name}
                      </span>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {airport.city}, {airport.country}
                    </span>
                  </div>
                  <Check
                    className={cn(
                      "ml-auto h-4 w-4",
                      value === airport.code ? "opacity-100" : "opacity-0"
                    )}
                  />
                </div>
              ))
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
