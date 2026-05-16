"use client";

import { ConversationProvider } from "@elevenlabs/react";
import type { ReactNode } from "react";

/**
 * Thin "use client" boundary around ConversationProvider.
 * ConversationProvider calls createContext internally which makes it a
 * client-only module — wrapping it here keeps the root layout as a
 * Server Component.
 */
export default function ElevenLabsProvider({ children }: { children: ReactNode }) {
  return <ConversationProvider>{children}</ConversationProvider>;
}
