"use client";

import { useParams } from "next/navigation";

import { FloorUnitsView } from "../../../_components/FloorUnitsView";

export default function FloorUnitsPage() {
  const params = useParams();
  const buildingId = params?.buildingId as string;
  const floorNumber = parseInt(String(params?.floorNumber ?? ""), 10);

  if (!buildingId || Number.isNaN(floorNumber) || floorNumber < 1) {
    return (
      <main className="min-h-screen bg-slate-50/50 p-4 md:p-8">
        <div className="mx-auto max-w-7xl text-sm text-red-600">
          Invalid floor link. Use the floors list to open a building floor.
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50/50 p-4 md:p-8">
      <div className="mx-auto max-w-7xl">
        <FloorUnitsView buildingId={buildingId} floorNumber={floorNumber} />
      </div>
    </main>
  );
}
