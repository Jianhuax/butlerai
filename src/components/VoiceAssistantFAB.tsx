"use client";

import { Mic, Volume2, X } from "lucide-react";
import { useVoiceAssistant } from "@/contexts/VoiceAssistantContext";

// ── Animated icons ────────────────────────────────────────────────────────────

const BAR_HEIGHTS  = [10, 20, 26, 18, 12];
const WAVE_HEIGHTS = [6, 14, 20, 14, 6];

function SoundBars() {
  return (
    <span className="flex items-center gap-[3px]">
      {BAR_HEIGHTS.map((maxH, i) => (
        <span
          key={i}
          className="w-[3px] rounded-full bg-white"
          style={{
            height: 4,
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
    <span className="flex items-center gap-[5px]">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="w-[7px] h-[7px] rounded-full bg-white"
          style={{ animation: `thinkBounce 1.1s ease-in-out ${i * 0.18}s infinite` }}
        />
      ))}
    </span>
  );
}

function SpeakerWave() {
  return (
    <span className="flex items-center gap-[3px]">
      {WAVE_HEIGHTS.map((maxH, i) => (
        <span
          key={i}
          className="w-[3px] rounded-full bg-white"
          style={{
            height: maxH,
            animation: `speakWave 0.9s ease-in-out ${i * 0.1}s infinite alternate`,
          }}
        />
      ))}
    </span>
  );
}

// ── Spinner ───────────────────────────────────────────────────────────────────

function Spinner() {
  return (
    <span
      className="w-[22px] h-[22px] rounded-full border-2 border-white/30 border-t-white"
      style={{ animation: "spin 0.75s linear infinite" }}
    />
  );
}

// ── FAB icon ──────────────────────────────────────────────────────────────────

type Phase = "listening" | "user_talking" | "thinking" | "speaking";

function FabIcon({
  isConnecting, isConnected, phase,
}: { isConnecting: boolean; isConnected: boolean; phase: Phase }) {
  if (isConnecting)                return <Spinner />;
  if (!isConnected)                return <Mic size={22} />;
  if (phase === "user_talking")    return <SoundBars />;
  if (phase === "thinking")        return <ThinkingDots />;
  if (phase === "speaking")        return <SpeakerWave />;
  return <Mic size={22} />;
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function VoiceAssistantFAB() {
  const {
    isConnected, isConnecting,
    phase, lastMessage, sessionError,
    startVoice, stopVoice,
    clearMessage, clearError,
  } = useVoiceAssistant();

  const activePhase: Phase = isConnected ? phase : "listening";

  const fabGradient = "linear-gradient(135deg, #F43F5E, #B92C9B)";

  const tooltipText = isConnecting
    ? "Connecting…"
    : isConnected
    ? activePhase === "user_talking" ? "Listening to you…"
    : activePhase === "thinking"     ? "Thinking…"
    : activePhase === "speaking"     ? "Agent is speaking…"
    : "Listening — speak now"
    : "Tap to start voice assistant";

  function handleClick() {
    if (isConnected || isConnecting) stopVoice();
    else startVoice();
  }

  const ringSpeed =
    activePhase === "thinking"      ? "0.9s" :
    activePhase === "speaking"      ? "1.6s" :
    activePhase === "user_talking"  ? "0.5s" : "2s";

  return (
    <div className="fixed bottom-6 right-6 z-50 flex flex-col items-end gap-2 pointer-events-none [&>*]:pointer-events-auto">

      {/* ── Response / error card ─────────────────────────────────────────── */}
      {(lastMessage || sessionError) && (
        <div className="w-80 border border-[#F43F5E]/20 bg-[#0d0a12] shadow-xl overflow-hidden">
          <div className="flex items-center justify-between px-3 py-2 border-b border-[#F43F5E]/10 bg-[#1c1428]">
            <div className="flex items-center gap-1.5">
              <Volume2 size={13} className="text-[#F43F5E]" />
              <span className="text-[0.7rem] font-semibold uppercase tracking-wide text-[#9a9a9e]">
                Butler AI
              </span>
            </div>
            <button
              onClick={() => { clearMessage(); clearError(); }}
              className="p-0.5 text-[#565656] hover:text-[#9a9a9e] transition-colors"
              aria-label="Dismiss"
            >
              <X size={13} />
            </button>
          </div>
          <div className="px-3 py-2.5">
            <p className={`text-[0.82rem] leading-relaxed font-light ${sessionError ? "text-red-400" : "text-[#f2ede2]"}`}>
              {sessionError ?? lastMessage}
            </p>
          </div>
        </div>
      )}

      {/* ── Tooltip label ─────────────────────────────────────────────────── */}
      <div className="flex items-center justify-end gap-2">
        {(isConnected || isConnecting) && (
          <span className="text-xs font-light tracking-wide text-[#9a9a9e] bg-[#1c1428] border border-[#F43F5E]/20 px-2 py-1 rounded-full shadow-sm">
            {tooltipText}
          </span>
        )}

        {/* ── Main FAB ──────────────────────────────────────────────────── */}
        <div className="relative">
          {/* Pulse ring (shown when connected) */}
          {isConnected && (
            <span
              className="absolute inset-[-6px] rounded-full pointer-events-none"
              style={{
                border: "1.5px solid rgba(244,63,94,0.5)",
                opacity: 0.7,
                animation: `ringPulse ${ringSpeed} ease-in-out infinite`,
              }}
            />
          )}

          <button
            onClick={handleClick}
            disabled={isConnecting}
            aria-label={tooltipText}
            className="w-14 h-14 rounded-full flex items-center justify-center text-white shadow-lg transition-transform active:scale-95 hover:scale-105 disabled:opacity-50 disabled:cursor-not-allowed"
            style={{
              background: fabGradient,
              boxShadow: "0 4px 20px rgba(244,63,94,0.35), 0 2px 8px rgba(185,44,155,0.2)",
            }}
          >
            <FabIcon
              isConnecting={isConnecting}
              isConnected={isConnected}
              phase={activePhase}
            />
          </button>
        </div>
      </div>
    </div>
  );
}
