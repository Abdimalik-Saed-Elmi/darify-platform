"use client";

import { Card } from "@/components/ui/card";

export default function LoadingSkeleton() {
  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-blue-50 px-4 py-8">
      {/* Dashboard Title Skeleton */}
      <div className="mb-8">
        <div className="h-8 bg-blue-200 rounded-lg w-64 mb-2 animate-pulse"></div>
        <div className="h-5 bg-blue-200 rounded-lg w-96 animate-pulse"></div>
      </div>

      {/* Main Stats Cards Skeleton */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {Array.from({ length: 4 }).map((_, i) => (
          <Card key={i} className="group relative overflow-hidden bg-white border border-blue-200 rounded-2xl shadow-lg">
            <div className="relative p-4">
              <div className="flex items-center justify-between mb-3">
                <div className="p-2 bg-blue-200 rounded-lg animate-pulse">
                  <div className="w-5 h-5 bg-blue-300 rounded"></div>
                </div>
                <div className="text-right">
                  <div className="h-3 bg-blue-200 rounded w-16 animate-pulse"></div>
                </div>
              </div>
              <div className="h-6 bg-blue-200 rounded w-12 mb-1 animate-pulse"></div>
              <div className="h-4 bg-blue-200 rounded w-20 mb-3 animate-pulse"></div>
              <div className="flex items-center">
                <div className="w-3 h-3 bg-blue-200 rounded mr-1 animate-pulse"></div>
                <div className="h-3 bg-blue-200 rounded w-20 animate-pulse"></div>
              </div>
            </div>
          </Card>
        ))}
      </div>

      {/* Today's Summary Cards Skeleton */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        {Array.from({ length: 4 }).map((_, i) => (
          <Card key={i} className="group relative overflow-hidden bg-white border border-blue-200 rounded-2xl shadow-lg">
            <div className="relative p-4 text-center">
              <div className="inline-flex items-center justify-center w-10 h-10 bg-blue-200 rounded-lg mb-3 animate-pulse">
                <div className="w-5 h-5 bg-blue-300 rounded"></div>
              </div>
              <div className="h-4 bg-blue-200 rounded w-20 mb-2 animate-pulse"></div>
              <div className="h-5 bg-blue-200 rounded w-16 mb-1 animate-pulse"></div>
              <div className="flex items-center justify-center">
                <div className="w-3 h-3 bg-blue-200 rounded mr-1 animate-pulse"></div>
                <div className="h-3 bg-blue-200 rounded w-16 animate-pulse"></div>
              </div>
            </div>
          </Card>
        ))}
      </div>

      {/* Charts Section Skeleton */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {Array.from({ length: 2 }).map((_, i) => (
          <Card key={i} className="p-6 rounded-xl shadow-lg bg-white/80 backdrop-blur">
            <div className="flex items-center justify-between mb-6">
              <div className="h-6 bg-blue-200 rounded-lg w-40 animate-pulse"></div>
              <div className="h-8 bg-blue-200 rounded-lg w-20 animate-pulse"></div>
            </div>
            <div className="h-72 bg-blue-100 rounded-lg animate-pulse"></div>
          </Card>
        ))}
      </div>
    </div>
  );
}

