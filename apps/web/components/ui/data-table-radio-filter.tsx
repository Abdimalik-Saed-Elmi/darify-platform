import * as React from "react";
import { Column } from "@tanstack/react-table";
import { cn } from "@/lib/utils";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";

interface DataTableRadioFilterProps<TData, TValue> {
  column?: Column<TData, TValue>;
  title?: string;
  options: {
    label: string;
    value: string;
  }[];
}

export function DataTableRadioFilter<TData, TValue>({
  column,
  title,
  options,
}: DataTableRadioFilterProps<TData, TValue>) {
  // Start with 'all' as the default value
  const [selectedValue, setSelectedValue] = React.useState<string>("");
  
  // Handle radio change
  const handleValueChange = (value: string) => {
    setSelectedValue(value);
    
    if (value === "") {
      // Clear the filter when "All" is selected
      column?.setFilterValue(undefined);
    } else {
      // Set the filter value to an array containing only the selected value
      column?.setFilterValue([value]);
    }
  };

  return (
    <div className="flex flex-col space-y-2 border rounded-md p-3 bg-card shadow-sm">
      <h4 className="font-medium text-sm mb-1 text-muted-foreground">{title}</h4>
      <RadioGroup 
        value={selectedValue} 
        onValueChange={handleValueChange}
        className="flex flex-col gap-2"
      >
        <div className="flex items-center space-x-2">
          <RadioGroupItem value="" id={`${title?.toLowerCase()}-all`} />
          <Label htmlFor={`${title?.toLowerCase()}-all`}>All</Label>
        </div>
        
        {options.map((option) => (
          <div key={option.value} className="flex items-center space-x-2">
            <RadioGroupItem 
              value={option.value} 
              id={`${title?.toLowerCase()}-${option.value}`} 
            />
            <Label htmlFor={`${title?.toLowerCase()}-${option.value}`}>{option.label}</Label>
          </div>
        ))}
      </RadioGroup>
    </div>
  );
}
