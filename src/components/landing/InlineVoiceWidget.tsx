"use client";

import { useVoiceAssistant } from "@/contexts/VoiceAssistantContext";
import { Mic, Volume2, X } from "lucide-react";

type Phase = "listening" | "user_talking" | "thinking" | "speaking";

const BAR_HEIGHTS  = [10, 22, 30, 20, 12];
const WAVE_HEIGHTS = [8, 18, 26, 18, 8];

function SoundBars() {
  return (
    <span className="flex items-end gap-[5px]">
      {BAR_HEIGHTS.map((maxH, i) => (
        <span
          key={i}
          className="w-[5px] rounded-full bg-[#F43F5E]"
          style={{
            height: 5,
            animation: `soundBar 0.7s ease-in-out ${i * 0.12}s infinite alternate`,
            ["--max-h" as string]: `${maxH}px`,
          }}
        />
      ))}
    </span>
  );
}

function ThinkingDots() {
  return (
    <span className="flex items-center gap-2">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="w-[9px] h-[9px] rounded-full bg-[#F43F5E]"
          style={{ animation: `thinkBounce 1.1s ease-in-out ${i * 0.18}s infinite` }}
        />
      ))}
    </span>
  );
}

function SpeakerWave() {
  return (
    <span className="flex items-center gap-[5px]">
      {WAVE_HEIGHTS.map((maxH, i) => (
        <span
          key={i}
          className="w-[5px] rounded-full bg-[#F43F5E]"
          style={{
            height: maxH,
            animation: `speakWave 0.9s ease-in-out ${i * 0.1}s infinite alternate`,
          }}
        />
      ))}
    </span>
  );
}

function Spinner() {
  return (
    <span
      className="w-8 h-8 rounded-full border-2 border-[#F43F5E]/25 border-t-[#F43F5E]"
      style={{ animation: "spin 0.75s linear infinite" }}
    />
  );
}

function WidgetIcon({ isConnecting, isConnected, phase }: {
  isConnecting: boolean; isConnected: boolean; phase: Phase;
}) {
  if (isConnecting)             return <Spinner />;
  if (!isConnected)             return <Mic size={32} className="text-[#F43F5E]" />;
  if (phase === "user_talking") return <SoundBars />;
  if (phase === "thinking")     return <ThinkingDots />;
  if (phase === "speaking")     return <SpeakerWave />;
  return <Mic size={32} className="text-[#F43F5E]" />;
}

const phaseLabel: Record<Phase, string> = {
  listening:    "Listening — speak now",
  user_talking: "Listening to you…",
  thinking:     "Thinking…",
  speaking:     "Butler AI is speaking…",
};

export default function InlineVoiceWidget() {
  const {
    isConnected, isConnecting, phase,
    lastMessage, sessionError,
    startVoice, stopVoice,
    clearMessage, clearError,
  } = useVoiceAssistant();

  const activePhase: Phase = isConnected ? phase : "listening";

  return (
    <div className="flex flex-col items-center gap-8 w-full">

      {/* ── Button ──────────────────────────────────────────────────────── */}
      <div className="relative">
        {isConnected && (
          <span
            className="absolute inset-[-14px] rounded-full pointer-events-none"
            style={{
              border: "1px solid rgba(244,63,94,0.3)",
              boxShadow: "0 0 20px rgba(185,44,155,0.15)",
              animation: "ringPulse 2s ease-in-out infinite",
            }}
          />
        )}
        <button
          onClick={() => isConnected || isConnecting ? stopVoice() : startVoice()}
          disabled={isConnecting}
          aria-label={isConnected ? "Stop voice session" : "Start voice session"}
          className="w-28 h-28 sm:w-32 sm:h-32 rounded-full flex items-center justify-center transition-all duration-300 disabled:opacity-40 disabled:cursor-not-allowed active:scale-95"
          style={{
            background: isConnected
              ? "linear-gradient(135deg, rgba(244,63,94,0.18) 0%, rgba(185,44,155,0.18) 100%)"
              : "transparent",
            border: isConnected
              ? "1px solid rgba(244,63,94,0.6)"
              : "1px solid rgba(244,63,94,0.25)",
            boxShadow: isConnected
              ? "0 0 32px rgba(244,63,94,0.2), 0 0 8px rgba(185,44,155,0.15)"
              : "none",
          }}
        >
          <WidgetIcon isConnecting={isConnecting} isConnected={isConnected} phase={activePhase} />
        </button>
      </div>

      {/* ── Status label ─────────────────────────────────────────────────── */}
      <p className="text-sm uppercase tracking-[0.25em] text-[#565656] min-h-[1.5rem]">
        {isConnecting
          ? "Connecting…"
          : isConnected
          ? phaseLabel[activePhase]
          : "Tap to speak"}
      </p>

      {/* ── Response / error card ─────────────────────────────────────────── */}
      {(lastMessage || sessionError) && (
        <div className="w-full max-w-md border border-[#F43F5E]/20 bg-[#0d0a12]/80 p-5 text-left">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Volume2 size={14} className="text-[#F43F5E]" />
              <span className="text-xs uppercase tracking-[0.25em] text-[#9a9a9e]">
                Butler AI
              </span>
            </div>
            <button
              onClick={() => { clearMessage(); clearError(); }}
              className="text-[#565656] hover:text-[#9a9a9e] transition-colors p-1"
              aria-label="Dismiss"
            >
              <X size={14} />
            </button>
          </div>
          <p className={`text-base leading-relaxed font-light ${sessionError ? "text-red-400" : "text-[#f2ede2]"}`}>
            {sessionError ?? lastMessage}
          </p>
        </div>
      )}
    </div>
  );
}
