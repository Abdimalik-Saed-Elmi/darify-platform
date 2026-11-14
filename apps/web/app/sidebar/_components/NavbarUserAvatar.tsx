"use client"
import React, { useState } from 'react'

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { LogOut, X, ChevronDown, Mail } from 'lucide-react'
import { signOut } from 'next-auth/react'
import { motion } from 'framer-motion'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

export interface UserProps {
    id?: string;
    name?: string | null;
    email?: string | null;
    image?: string | null;
    role?: string;
}

const getInitials = (name: string | null | undefined): string => {
    if (!name || typeof name !== "string" || name.trim().length === 0) return "U";
    const nameParts = name.trim().split(/\s+/).filter(Boolean);
    if (nameParts.length >= 2) {
        return `${nameParts[0][0]}${nameParts[1][0]}`.toUpperCase();
    }
    return nameParts[0][0].toUpperCase();
}

const NavbarUserAvatar = ({ user, variant = "light" }: { user: UserProps; variant?: "light" | "dark" }) => {
    const [showSignOutDialog, setShowSignOutDialog] = useState(false);

    const displayName = (name: string | null | undefined): string => {
        if (!name) return "User";
        if (name.length > 20) {
            return name.substring(0, 17) + "...";
        }
        return name;
    };

    const handleSignOut = () => {
        setShowSignOutDialog(false);
        signOut({ callbackUrl: "/auth/sign-in" });
    };
    
    const roleLabel = user.role === "ADMIN" ? "Admin" : (user.role ? String(user.role).replace(/_/g, " ") : "User");

    if (variant === "dark") {
        return (
            <>
                <div className="flex items-center gap-2">
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <button
                                type="button"
                                className="flex items-center gap-[7px] rounded-[20px] border border-[var(--line)] py-[3px] pr-[9px] pl-[3px] text-left transition-colors hover:bg-[var(--bg)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--navy)]/30"
                            >
                                <Avatar className="h-[26px] w-[26px]">
                                    <AvatarImage src={user?.image!} />
                                    <AvatarFallback className="bg-[linear-gradient(145deg,#F2AE33,#DE8E09)] text-[11px] font-extrabold text-[#3A2600]">
                                        {getInitials(user?.name)}
                                    </AvatarFallback>
                                </Avatar>
                                <span className="hidden min-w-0 sm:block">
                                    <span className="block max-w-[120px] truncate text-[11.5px] leading-[1.15] font-[650] text-[var(--ink-2)]">
                                        {displayName(user.name)}
                                    </span>
                                    <span className="block text-[9px] capitalize text-[var(--ink-3)]">{roleLabel}</span>
                                </span>
                                <ChevronDown className="h-[11px] w-[11px] flex-none text-[var(--ink-3)]" />
                            </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                            align="end"
                            className="w-56 bg-white border border-slate-200 shadow-xl rounded-lg p-2"
                        >
                            <DropdownMenuLabel className="p-0">
                                <div className="flex items-center gap-3 px-3 py-3">
                                    <Avatar className="h-10 w-10">
                                        <AvatarImage src={user?.image!} />
                                        <AvatarFallback className="bg-slate-100 text-slate-700 font-semibold">
                                            {getInitials(user?.name)}
                                        </AvatarFallback>
                                    </Avatar>
                                    <div className="flex flex-col min-w-0">
                                        <span className="text-sm font-semibold text-slate-900 truncate">
                                            {displayName(user.name)}
                                        </span>
                                        {user.email && (
                                            <span className="text-xs text-slate-500 truncate">{user.email}</span>
                                        )}
                                    </div>
                                </div>
                            </DropdownMenuLabel>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                                onClick={() => setShowSignOutDialog(true)}
                                className="cursor-pointer text-red-600 hover:text-red-700 hover:bg-red-50"
                            >
                                <LogOut className="mr-2 h-4 w-4" />
                                Sign Out
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>

                <AlertDialog open={showSignOutDialog} onOpenChange={setShowSignOutDialog}>
                    <AlertDialogContent className="max-w-md bg-white border border-slate-200 shadow-2xl">
                        <AlertDialogHeader>
                            <AlertDialogTitle className="text-xl font-bold text-center">Sign Out?</AlertDialogTitle>
                            <AlertDialogDescription className="text-center text-slate-600">
                                Are you sure you want to sign out? You&apos;ll need to sign in again to access your account.
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter className="gap-3">
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction
                                onClick={handleSignOut}
                                className="bg-red-600 hover:bg-red-700 text-white"
                            >
                                Sign Out
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
            </>
        );
    }

    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <motion.button
                        initial={{ opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        whileHover={{ scale: 1.02 }}
                        whileTap={{ scale: 0.98 }}
                        className="flex items-center gap-3 px-3 py-2 rounded-lg bg-white hover:bg-blue-50/50 border border-blue-200/50 transition-all duration-200 shadow-sm hover:shadow-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
                    >
                        <Avatar className="h-9 w-9 border-2 border-blue-500/30 shadow-sm">
                            <AvatarImage src={user?.image!} />
                            <AvatarFallback className="bg-gradient-to-br from-blue-600 to-sky-500 text-white font-semibold text-sm">
                                {getInitials(user?.name)}
                            </AvatarFallback>
                        </Avatar>
                        <div className="flex flex-col items-start min-w-0">
                            <span className="text-sm font-semibold text-slate-900 truncate max-w-[120px]">
                                {displayName(user.name)}
                            </span>
                            {user.email && (
                                <span className="text-xs text-slate-500 truncate max-w-[120px]">
                                    {user.email}
                                </span>
                            )}
                        </div>
                        <ChevronDown className="h-4 w-4 text-slate-500 flex-shrink-0" />
                    </motion.button>
                </DropdownMenuTrigger>
                <DropdownMenuContent 
                    align="end" 
                    className="w-64 bg-white border border-blue-200/50 shadow-xl rounded-lg p-2"
                >
                    <DropdownMenuLabel className="p-0">
                        <div className="flex items-center gap-3 px-3 py-3 rounded-lg bg-gradient-to-br from-blue-50 to-sky-50 border border-blue-100/50">
                            <Avatar className="h-12 w-12 border-2 border-blue-500/30 shadow-md">
                                <AvatarImage src={user?.image!} />
                                <AvatarFallback className="bg-gradient-to-br from-blue-600 to-sky-500 text-white font-bold text-base">
                                    {getInitials(user?.name)}
                                </AvatarFallback>
                            </Avatar>
                            <div className="flex flex-col min-w-0 flex-1">
                                <span className="text-sm font-semibold text-slate-900 truncate">
                                    {displayName(user.name)}
                                </span>
                                {user.email && (
                                    <span className="text-xs text-slate-600 truncate flex items-center gap-1 mt-0.5">
                                        <Mail className="h-3 w-3" />
                                        {user.email}
                                    </span>
                                )}
                                {user.role && (
                                    <span className="text-xs text-blue-600 font-medium mt-1">
                                        {user.role}
                                    </span>
                                )}
                            </div>
                        </div>
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator className="my-2" />
                    <DropdownMenuItem
                        onClick={() => setShowSignOutDialog(true)}
                        className="cursor-pointer text-red-600 hover:text-red-700 hover:bg-red-50 focus:text-red-700 focus:bg-red-50 transition-colors"
                    >
                        <LogOut className="mr-2 h-4 w-4" />
                        Sign Out
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>

            <AlertDialog open={showSignOutDialog} onOpenChange={setShowSignOutDialog}>
                <AlertDialogContent className="max-w-md bg-gradient-to-br from-white via-blue-50/50 to-sky-50/50 border-2 border-blue-200/50 shadow-2xl shadow-blue-500/20">
                    <motion.div
                        initial={{ scale: 0.9, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        transition={{ duration: 0.2 }}
                    >
                        <AlertDialogHeader className="space-y-4 pb-4">
                            <div className="flex items-center justify-center mb-2">
                                <motion.div
                                    initial={{ scale: 0 }}
                                    animate={{ scale: 1 }}
                                    transition={{ delay: 0.1, type: "spring", stiffness: 200 }}
                                    className="h-16 w-16 rounded-full bg-gradient-to-br from-red-500 to-orange-500 flex items-center justify-center shadow-lg shadow-red-500/30 ring-4 ring-red-100"
                                >
                                    <LogOut className="h-8 w-8 text-white" />
                                </motion.div>
                            </div>
                            <AlertDialogTitle className="text-2xl font-bold text-center bg-gradient-to-r from-slate-900 via-blue-900 to-sky-900 bg-clip-text text-transparent">
                                Sign Out?
                            </AlertDialogTitle>
                            <AlertDialogDescription className="text-center text-slate-600 text-base leading-relaxed">
                                Are you sure you want to sign out? You'll need to sign in again to access your account.
                            </AlertDialogDescription>
                        </AlertDialogHeader>

                        <AlertDialogFooter className="flex-row justify-end gap-3 pt-6 mt-4 border-t border-slate-200/50">
                            <AlertDialogAction
                                onClick={handleSignOut}
                                className="bg-gradient-to-r from-red-600 to-orange-600 hover:from-red-700 hover:to-orange-700 text-white font-semibold shadow-lg hover:shadow-xl transition-all duration-200 hover:scale-105 active:scale-95 px-6"
                            >
                                <motion.div
                                    whileHover={{ x: 2 }}
                                    className="flex items-center justify-center gap-2"
                                >
                                    <LogOut className="h-4 w-4" />
                                    Sign Out
                                </motion.div>
                            </AlertDialogAction>
                            <AlertDialogCancel 
                                onClick={() => setShowSignOutDialog(false)}
                                className="border-2 border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium transition-all duration-200 shadow-sm hover:shadow-md px-6"
                            >
                                <X className="h-4 w-4 mr-2 inline" />
                                Cancel
                            </AlertDialogCancel>
                        </AlertDialogFooter>
                    </motion.div>
                </AlertDialogContent>
            </AlertDialog>
        </>
    )
}

export default NavbarUserAvatar
