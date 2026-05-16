import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import ElevenLabsProvider from "@/components/ElevenLabsProvider";
import { VoiceAssistantProvider } from "@/contexts/VoiceAssistantContext";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Butler AI — Voice-activated hospitality intelligence",
  description:
    "Every other hotel says 'let me check.' Butler AI just answers. Powered by PAR level.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <ElevenLabsProvider>
          <VoiceAssistantProvider>
            {children}
            {/* FAB intentionally omitted — landing page uses InlineVoiceWidget */}
          </VoiceAssistantProvider>
        </ElevenLabsProvider>
      </body>
    </html>
  );
}
