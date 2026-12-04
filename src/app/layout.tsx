import type { Metadata } from "next";
import {
  Space_Grotesk,
  IBM_Plex_Sans,
  JetBrains_Mono,
} from "next/font/google";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  weight: ["600", "700"],
  variable: "--font-space-grotesk",
});

const ibmPlexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-ibm-plex",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-jetbrains-mono",
});

export const metadata: Metadata = {
  title: "RangeGuard AI v0.2 · Uniswap v4 LP Decision-Support Agent",
  description:
    "Explainable decision-support agent for Uniswap v4 concentrated-liquidity positions. Compares HOLD, REBALANCE, and EXIT_TO_TOKENS with closed-form break-even arithmetic and an auditable tool trace.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${spaceGrotesk.variable} ${ibmPlexSans.variable} ${jetbrainsMono.variable} dark`}
    >
      <body className="bg-[#0A0D12] text-[#F1F5F9] antialiased selection:bg-[#3B82F6]/30 selection:text-white">
        {children}
      </body>
    </html>
  );
}
