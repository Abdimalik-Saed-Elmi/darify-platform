"use client";

import { Card } from "@/components/ui/card";
import { LucideIcon } from "lucide-react";
import Link from "next/link";
import { memo } from "react";

interface StatCardProps {
  title: string;
  value: string | number;
  icon: LucideIcon;
  href?: string;
  gradient?: string;
  iconGradient?: string;
  subtitle?: string;
  footer?: React.ReactNode;
}

const StatCard = memo(({
  title,
  value,
  icon: Icon,
  href,
  gradient = "from-primary/12 to-primary/5",
  iconGradient = "from-primary to-orange-700",
  subtitle,
  footer
}: StatCardProps) => {
  const cardContent = (
    <Card className="group relative overflow-hidden bg-card border border-primary/15 rounded-2xl shadow-lg hover:shadow-xl transition-all duration-300 cursor-pointer hover:-translate-y-1">
      <div className={`absolute inset-0 bg-gradient-to-br ${gradient} opacity-0 group-hover:opacity-100 transition-opacity duration-300`} />
      <div className="relative p-4">
        <div className="flex items-center justify-between mb-3">
          <div className={`p-2 bg-gradient-to-br ${iconGradient} rounded-lg shadow-lg shadow-primary/20`}>
            <Icon className="w-5 h-5 text-white" />
          </div>
          <div className="text-right">
            <div className="text-xs text-primary uppercase tracking-wide font-medium">{title}</div>
          </div>
        </div>
        <div className="text-2xl font-bold text-foreground mb-1">{value}</div>
        {subtitle && <div className="text-sm text-muted-foreground">{subtitle}</div>}
        {footer}
      </div>
    </Card>
  );

  if (href) {
    return <Link href={href}>{cardContent}</Link>;
  }

  return cardContent;
});

StatCard.displayName = "StatCard";

export default StatCard;
