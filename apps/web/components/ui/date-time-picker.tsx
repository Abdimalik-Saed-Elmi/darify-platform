"use client";

import * as React from "react";
import { Calendar as CalendarIcon, Clock, X, ChevronUp, ChevronDown } from "lucide-react";
import { format, addDays } from "date-fns";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";

interface DateTimePickerProps {
    date?: Date;
    setDate: (date: Date | undefined) => void;
    placeholder?: string;
    disabled?: boolean;
    className?: string;
}

export function DateTimePicker({
    date,
    setDate,
    placeholder = "Pick a date and time",
    disabled = false,
    className,
}: DateTimePickerProps) {
    const [time, setTime] = React.useState({
        hours: date?.getHours().toString().padStart(2, '0') || '00',
        minutes: date?.getMinutes().toString().padStart(2, '0') || '00',
        period: (date?.getHours() ?? 0) >= 12 ? "PM" : "AM",
    });

    React.useEffect(() => {
        if (date) {
            const hours = date.getHours();
            setTime({
                hours: (hours % 12 || 12).toString().padStart(2, '0'),
                minutes: date.getMinutes().toString().padStart(2, '0'),
                period: hours >= 12 ? "PM" : "AM"
            });
        }
    }, [date]);

    const handleDateSelect = (selectedDate: Date | undefined) => {
        if (selectedDate) {
            const newDate = new Date(selectedDate);
            const hoursValue = parseInt(time.hours);
            const adjustedHours = time.period === "PM" && hoursValue !== 12 
                ? hoursValue + 12 
                : time.period === "AM" && hoursValue === 12 
                    ? 0 
                    : hoursValue;
            
            newDate.setHours(adjustedHours, parseInt(time.minutes), 0, 0);
            setDate(newDate);
        } else {
            setDate(undefined);
        }
    };

    const handleTimeChange = (field: 'hours' | 'minutes' | 'period', value: string) => {
        const newTime = { ...time, [field]: value };
        setTime(newTime);
        
        if (date) {
            const newDate = new Date(date);
            const hoursValue = parseInt(newTime.hours);
            const adjustedHours = newTime.period === "PM" && hoursValue !== 12 
                ? hoursValue + 12 
                : newTime.period === "AM" && hoursValue === 12 
                    ? 0 
                    : hoursValue;
            
            newDate.setHours(adjustedHours, parseInt(newTime.minutes), 0, 0);
            setDate(newDate);
        }
    };

    const clearDate = (e: React.MouseEvent) => {
        e.stopPropagation();
        setDate(undefined);
    };

    const setQuickDate = (days: number) => {
        const today = new Date();
        const newDate = addDays(today, days);
        const hoursValue = parseInt(time.hours);
        const adjustedHours = time.period === "PM" && hoursValue !== 12 
            ? hoursValue + 12 
            : time.period === "AM" && hoursValue === 12 
                ? 0 
                : hoursValue;
        
        newDate.setHours(adjustedHours, parseInt(time.minutes), 0, 0);
        setDate(newDate);
    };

    return (
        <div className={cn("relative", className)}>
            <Popover>
                <PopoverTrigger asChild>
                    <Button
                        variant={"outline"}
                        className={cn(
                            "w-full justify-start text-left font-normal transition-all",
                            !date && "text-muted-foreground",
                            "hover:bg-accent hover:text-accent-foreground hover:shadow-md"
                        )}
                        disabled={disabled}
                    >
                        <div className="flex items-center justify-between w-full">
                            <div className="flex items-center">
                                <CalendarIcon className="mr-2 h-4 w-4 text-primary transition-all duration-200 group-hover:scale-110" />
                                {date ? format(date, "MMM dd, yyyy 'at' HH:mm") : <span>{placeholder}</span>}
                            </div>
                            {date && (
                                <X 
                                    className="h-4 w-4 opacity-70 hover:opacity-100 cursor-pointer" 
                                    onClick={clearDate}
                                />
                            )}
                        </div>
                    </Button>
                </PopoverTrigger>
                <PopoverContent 
                    className="w-auto p-0 bg-card/95 backdrop-blur-sm border-primary/20 shadow-lg z-50"
                    align="start"
                    sideOffset={5}
                    side="bottom"
                    avoidCollisions={true}
                    collisionPadding={10}
                >
                    <div className="space-y-2 p-3">
                        <div className="flex gap-2">
                            <Button
                                size="sm"
                                variant="outline"
                                className="text-xs flex-1 hover:bg-primary hover:text-white"
                                onClick={() => setQuickDate(0)}
                            >
                                Today
                            </Button>
                            <Button
                                size="sm"
                                variant="outline"
                                className="text-xs flex-1 hover:bg-primary hover:text-white"
                                onClick={() => setQuickDate(1)}
                            >
                                Tomorrow
                            </Button>
                        </div>
                        
                        <div className="flex">
                            <Calendar
                                mode="single"
                                selected={date}
                                onSelect={handleDateSelect}
                                initialFocus
                                className="rounded-md border-0"
                            />
                            <div className="border-l p-3 space-y-3 min-w-[150px]">
                                <div className="flex items-center gap-2">
                                    <Clock className="h-4 w-4 text-primary" />
                                    <span className="text-sm font-medium">Time</span>
                                </div>
                                
                                <div className="grid gap-2">
                                    <Select value={time.hours} onValueChange={(value) => handleTimeChange('hours', value)}>
                                        <SelectTrigger className="w-full">
                                            <SelectValue placeholder="Hour" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {Array.from({ length: 12 }, (_, i) => (
                                                <SelectItem key={i} value={(i === 0 ? 12 : i).toString().padStart(2, '0')}>
                                                    {(i === 0 ? 12 : i).toString().padStart(2, '0')}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                    
                                    <Select value={time.minutes} onValueChange={(value) => handleTimeChange('minutes', value)}>
                                        <SelectTrigger className="w-full">
                                            <SelectValue placeholder="Minute" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {Array.from({ length: 60 }, (_, i) => (
                                                <SelectItem key={i} value={i.toString().padStart(2, '0')}>
                                                    {i.toString().padStart(2, '0')}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                    
                                    <div className="flex gap-2">
                                        <Button
                                            variant={time.period === "AM" ? "default" : "outline"}
                                            size="sm"
                                            className="flex-1"
                                            onClick={() => handleTimeChange('period', 'AM')}
                                        >
                                            AM
                                        </Button>
                                        <Button
                                            variant={time.period === "PM" ? "default" : "outline"}
                                            size="sm"
                                            className="flex-1"
                                            onClick={() => handleTimeChange('period', 'PM')}
                                        >
                                            PM
                                        </Button>
                                    </div>
                                    
                                    <Button
                                        size="sm"
                                        variant="secondary"
                                        className="mt-2"
                                        onClick={() => {
                                            const now = new Date();
                                            setDate(now);
                                        }}
                                    >
                                        Use Current Time
                                    </Button>
                                </div>
                            </div>
                        </div>
                    </div>
                </PopoverContent>
            </Popover>
        </div>
    );
}
