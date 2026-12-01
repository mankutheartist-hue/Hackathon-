"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  FileText,
  GitBranch,
  LayoutDashboard,
  LogIn,
  LogOut,
  MapPin,
  Menu,
  Network,
  Settings,
  ShieldCheck,
  X,
} from "lucide-react";
import { GripAssistant } from "@/components/assistant/GripAssistant";
import { useAuth } from "@/components/auth/AuthProvider";
import {
  GripMotionProvider,
  PageTransition,
} from "@/components/ui/MotionPrimitives";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/grievances", label: "Grievance Explorer", icon: FileText },
  { href: "/intelligence", label: "Pattern Intelligence", icon: Network },
  { href: "/geographic", label: "MP Geographic View", icon: MapPin },
  { href: "/root-causes", label: "Root-Cause Lab", icon: GitBranch },
  { href: "/prevention", label: "Prevention Tracker", icon: ShieldCheck },
  { href: "/settings", label: "System & Settings", icon: Settings },
];

export function AppShell({
  pageTitle,
  pageSubtitle,
  headerActions,
  children,
}: {
  pageTitle: string;
  pageSubtitle?: string;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const prefersReduced = useReducedMotion();
  const { user, profile, authStatus, dataMode, signOutUser } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const sidebarContent = (
    <div className="flex flex-col h-full bg-slate-900 text-slate-100">
      <div className="h-14 px-5 flex items-center justify-between border-b border-slate-800 shrink-0">
        <Link
          href="/dashboard"
          className="flex items-center gap-2.5 text-white whitespace-nowrap"
        >
          <span className="w-7 h-7 rounded-md bg-blue-700 text-white text-xs font-bold flex items-center justify-center tracking-wider">
            GR
          </span>
          <span className="font-display font-semibold text-base tracking-tight">
            GRIP Madhya Pradesh
          </span>
        </Link>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 text-slate-400 hover:text-white rounded-md"
          aria-label="Close navigation menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="px-4 pt-5 pb-2">
        <p className="px-2 text-[11px] font-medium text-slate-400">
          Intelligence Workflow
        </p>
      </div>

      <nav className="flex-1 px-3 space-y-1 overflow-y-auto" aria-label="Primary">
        {NAV_ITEMS.map((item) => {
          const isActive =
            pathname === item.href || pathname.startsWith(`${item.href}/`);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileMenuOpen(false)}
              className={`relative flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? "text-white"
                  : "text-slate-300 hover:text-white hover:bg-slate-800/60"
              }`}
            >
              {isActive ? (
                <motion.span
                  layoutId="grip-sidebar-active"
                  transition={{ duration: prefersReduced ? 0 : 0.18, ease: "easeOut" }}
                  className="absolute inset-0 rounded-md bg-slate-800"
                  aria-hidden="true"
                />
              ) : null}
              <Icon
                className={`relative z-10 w-4 h-4 shrink-0 ${
                  isActive ? "text-blue-400" : "text-slate-400"
                }`}
              />
              <span className="relative z-10 truncate">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-800 text-xs text-slate-400 space-y-1.5">
        <div className="text-slate-300 font-medium truncate">
          {profile
            ? `${profile.displayName} (${profile.role})`
            : user
              ? `${user.displayName || user.email || "Signed-in User"} (${authStatus})`
              : "Demo Mode (Unauthenticated)"}
        </div>
        <div className="text-[11px] text-slate-400">
          Source:{" "}
          <span className="font-mono text-slate-200">
            {dataMode === "live" && authStatus === "active"
              ? "Live Firestore"
              : "Synthetic Demo"}
          </span>
        </div>
        <div className="text-[11px] text-slate-400">
          Project: <span className="font-mono text-slate-300">composite-bonito-k53bd</span>
        </div>
      </div>
    </div>
  );

  return (
    <GripMotionProvider>
      <div className="min-h-screen flex bg-slate-50 text-slate-900">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:block w-64 shrink-0 border-r border-slate-800 bg-slate-900 sticky top-0 h-screen">
          {sidebarContent}
        </aside>

        {/* Mobile Sidebar Overlay */}
        <AnimatePresence>
          {mobileMenuOpen ? (
            <div className="fixed inset-0 z-50 lg:hidden flex">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: prefersReduced ? 0 : 0.16 }}
                className="fixed inset-0 bg-slate-950/60"
                onClick={() => setMobileMenuOpen(false)}
                aria-hidden="true"
              />
              <motion.div
                initial={prefersReduced ? { opacity: 1 } : { x: "-100%" }}
                animate={{ x: 0 }}
                exit={prefersReduced ? { opacity: 0 } : { x: "-100%" }}
                transition={{ duration: prefersReduced ? 0 : 0.2, ease: "easeOut" }}
                className="relative w-72 max-w-[85vw] h-full z-10 shadow-xl"
              >
                {sidebarContent}
              </motion.div>
            </div>
          ) : null}
        </AnimatePresence>

        {/* Main Column */}
        <div className="flex-1 min-w-0 flex flex-col">
          <header className="h-14 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 -ml-1 text-slate-600 hover:text-slate-900 rounded-md"
                aria-label="Open navigation menu"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2 min-w-0 text-sm">
                <span className="hidden sm:inline text-slate-400 font-medium whitespace-nowrap">
                  GRIP
                </span>
                <span className="hidden sm:inline text-slate-300" aria-hidden="true">
                  /
                </span>
                <h1 className="font-display font-semibold text-slate-900 truncate">
                  {pageTitle}
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <span
                className={`hidden md:inline text-xs font-medium px-2 py-0.5 rounded whitespace-nowrap transition-colors ${
                  dataMode === "live" && authStatus === "active"
                    ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                    : "bg-slate-100 text-slate-600 border border-slate-200"
                }`}
              >
                {dataMode === "live" && authStatus === "active"
                  ? `Live Firestore · ${profile?.role ?? "active"}`
                  : "Synthetic Demo Data"}
              </span>
              {user ? (
                <div className="flex items-center gap-2">
                  <span className="hidden sm:inline text-xs font-medium text-slate-700 max-w-[180px] truncate">
                    {user.email || user.uid}
                  </span>
                  <button
                    type="button"
                    onClick={() => void signOutUser()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                </div>
              ) : (
                <Link
                  href="/login"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  Officer Sign In
                </Link>
              )}
            </div>
          </header>

          <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
            <PageTransition routeKey={pathname} className="space-y-6">
              {(pageSubtitle || headerActions) ? (
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  {pageSubtitle ? (
                    <p className="text-sm text-slate-600 max-w-3xl">
                      {pageSubtitle}
                    </p>
                  ) : (
                    <div />
                  )}
                  {headerActions ? (
                    <div className="flex items-center gap-2 shrink-0">
                      {headerActions}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {children}
            </PageTransition>
          </main>
        </div>

        <GripAssistant />
      </div>
    </GripMotionProvider>
  );
}
