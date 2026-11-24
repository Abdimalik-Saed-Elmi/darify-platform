"use client";

import React, { useState, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { 
  Crown, 
  Briefcase, 
  Coffee, 
  Users,
  AlertTriangle,
  Plane,
  X
} from 'lucide-react';
// Define SeatClass enum locally to avoid Prisma dependency
export enum SeatClass {
  FIRST = 'FIRST',
  BUSINESS = 'BUSINESS',
  PREMIUM_ECONOMY = 'PREMIUM_ECONOMY',
  ECONOMY = 'ECONOMY'
}
import { SeatSection } from './seat-configuration-builder';

interface SeatLayoutVisualizerProps {
  sections: SeatSection[];
  onSeatClick?: (seatNumber: string, section: SeatSection) => void;
  selectedSeat?: string;
  className?: string;
}

const seatClassIcons: Record<SeatClass, React.ComponentType<any>> = {
  FIRST: Crown,
  BUSINESS: Briefcase,
  PREMIUM_ECONOMY: Coffee,
  ECONOMY: Users,
};

const seatClassColors: Record<SeatClass, string> = {
  FIRST: 'bg-purple-500',
  BUSINESS: 'bg-blue-500',
  PREMIUM_ECONOMY: 'bg-green-500',
  ECONOMY: 'bg-gray-500',
};

const seatClassBorders: Record<SeatClass, string> = {
  FIRST: 'border-purple-600',
  BUSINESS: 'border-blue-600',
  PREMIUM_ECONOMY: 'border-green-600',
  ECONOMY: 'border-gray-600',
};

interface Seat {
  number: string;
  letter: string;
  isWindow: boolean;
  isAisle: boolean;
  isExit: boolean;
  section: SeatSection;
}

export function SeatLayoutVisualizer({
  sections,
  onSeatClick,
  selectedSeat,
  className = ""
}: SeatLayoutVisualizerProps) {
  const [hoveredSeat, setHoveredSeat] = useState<string | null>(null);

  const generateSeats = useCallback((): Seat[] => {
    const seats: Seat[] = [];
    
    sections.forEach(section => {
      const layoutParts = section.layout.split('-');
      let letterCode = 65; // ASCII for 'A'
      
      for (let row = 0; row < section.rows; row++) {
        const rowNumber = section.startRow + row;
        const isExitRow = section.exitRows.includes(rowNumber);
        
        layoutParts.forEach((seatsInGroup, groupIndex) => {
          const seatsInThisGroup = parseInt(seatsInGroup);
          
          for (let seatInGroup = 0; seatInGroup < seatsInThisGroup; seatInGroup++) {
            const letter = String.fromCharCode(letterCode++);
            const seatNumber = `${rowNumber}${letter}`;
            
            const isWindow = groupIndex === 0 && seatInGroup === 0;
            const isAisle = groupIndex < layoutParts.length - 1 && seatInGroup === seatsInThisGroup - 1;
            
            seats.push({
              number: seatNumber,
              letter,
              isWindow,
              isAisle,
              isExit: isExitRow,
              section
            });
          }
        });
        
        letterCode = 65; // Reset for next row
      }
    });
    
    return seats;
  }, [sections]);

  const seats = generateSeats();
  
  // Group seats by row
  const seatsByRow = seats.reduce<{[key: number]: Seat[]}>((acc, seat) => {
    const row = parseInt(seat.number);
    if (!acc[row]) acc[row] = [];
    acc[row].push(seat);
    return acc;
  }, {});

  const sortedRows = Object.keys(seatsByRow).sort((a, b) => parseInt(a) - parseInt(b));

  const getSeatColor = (seat: Seat) => {
    const baseColor = seatClassColors[seat.section.seatClass];
    if (seat.isExit) return 'bg-red-500';
    return baseColor;
  };

  const getSeatBorder = (seat: Seat) => {
    const baseBorder = seatClassBorders[seat.section.seatClass];
    if (seat.isExit) return 'border-red-600';
    return baseBorder;
  };

  return (
    <Card className={`${className}`}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Plane className="h-5 w-5" />
          Seat Layout Preview
        </CardTitle>
      </CardHeader>
      <CardContent>
        {/* Legend */}
        <div className="flex flex-wrap justify-center gap-4 mb-6 p-4 bg-muted/50 rounded-lg">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 bg-purple-500 rounded border-purple-600 border-2 flex items-center justify-center">
              <Crown className="w-3 h-3 text-white" />
            </div>
            <span className="text-sm">First Class</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 bg-blue-500 rounded border-blue-600 border-2 flex items-center justify-center">
              <Briefcase className="w-3 h-3 text-white" />
            </div>
            <span className="text-sm">Business</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 bg-green-500 rounded border-green-600 border-2 flex items-center justify-center">
              <Coffee className="w-3 h-3 text-white" />
            </div>
            <span className="text-sm">Premium Economy</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 bg-gray-500 rounded border-gray-600 border-2 flex items-center justify-center">
              <Users className="w-3 h-3 text-white" />
            </div>
            <span className="text-sm">Economy</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <div className="w-6 h-6 bg-gray-500 rounded border-gray-600 border-2"></div>
              <AlertTriangle className="w-3 h-3 text-red-500 absolute -top-1 -right-1" />
            </div>
            <span className="text-sm">Exit Row</span>
          </div>
        </div>

        {/* Aircraft Nose */}
        <div className="flex justify-center mb-4">
          <div className="bg-gradient-to-r from-gray-200 to-gray-300 px-6 py-2 rounded-full text-sm font-medium text-gray-700">
            Aircraft Nose →
          </div>
        </div>

        {/* Seat Layout */}
        <div className="max-h-96 overflow-y-auto bg-gradient-to-b from-blue-50 to-white rounded-lg p-4 border">
          <div className="space-y-2">
            {sortedRows.map(row => {
              const rowSeats = seatsByRow[parseInt(row)];
              const firstSeat = rowSeats[0];
              const section = firstSeat.section;
              const IconComponent = seatClassIcons[section.seatClass];
              
              return (
                <div key={row} className="flex justify-center items-center gap-4">
                  {/* Row Number */}
                  <div className="w-8 text-center text-sm font-medium text-gray-500">
                    {row}
                  </div>
                  
                  {/* Seats */}
                  <div className="flex gap-1">
                    {rowSeats
                      .sort((a, b) => a.number.localeCompare(b.number))
                      .map((seat, index) => {
                        const isSelected = selectedSeat === seat.number;
                        const isHovered = hoveredSeat === seat.number;
                        
                        return (
                          <React.Fragment key={seat.number}>
                            <div
                              className={`
                                w-8 h-8 rounded border-2 flex items-center justify-center text-xs font-medium cursor-pointer
                                transition-all duration-200 hover:scale-110 hover:shadow-md
                                ${getSeatColor(seat)} ${getSeatBorder(seat)}
                                ${isSelected ? 'ring-2 ring-yellow-400 ring-offset-2' : ''}
                                ${isHovered ? 'scale-105 shadow-lg' : ''}
                              `}
                              onClick={() => onSeatClick?.(seat.number, seat.section)}
                              onMouseEnter={() => setHoveredSeat(seat.number)}
                              onMouseLeave={() => setHoveredSeat(null)}
                              title={`${seat.number} - ${seat.section.name || seat.section.seatClass}${seat.isExit ? ' (Exit Row)' : ''}`}
                            >
                              {seat.isExit ? (
                                <AlertTriangle className="w-3 h-3 text-white" />
                              ) : (
                                <span className="text-white font-bold">{seat.letter}</span>
                              )}
                            </div>
                            
                            {/* Aisle Gap */}
                            {seat.isAisle && index < rowSeats.length - 1 && (
                              <div className="w-4 flex items-center justify-center">
                                <div className="w-full h-px bg-gray-300"></div>
                              </div>
                            )}
                          </React.Fragment>
                        );
                      })}
                  </div>
                  
                  {/* Section Info */}
                  <div className="flex items-center gap-2 ml-4">
                    <div className={`w-4 h-4 ${seatClassColors[section.seatClass]} rounded border ${seatClassBorders[section.seatClass]} flex items-center justify-center`}>
                      <IconComponent className="w-2 h-2 text-white" />
                    </div>
                    <span className="text-xs text-gray-500">
                      {section.name || section.seatClass}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Statistics */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-6">
          <div className="text-center p-3 bg-blue-50 rounded-lg">
            <div className="text-xl font-bold text-blue-700">{seats.length}</div>
            <div className="text-xs text-blue-600">Total Seats</div>
          </div>
          <div className="text-center p-3 bg-purple-50 rounded-lg">
            <Crown className="h-4 w-4 mx-auto mb-1 text-purple-600" />
            <div className="text-lg font-bold text-purple-700">
              {seats.filter(s => s.section.seatClass === 'FIRST').length}
            </div>
            <div className="text-xs text-purple-600">First</div>
          </div>
          <div className="text-center p-3 bg-blue-50 rounded-lg">
            <Briefcase className="h-4 w-4 mx-auto mb-1 text-blue-600" />
            <div className="text-lg font-bold text-blue-700">
              {seats.filter(s => s.section.seatClass === 'BUSINESS').length}
            </div>
            <div className="text-xs text-blue-600">Business</div>
          </div>
          <div className="text-center p-3 bg-red-50 rounded-lg">
            <AlertTriangle className="h-4 w-4 mx-auto mb-1 text-red-600" />
            <div className="text-lg font-bold text-red-700">
              {seats.filter(s => s.isExit).length}
            </div>
            <div className="text-xs text-red-600">Exit Rows</div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
