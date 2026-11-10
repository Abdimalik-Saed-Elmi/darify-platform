// Follows: app/dashboard/admin/units/page.tsx (thin wrapper around the screen; catalogue row 27)
import { TitleUnitList } from "./_components/TitleUnitList";

export default function TitlesPage() {
  return (
    <main className="min-h-screen bg-slate-50/50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl">
        <TitleUnitList />
      </div>
    </main>
  );
}
