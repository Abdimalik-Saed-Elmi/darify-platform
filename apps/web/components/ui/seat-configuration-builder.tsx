"use client";

import React, { useState, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { 
  Plus, 
  Trash2, 
  GripVertical, 
  Crown, 
  Briefcase, 
  Coffee, 
  Users,
  AlertTriangle,
  Eye,
  Save,
  RotateCcw
} from 'lucide-react';
// Define SeatClass enum locally to avoid Prisma dependency
export enum SeatClass {
  FIRST = 'FIRST',
  BUSINESS = 'BUSINESS',
  PREMIUM_ECONOMY = 'PREMIUM_ECONOMY',
  ECONOMY = 'ECONOMY'
}

export interface SeatSection {
  id: string;
  name: string;
  seatClass: SeatClass;
  rows: number;
  layout: string; // e.g., "2-2", "3-3-3", "2-3-2"
  startRow: number;
  exitRows: number[];
  features: {
    extraLegroom?: boolean;
    powerOutlets?: boolean;
    wifi?: boolean;
    entertainment?: boolean;
  };
}

export interface SeatConfiguration {
  id: string;
  name: string;
  description: string;
  aircraftModel: string;
  sections: SeatSection[];
  totalSeats: number;
}

interface SeatConfigurationBuilderProps {
  onConfigurationChange: (config: SeatConfiguration) => void;
  initialConfiguration?: SeatConfiguration;
  onPreview?: (config: SeatConfiguration) => void;
  onSave?: (config: SeatConfiguration) => void;
  isLoading?: boolean;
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

const seatClassLabels: Record<SeatClass, string> = {
  FIRST: 'First Class',
  BUSINESS: 'Business Class',
  PREMIUM_ECONOMY: 'Premium Economy',
  ECONOMY: 'Economy Class',
};

export function SeatConfigurationBuilder({
  onConfigurationChange,
  initialConfiguration,
  onPreview,
  onSave,
  isLoading = false
}: SeatConfigurationBuilderProps) {
  const [configuration, setConfiguration] = useState<SeatConfiguration>(
    initialConfiguration || {
      id: '',
      name: '',
      description: '',
      aircraftModel: '',
      sections: [],
      totalSeats: 0
    }
  );

  const [selectedSection, setSelectedSection] = useState<string | null>(null);

  const calculateTotalSeats = useCallback((sections: SeatSection[]) => {
    return sections.reduce((total, section) => {
      const layoutParts = section.layout.split('-');
      const seatsPerRow = layoutParts.reduce((sum, part) => sum + parseInt(part), 0);
      return total + (section.rows * seatsPerRow);
    }, 0);
  }, []);

  const updateConfiguration = useCallback((newConfig: Partial<SeatConfiguration>) => {
    const updated = { ...configuration, ...newConfig };
    if (newConfig.sections) {
      updated.totalSeats = calculateTotalSeats(newConfig.sections);
    }
    setConfiguration(updated);
    onConfigurationChange(updated);
  }, [configuration, onConfigurationChange, calculateTotalSeats]);

  const addSection = () => {
    const newSection: SeatSection = {
      id: `section-${Date.now()}`,
      name: '',
      seatClass: SeatClass.ECONOMY,
      rows: 1,
      layout: '3-3',
      startRow: configuration.sections.length > 0 
        ? Math.max(...configuration.sections.map(s => s.startRow + s.rows)) + 1 
        : 1,
      exitRows: [],
      features: {}
    };

    updateConfiguration({
      sections: [...configuration.sections, newSection]
    });
  };

  const updateSection = (sectionId: string, updates: Partial<SeatSection>) => {
    const updatedSections = configuration.sections.map(section =>
      section.id === sectionId ? { ...section, ...updates } : section
    );
    updateConfiguration({ sections: updatedSections });
  };

  const removeSection = (sectionId: string) => {
    const updatedSections = configuration.sections.filter(section => section.id !== sectionId);
    updateConfiguration({ sections: updatedSections });
    if (selectedSection === sectionId) {
      setSelectedSection(null);
    }
  };

  const moveSection = (fromIndex: number, toIndex: number) => {
    const sections = [...configuration.sections];
    const [movedSection] = sections.splice(fromIndex, 1);
    sections.splice(toIndex, 0, movedSection);
    
    // Recalculate start rows
    let currentRow = 1;
    const updatedSections = sections.map(section => {
      const updatedSection = {
        ...section,
        startRow: currentRow
      };
      currentRow += section.rows;
      return updatedSection;
    });

    updateConfiguration({ sections: updatedSections });
  };

  const toggleExitRow = (sectionId: string, row: number) => {
    const section = configuration.sections.find(s => s.id === sectionId);
    if (!section) return;

    const exitRows = section.exitRows.includes(row)
      ? section.exitRows.filter(r => r !== row)
      : [...section.exitRows, row].sort();

    updateSection(sectionId, { exitRows });
  };

  const validateLayout = (layout: string): boolean => {
    const parts = layout.split('-');
    return parts.every(part => !isNaN(parseInt(part)) && parseInt(part) > 0);
  };

  const getLayoutPreview = (layout: string) => {
    if (!validateLayout(layout)) return 'Invalid layout';
    
    const parts = layout.split('-');
    const seatsPerRow = parts.reduce((sum, part) => sum + parseInt(part), 0);
    return `${seatsPerRow} seats per row (${parts.join('-')})`;
  };

  return (
    <div className="space-y-6">
      {/* Configuration Header */}
      <Card className="border-t-4 border-t-primary">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <GripVertical className="h-5 w-5" />
            Seat Configuration Builder
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="configName">Configuration Name</Label>
              <Input
                id="configName"
                placeholder="e.g., Boeing 737-800 Standard"
                value={configuration.name}
                onChange={(e) => updateConfiguration({ name: e.target.value })}
                className="focus-within:border-primary"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="aircraftModel">Aircraft Model</Label>
              <Input
                id="aircraftModel"
                placeholder="e.g., Boeing 737-800"
                value={configuration.aircraftModel}
                onChange={(e) => updateConfiguration({ aircraftModel: e.target.value })}
                className="focus-within:border-primary"
              />
            </div>
          </div>
          
          <div className="space-y-2">
            <Label htmlFor="description">Description</Label>
            <Input
              id="description"
              placeholder="Brief description of this configuration"
              value={configuration.description}
              onChange={(e) => updateConfiguration({ description: e.target.value })}
              className="focus-within:border-primary"
            />
          </div>

          {/* Configuration Stats */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 p-4 bg-muted/50 rounded-lg">
            <div className="text-center">
              <div className="text-2xl font-bold text-primary">{configuration.sections.length}</div>
              <div className="text-sm text-muted-foreground">Sections</div>
            </div>
            <div className="text-center">
              <div className="text-2xl font-bold text-primary">{configuration.totalSeats}</div>
              <div className="text-sm text-muted-foreground">Total Seats</div>
            </div>
            <div className="text-center">
              <div className="text-2xl font-bold text-primary">
                {configuration.sections.filter(s => s.exitRows.length > 0).length}
              </div>
              <div className="text-sm text-muted-foreground">Exit Rows</div>
            </div>
            <div className="text-center">
              <div className="text-2xl font-bold text-primary">
                {new Set(configuration.sections.map(s => s.seatClass)).size}
              </div>
              <div className="text-sm text-muted-foreground">Classes</div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Sections Management */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <Users className="h-5 w-5" />
              Seat Sections
            </CardTitle>
            <Button onClick={addSection} size="sm">
              <Plus className="h-4 w-4 mr-2" />
              Add Section
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {configuration.sections.length === 0 ? (
            <Alert>
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>
                No seat sections configured. Click "Add Section" to start building your layout.
              </AlertDescription>
            </Alert>
          ) : (
            <div className="space-y-4">
              {configuration.sections.map((section, index) => {
                const IconComponent = seatClassIcons[section.seatClass];
                const seatClassColor = seatClassColors[section.seatClass];
                
                return (
                  <Card 
                    key={section.id} 
                    className={`transition-all hover:shadow-md ${
                      selectedSection === section.id ? 'ring-2 ring-primary' : ''
                    }`}
                  >
                    <CardContent className="p-4">
                      <div className="flex items-start justify-between mb-4">
                        <div className="flex items-center gap-3">
                          <div className={`w-8 h-8 ${seatClassColor} rounded flex items-center justify-center`}>
                            <IconComponent className="w-4 h-4 text-white" />
                          </div>
                          <div>
                            <h3 className="font-medium">{section.name || `${seatClassLabels[section.seatClass]} Section`}</h3>
                            <p className="text-sm text-muted-foreground">
                              Rows {section.startRow}-{section.startRow + section.rows - 1} • {getLayoutPreview(section.layout)}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setSelectedSection(selectedSection === section.id ? null : section.id)}
                          >
                            <Eye className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => removeSection(section.id)}
                            className="text-destructive hover:text-destructive"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>

                      {selectedSection === section.id && (
                        <div className="space-y-4 pt-4 border-t">
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <div className="space-y-2">
                              <Label>Section Name</Label>
                              <Input
                                placeholder="e.g., First Class Cabin"
                                value={section.name}
                                onChange={(e) => updateSection(section.id, { name: e.target.value })}
                              />
                            </div>
                            <div className="space-y-2">
                              <Label>Seat Class</Label>
                              <Select
                                value={section.seatClass}
                                onValueChange={(value: SeatClass) => updateSection(section.id, { seatClass: value })}
                              >
                                <SelectTrigger>
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {Object.entries(seatClassLabels).map(([value, label]) => (
                                    <SelectItem key={value} value={value}>
                                      <div className="flex items-center gap-2">
                                        {React.createElement(seatClassIcons[value as SeatClass], { className: "w-4 h-4" })}
                                        {label}
                                      </div>
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                            <div className="space-y-2">
                              <Label>Number of Rows</Label>
                              <Input
                                type="number"
                                min="1"
                                value={section.rows}
                                onChange={(e) => updateSection(section.id, { rows: parseInt(e.target.value) || 1 })}
                              />
                            </div>
                          </div>

                          <div className="space-y-2">
                            <Label>Seat Layout Pattern</Label>
                            <div className="flex items-center gap-2">
                              <Input
                                placeholder="e.g., 2-2, 3-3-3, 2-3-2"
                                value={section.layout}
                                onChange={(e) => updateSection(section.id, { layout: e.target.value })}
                                className={validateLayout(section.layout) ? '' : 'border-destructive'}
                              />
                              <Badge variant={validateLayout(section.layout) ? 'default' : 'destructive'}>
                                {getLayoutPreview(section.layout)}
                              </Badge>
                            </div>
                            <p className="text-xs text-muted-foreground">
                              Use dashes to separate seat groups (e.g., 2-2 for 2 seats, aisle, 2 seats)
                            </p>
                          </div>

                          {/* Exit Rows */}
                          <div className="space-y-2">
                            <Label>Exit Rows</Label>
                            <div className="flex flex-wrap gap-2">
                              {Array.from({ length: section.rows }, (_, i) => {
                                const rowNumber = section.startRow + i;
                                const isExitRow = section.exitRows.includes(rowNumber);
                                return (
                                  <Button
                                    key={rowNumber}
                                    variant={isExitRow ? "default" : "outline"}
                                    size="sm"
                                    onClick={() => toggleExitRow(section.id, rowNumber)}
                                    className={isExitRow ? "bg-red-500 hover:bg-red-600" : ""}
                                  >
                                    Row {rowNumber}
                                    {isExitRow && <AlertTriangle className="w-3 h-3 ml-1" />}
                                  </Button>
                                );
                              })}
                            </div>
                          </div>

                          {/* Features */}
                          <div className="space-y-2">
                            <Label>Special Features</Label>
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                              {Object.entries(section.features).map(([feature, enabled]) => (
                                <Button
                                  key={feature}
                                  variant={enabled ? "default" : "outline"}
                                  size="sm"
                                  onClick={() => updateSection(section.id, {
                                    features: {
                                      ...section.features,
                                      [feature]: !enabled
                                    }
                                  })}
                                >
                                  {feature.replace(/([A-Z])/g, ' $1').trim()}
                                </Button>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Action Buttons */}
      <div className="flex justify-between">
        <Button
          variant="outline"
          onClick={() => {
            // Add a quick test configuration
            const testConfig: SeatConfiguration = {
              id: 'test',
              name: 'Test Configuration',
              description: 'Quick test layout',
              aircraftModel: 'Test Aircraft',
              sections: [
                {
                  id: 'test-first',
                  name: 'First Class',
                  seatClass: SeatClass.FIRST,
                  rows: 2,
                  layout: '2-2',
                  startRow: 1,
                  exitRows: [1],
                  features: {}
                },
                {
                  id: 'test-economy',
                  name: 'Economy Class',
                  seatClass: SeatClass.ECONOMY,
                  rows: 3,
                  layout: '3-3',
                  startRow: 3,
                  exitRows: [5],
                  features: {}
                }
              ],
              totalSeats: 18
            };
            setConfiguration(testConfig);
            onConfigurationChange(testConfig);
          }}
        >
          Quick Test
        </Button>
        
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={() => {
              onPreview?.(configuration);
            }}
            disabled={configuration.sections.length === 0}
          >
            <Eye className="h-4 w-4 mr-2" />
            Preview Layout
          </Button>
          <Button
            onClick={() => onSave?.(configuration)}
            disabled={configuration.sections.length === 0 || isLoading}
          >
            {isLoading ? (
              <>
                <RotateCcw className="h-4 w-4 mr-2 animate-spin" />
                Saving...
              </>
            ) : (
              <>
                <Save className="h-4 w-4 mr-2" />
                Save Configuration
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
