import type { Metadata } from "next";
import {
  IBM_Plex_Mono,
  Plus_Jakarta_Sans,
  Public_Sans,
} from "next/font/google";
import "./globals.css";
import { AuthProvider } from "@/components/auth/AuthProvider";

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-jakarta",
  display: "swap",
});

const publicSans = Public_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-public-sans",
  display: "swap",
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-ibm-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "GRIP — Grievance Root-Cause Intelligence & Prevention",
  description:
    "AI-powered public-service grievance analytics, root-cause investigation, and preventive intervention platform for Madhya Pradesh.",
  openGraph: {
    title: "GRIP — Grievance Root-Cause Intelligence & Prevention",
    description:
      "AI-powered public-service grievance analytics, root-cause investigation, and preventive intervention platform for Madhya Pradesh.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "GRIP — Grievance Root-Cause Intelligence & Prevention",
    description:
      "AI-powered public-service grievance analytics, root-cause investigation, and preventive intervention platform for Madhya Pradesh.",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${plusJakartaSans.variable} ${publicSans.variable} ${ibmPlexMono.variable}`}
    >
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased" suppressHydrationWarning>
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
