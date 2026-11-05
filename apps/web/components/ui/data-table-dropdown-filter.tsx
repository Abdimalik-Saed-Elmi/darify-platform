import * as React from "react";
import { Column } from "@tanstack/react-table";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { CheckIcon, ChevronsUpDown } from "lucide-react";
import { useState } from "react";

interface DataTableDropdownFilterProps<TData, TValue> {
  column?: Column<TData, TValue>;
  title?: string;
  options: {
    label: string;
    value: string;
  }[];
}

export function DataTableDropdownFilter<TData, TValue>({
  column,
  title,
  options,
}: DataTableDropdownFilterProps<TData, TValue>) {
  const [open, setOpen] = React.useState(false);
  
  // Get the filter value directly from the column
  const filterValue = column?.getFilterValue() as any[];
  
  // Handle option selection
  const handleSelect = (value: string) => {
    try {
      if (!column) {
        return;
      }
      
      if (value === "") {
        // Clear filter
        column.setFilterValue(undefined);
      } else if (title === "Status") {
        // For Status column, we need to handle boolean values but pass them as string to avoid issues
        column.setFilterValue([value]); // Pass the string value directly - our filter will handle the conversion
      } else {
        // Regular string value
        column.setFilterValue([value]);
      }
      
      // Close popover after selection
      setTimeout(() => setOpen(false), 100);
    } catch (err) {
      // Handle errors silently
    }
  };
  
  // Determine the currently selected label
  const getSelectedLabel = () => {
    if (!filterValue || filterValue.length === 0) return "All";
    
    if (title === "Status" && typeof filterValue[0] === "boolean") {
      // For boolean values
      const strValue = filterValue[0] ? "true" : "false";
      return options.find(opt => opt.value === strValue)?.label || "All";
    } else {
      // For string values
      return options.find(opt => opt.value === filterValue[0])?.label || "All";
    }
  };

  return (
    <Popover 
      open={open} 
      onOpenChange={setOpen}
    >
      <PopoverTrigger asChild>
        <Button 
          variant="outline" 
          size="sm" 
          className="h-9 border-dashed bg-background flex items-center justify-between focus:ring-2 focus:ring-ring focus:ring-offset-2 cursor-pointer hover:bg-muted/20"
          onClick={(e) => {
            e.stopPropagation();
            setOpen(!open);
          }}
        >
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium">{title}:</span>
            <span className="text-xs bg-muted rounded px-1.5 py-0.5 font-medium">
              {getSelectedLabel()}
            </span>
          </div>
          <ChevronsUpDown className="ml-2 h-4 w-4 text-muted-foreground shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent 
        className="w-[200px] p-3 z-[9999] shadow-lg bg-white border-2 border-gray-200" 
        align="start" 
        sideOffset={8}
      >
        <div className="space-y-2">
          <div 
            className="flex items-center space-x-2 rounded-md hover:bg-muted/80 px-3 py-2 cursor-pointer border border-gray-200"
            onClick={() => handleSelect("")}
          >
            <div className={`h-4 w-4 rounded-full border ${!filterValue ? 'bg-primary border-primary' : 'border-gray-400'}`}>
              {!filterValue && (
                <div className="h-2 w-2 rounded-full bg-white m-[3px]" />
              )}
            </div>
            <span className="text-sm font-medium">All</span>
          </div>
          
          {options.map((option) => {
            // Determine if this option is selected
            let isSelected = false;
            
            if (filterValue && filterValue.length > 0) {
              if (title === "Status") {
                // For Status filter, compare based on the string value "true"/"false"
                const filterStr = String(filterValue[0]).toLowerCase();
                const optionStr = String(option.value).toLowerCase();
                isSelected = filterStr === optionStr;
              } else {
                // Regular string comparison for other filters
                isSelected = String(filterValue[0]) === option.value;
              }
            }
            
            return (
              <div 
                key={option.value}
                className="flex items-center space-x-2 rounded-md hover:bg-muted/80 px-3 py-2 cursor-pointer border border-gray-200"
                onClick={() => handleSelect(option.value)}
              >
                <div className={`h-4 w-4 rounded-full border ${isSelected ? 'bg-primary border-primary' : 'border-gray-400'}`}>
                  {isSelected && (
                    <div className="h-2 w-2 rounded-full bg-white m-[3px]" />
                  )}
                </div>
                <span className="text-sm font-medium">{option.label}</span>
              </div>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
