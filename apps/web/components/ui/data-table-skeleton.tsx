"use client";

import { Skeleton } from "@/components/ui/skeleton";

export function DataTableSkeleton() {
  return (
    <div className="space-y-4">
      {/* Header skeleton */}
      <div className="flex items-center justify-between mb-4">
        <Skeleton className="h-9 w-[250px] bg-gray-200" />
        <div className="flex items-center gap-2">
          <Skeleton className="h-9 w-[100px] bg-gray-200" />
          <Skeleton className="h-9 w-[120px] bg-gray-200" />
        </div>
      </div>
      
      {/* Table skeleton */}
      <div className="rounded-md border">
        <div className="h-9 border-b bg-muted/40 flex items-center">
          {/* Table header */}
          <div className="flex w-full px-3">
            {[25, 15, 20, 15, 15, 10].map((width, i) => (
              <div key={i} style={{ width: `${width}%` }} className="mr-2">
                <Skeleton className="h-3.5 w-[80%] bg-gray-200" />
              </div>
            ))}
          </div>
        </div>
        
        {/* Table rows */}
        {[...Array(6)].map((_, index) => (
          <div key={index} className="h-11 border-b flex items-center px-3">
            <div className="flex w-full">
              {[25, 15, 20, 15, 15, 10].map((width, i) => (
                <div key={i} style={{ width: `${width}%` }} className="mr-2">
                  <Skeleton className={i === 5 ? "h-4 w-[40%] bg-gray-200" : "h-4 w-[80%] bg-gray-200"} />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      
      {/* Pagination skeleton */}
      <div className="flex items-center justify-between mt-4">
        <Skeleton className="h-9 w-[200px] bg-gray-200" />
        <div className="flex items-center gap-2">
          <Skeleton className="h-8 w-8 rounded-md bg-gray-200" />
          <Skeleton className="h-8 w-8 rounded-md bg-gray-200" />
          <Skeleton className="h-8 w-8 rounded-md bg-gray-200" />
        </div>
      </div>
    </div>
  );
}
