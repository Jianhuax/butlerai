"use client";

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  useMemo,
  type ReactNode,
} from "react";
import {
  useConversation,
  useConversationControls,
  useConversationStatus,
  useConversationMode,
} from "@elevenlabs/react";
import { voiceClientTools } from "@/lib/voice/client-tools";

// ── Types ─────────────────────────────────────────────────────────────────────

export type VoicePhase = "listening" | "user_talking" | "thinking" | "speaking";

type VoiceAssistantContextValue = {
  isConnected:  boolean;
  isConnecting: boolean;
  isSpeaking:   boolean;
  phase:        VoicePhase;
  lastMessage:  string | null;
  sessionError: string | null;
  startVoice:   () => Promise<void>;
  stopVoice:    () => Promise<void>;
  clearMessage: () => void;
  clearError:   () => void;
};

// ── Context ───────────────────────────────────────────────────────────────────

const VoiceAssistantContext = createContext<VoiceAssistantContextValue>({
  isConnected:  false,
  isConnecting: false,
  isSpeaking:   false,
  phase:        "listening",
  lastMessage:  null,
  sessionError: null,
  startVoice:   async () => {},
  stopVoice:    async () => {},
  clearMessage: () => {},
  clearError:   () => {},
});

export function useVoiceAssistant() {
  return useContext(VoiceAssistantContext);
}

// ── Provider ──────────────────────────────────────────────────────────────────

export function VoiceAssistantProvider({ children }: { children: ReactNode }) {
  const [lastMessage,  setLastMessage]  = useState<string | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [phase,        setPhase]        = useState<VoicePhase>("listening");

  const thinkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Memoised SDK callbacks ────────────────────────────────────────────────
  const handleMessage = useCallback((msg: { source: string; message: unknown }) => {
    if (msg.source === "user") {
      setPhase("user_talking");
      if (thinkTimerRef.current) clearTimeout(thinkTimerRef.current);
      thinkTimerRef.current = setTimeout(() => setPhase("thinking"), 600);
    }
    if (msg.source === "ai" && typeof msg.message === "string" && msg.message.trim()) {
      if (thinkTimerRef.current) {
        clearTimeout(thinkTimerRef.current);
        thinkTimerRef.current = null;
      }
      setLastMessage(msg.message);
    }
  }, []);

  const handleError = useCallback((err: unknown) => {
    const message = err instanceof Error ? err.message : "Session error.";
    console.error("[VoiceAssistant]", message);
    setSessionError("Session error. Tap to reconnect.");
  }, []);

  // ── ElevenLabs SDK hooks ──────────────────────────────────────────────────
  useConversation({ onMessage: handleMessage, onError: handleError });

  const { startSession, endSession } = useConversationControls();
  const { status }     = useConversationStatus();
  const { isSpeaking } = useConversationMode();

  const isConnected  = status === "connected";
  const isConnecting = status === "connecting";

  // ── Sync phase with isSpeaking ────────────────────────────────────────────
  useEffect(() => {
    if (!isConnected) { setPhase("listening"); return; }
    if (isSpeaking) {
      if (thinkTimerRef.current) clearTimeout(thinkTimerRef.current);
      setPhase("speaking");
    } else {
      setPhase((prev) => (prev === "user_talking" ? prev : "listening"));
    }
  }, [isSpeaking, isConnected]);

  // Cleanup timer on unmount
  useEffect(() => () => {
    if (thinkTimerRef.current) clearTimeout(thinkTimerRef.current);
  }, []);

  // ── Actions ──────────────────────────────────────────────────────────────

  const startVoice = useCallback(async () => {
    setSessionError(null);
    setLastMessage(null);
    setPhase("listening");
    try {
      await navigator.mediaDevices.getUserMedia({ audio: true });

      // Fetch a short-lived signed URL from the server (no user auth required —
      // the server authenticates with ELEVENLABS_API_KEY).
      const res  = await fetch("/api/elevenlabs-signed-url");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to start voice session.");

      await startSession({ signedUrl: data.signedUrl, clientTools: voiceClientTools });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Could not start session.";
      console.error("[VoiceAssistant]", message);
      setSessionError(message);
    }
  }, [startSession]);

  const stopVoice = useCallback(async () => {
    if (thinkTimerRef.current) clearTimeout(thinkTimerRef.current);
    await endSession();
    setLastMessage(null);
    setSessionError(null);
    setPhase("listening");
  }, [endSession]);

  const clearMessage = useCallback(() => setLastMessage(null), []);
  const clearError   = useCallback(() => setSessionError(null), []);

  // ── Memoised context value ────────────────────────────────────────────────
  const contextValue = useMemo<VoiceAssistantContextValue>(
    () => ({
      isConnected, isConnecting, isSpeaking,
      phase, lastMessage, sessionError,
      startVoice, stopVoice, clearMessage, clearError,
    }),
    [
      isConnected, isConnecting, isSpeaking,
      phase, lastMessage, sessionError,
      startVoice, stopVoice, clearMessage, clearError,
    ]
  );

  return (
    <VoiceAssistantContext.Provider value={contextValue}>
      {children}
    </VoiceAssistantContext.Provider>
  );
}
