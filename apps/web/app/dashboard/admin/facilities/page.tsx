"use client";

import { FacilityList } from "./_components/List";

export default function FacilitiesPage() {
  return (
    <main
      className="min-h-screen p-4 md:p-8"
      style={{
        background:
          "radial-gradient(circle at 15% 10%, #dbeafe 0%, #f8fafc 28%, #fefce8 100%)",
      }}
    >
      <div className="mx-auto max-w-7xl">
        <FacilityList />
      </div>
    </main>
  );
}
