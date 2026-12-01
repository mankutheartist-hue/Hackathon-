"use client";

import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from "motion/react";

export function GripMotionProvider({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}

export function PageTransition({
  routeKey,
  children,
  className,
}: {
  routeKey: string;
  children: React.ReactNode;
  className?: string;
}) {
  const prefersReduced = useReducedMotion();

  return (
    <motion.div
      key={routeKey}
      initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: prefersReduced ? 0 : 0.18, ease: "easeOut" }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/**
 * Animates pure integers or percentage strings (e.g., 42 or "68%") smoothly
 * without hiding values or blocking layout.
 */
export function AnimatedCountValue({
  value,
}: {
  value: string | number;
}) {
  const prefersReduced = useReducedMotion();
  const strValue = String(value);
  const match = /^(-?\d+)(%?)$/.exec(strValue.trim());
  const numericTarget = match ? Number(match[1]) : null;
  const suffix = match ? match[2] : "";

  const [displayValue, setDisplayValue] = useState<string>(strValue);
  const prevTargetRef = useRef<number | null>(numericTarget);

  useEffect(() => {
    if (prefersReduced || numericTarget === null || !Number.isFinite(numericTarget)) {
      prevTargetRef.current = numericTarget;
      const timer = setTimeout(() => setDisplayValue(strValue), 0);
      return () => clearTimeout(timer);
    }

    const startVal =
      prevTargetRef.current !== null && Number.isFinite(prevTargetRef.current)
        ? prevTargetRef.current
        : 0;
    const endVal = numericTarget;
    prevTargetRef.current = endVal;

    if (startVal === endVal) {
      const timer = setTimeout(() => setDisplayValue(`${endVal}${suffix}`), 0);
      return () => clearTimeout(timer);
    }

    let rafId = 0;
    const durationMs = 340;
    const startTime = performance.now();

    const step = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = Math.round(startVal + (endVal - startVal) * eased);
      setDisplayValue(`${current}${suffix}`);
      if (progress < 1) {
        rafId = requestAnimationFrame(step);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [numericTarget, prefersReduced, strValue, suffix]);

  return <>{prefersReduced || numericTarget === null ? strValue : displayValue}</>;
}

export function ToastBanner({
  message,
  tone = "success",
  onDismiss,
}: {
  message: string | null;
  tone?: "success" | "info" | "warning";
  onDismiss?: () => void;
}) {
  const prefersReduced = useReducedMotion();
  const palette =
    tone === "warning"
      ? "text-amber-950 bg-amber-50 border-amber-200"
      : tone === "info"
        ? "text-blue-950 bg-blue-50 border-blue-200"
        : "text-emerald-950 bg-emerald-50 border-emerald-200";

  return (
    <AnimatePresence initial={false}>
      {message ? (
        <motion.div
          key="toast-banner"
          initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
          transition={{ duration: prefersReduced ? 0 : 0.16, ease: "easeOut" }}
          className={`p-3 text-xs font-medium border rounded-md flex items-center justify-between gap-3 ${palette}`}
        >
          <span>{message}</span>
          {onDismiss ? (
            <button type="button" onClick={onDismiss} className="underline shrink-0">
              Dismiss
            </button>
          ) : null}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

export function AnimatedModal({
  open,
  onClose,
  ariaLabel,
  maxWidthClass = "max-w-lg",
  children,
}: {
  open: boolean;
  onClose: () => void;
  ariaLabel: string;
  maxWidthClass?: string;
  children: React.ReactNode;
}) {
  const prefersReduced = useReducedMotion();

  return (
    <AnimatePresence>
      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReduced ? 0 : 0.15 }}
            className="fixed inset-0 bg-slate-950/45"
            onClick={onClose}
            aria-hidden="true"
          />
          <motion.div
            initial={prefersReduced ? { opacity: 1 } : { opacity: 0, scale: 0.97, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={prefersReduced ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 6 }}
            transition={{ duration: prefersReduced ? 0 : 0.17, ease: "easeOut" }}
            className={`relative z-10 w-full ${maxWidthClass} bg-white border border-slate-200 rounded-md shadow-xl max-h-[90vh] overflow-y-auto`}
          >
            {children}
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}

export function AnimatedDrawer({
  open,
  onClose,
  ariaLabel,
  children,
}: {
  open: boolean;
  onClose: () => void;
  ariaLabel: string;
  children: React.ReactNode;
}) {
  const prefersReduced = useReducedMotion();

  return (
    <AnimatePresence>
      {open ? (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReduced ? 0 : 0.16 }}
            className="fixed inset-0 bg-slate-950/40"
            onClick={onClose}
            aria-hidden="true"
          />
          <motion.div
            initial={prefersReduced ? { opacity: 1 } : { x: "100%" }}
            animate={{ x: 0 }}
            exit={prefersReduced ? { opacity: 0 } : { x: "100%" }}
            transition={{ duration: prefersReduced ? 0 : 0.2, ease: "easeOut" }}
            className="relative z-10 w-full max-w-xl bg-white h-full border-l border-slate-200 overflow-y-auto p-6 space-y-6 shadow-2xl"
          >
            {children}
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
