"use client"

import * as React from "react"
import Link from "next/link"
import { ChevronsUpDown, Plus, Building, Check, Globe } from "lucide-react"

import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem
} from "@/components/ui/dropdown-menu"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"

export function TeamSwitcher({
  teams,
}: {
  teams: {
    name: string
    logo: React.ElementType
    plan: string
  }[]
}) {
  const { isMobile } = useSidebar()
  const [activeTeam, setActiveTeam] = React.useState(teams[0])
  const [switcherValue, setSwitcherValue] = React.useState("airline")
  
  // Mock additional teams for the dropdown demo
  const allTeams = [
    { id: "airline", name: "SkyAir Airlines", logo: Globe, plan: "Enterprise" },
    { id: "agency", name: "Global Travel Agency", logo: Building, plan: "Premium" },
    { id: "travel", name: "SkyProperty", logo: Globe, plan: "Standard" }
  ]

  const handleTeamChange = (value: string) => {
    setSwitcherValue(value)
    const team = allTeams.find(team => team.id === value)
    if (team) {
      setActiveTeam({
        name: team.name,
        logo: team.logo,
        plan: team.plan
      })
    }
  }

  return (
    <>
      <SidebarMenu>
        <SidebarMenuItem>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <SidebarMenuButton
                size="lg"
                className="group bg-muted/50 data-[state=open]:bg-accent data-[state=open]:text-accent-foreground hover:bg-accent hover:text-accent-foreground transition-all duration-200"
              >
                <div className="flex aspect-square h-9 w-9 items-center justify-center rounded-md bg-primary text-primary-foreground shadow-sm transition-transform group-hover:scale-105">
                  <activeTeam.logo className="h-4 w-4" />
                </div>
                <div className="grid flex-1 text-left text-sm leading-tight">
                  <span className="truncate font-semibold group-hover:text-primary transition-colors">
                    {activeTeam.name}
                  </span>
                  <div className="flex items-center gap-1">
                    <span className="truncate text-xs text-muted-foreground">{activeTeam.plan}</span>
                    <Badge variant="outline" className="h-4 text-[10px] font-normal px-1">Active</Badge>
                  </div>
                </div>
                <ChevronsUpDown className="ml-auto h-4 w-4 text-muted-foreground transition-transform group-hover:text-foreground group-data-[state=open]:rotate-180" />
              </SidebarMenuButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent 
              className="w-[--radix-dropdown-menu-trigger-width] min-w-60 rounded-lg"
              side={isMobile ? "bottom" : "right"}
              align="end"
              sideOffset={8}
            >
              <DropdownMenuLabel>
                <div className="flex items-center justify-between">
                  <span>Organization</span>
                  <Link href="/dashboard/global/companies/new">
                    <Button variant="ghost" size="icon" className="h-8 w-8">
                      <Plus className="h-4 w-4" />
                      <span className="sr-only">Add Organization</span>
                    </Button>
                  </Link>
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuRadioGroup value={switcherValue} onValueChange={handleTeamChange}>
                {allTeams.map((team) => (
                  <DropdownMenuRadioItem 
                    key={team.id} 
                    value={team.id}
                    className="group cursor-pointer"
                  >
                    <div className="flex w-full items-center gap-2">
                      <div className={cn(
                        "flex h-8 w-8 items-center justify-center rounded-md",
                        switcherValue === team.id ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                      )}>
                        <team.logo className="h-4 w-4" />
                      </div>
                      <div className="flex-1 text-left">
                        <p className="text-sm font-medium">{team.name}</p>
                        <p className="text-xs text-muted-foreground">{team.plan}</p>
                      </div>
                      {switcherValue === team.id && (
                        <Check className="h-4 w-4 text-primary" />
                      )}
                    </div>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link 
                  href="/dashboard/global/companies" 
                  className="cursor-pointer flex w-full items-center"
                >
                  <Globe className="mr-2 h-4 w-4" />
                  <span>Manage Organizations</span>
                </Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </SidebarMenuItem>
      </SidebarMenu>
    </>
  )
}
