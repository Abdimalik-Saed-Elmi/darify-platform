"use client";

import { Suspense, lazy } from "react";
import { Skeleton } from "@/components/ui/skeleton";

// Lazy load chart components
const PieChartComponent = lazy(() => import("./PieChartComponent"));
const AreaChartComponent = lazy(() => import("./AreaChartComponent"));
const LineChartComponent = lazy(() => import("./LineChartComponent"));

interface ChartWrapperProps {
  type: "pie" | "area" | "line";
  data: any[];
  [key: string]: any;
}

const ChartSkeleton = () => (
  <div className="h-72 flex items-center justify-center">
    <Skeleton className="w-full h-full" />
  </div>
);

export default function ChartWrapper({ type, ...props }: ChartWrapperProps) {
  return (
    <Suspense fallback={<ChartSkeleton />}>
      {type === "pie" && <PieChartComponent {...props} />}
      {type === "area" && <AreaChartComponent {...props} />}
      {type === "line" && <LineChartComponent {...props} />}
    </Suspense>
  );
}

