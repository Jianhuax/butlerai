"use client";

import { useVoiceAssistant } from "@/contexts/VoiceAssistantContext";

export default function HeroCTA() {
  const { isConnected, isConnecting, startVoice } = useVoiceAssistant();

  function handleClick() {
    document.getElementById("voice-demo")?.scrollIntoView({ behavior: "smooth" });
    if (!isConnected && !isConnecting) startVoice();
  }

  return (
    <button
      onClick={handleClick}
      className="group inline-flex items-center gap-4 px-10 py-5 text-base font-light tracking-[0.2em] uppercase text-white transition-all duration-300 hover:opacity-90 active:scale-95"
      style={{ background: "linear-gradient(135deg, #F43F5E, #B92C9B)" }}
    >
      <span
        className="w-2.5 h-2.5 rounded-full bg-white/60 group-hover:bg-white transition-colors shrink-0"
        aria-hidden
      />
      Try Butler AI
    </button>
  );
}
