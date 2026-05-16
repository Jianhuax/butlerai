"use client";

import { Fragment, useState } from "react";
import { Bookmark } from "lucide-react";
import InlineVoiceWidget from "@/components/landing/InlineVoiceWidget";

const testimonials = [
  {
    quote:
      "PAR level gave us a single source of truth across every venue. We stopped guessing and started knowing.",
    name:  "Brendan Johnston",
    title: "Global VP Procurement",
    org:   "TAO Group Hospitality",
  },
  {
    quote:
      "For the first time, our team at the property level has the same visibility as leadership. That changes everything.",
    name:  "Spencer Wilson",
    title: "General Manager",
    org:   "Hotel Jackson",
  },
  {
    quote:
      "The gap between what we ordered and what we actually had used to cost us every week. PAR level closed it.",
    name:  "Safaa Darwiche",
    title: "General Manager",
    org:   "Bidache Inc.",
  },
];

export default function VoiceDemoAndTestimonials() {
  const [showTestimonials, setShowTestimonials] = useState(true);

  return (
    <>
      {/* ── SECTION 4 — VOICE DEMO ──────────────────────────────────────── */}
      <section
        id="voice-demo"
        className="relative border-t border-[#F43F5E]/12 px-6 py-32 sm:py-40 bg-[#1c1428]"
      >
        <div className="max-w-xl mx-auto text-center">
          <p className="text-sm font-semibold uppercase tracking-[0.3em] mb-10"
            style={{ background: "linear-gradient(135deg, #F43F5E, #B92C9B)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" }}>
            Ask Butler AI
          </p>
          <h2 className="text-4xl sm:text-5xl font-light text-[#f2ede2] mb-6">
            Ask anything.
          </h2>
          <p className="text-lg sm:text-xl text-[#9a9a9e] font-light leading-relaxed mb-20">
            What&apos;s behind the bar tonight. What you ordered last time.
            What&apos;s ready before you ask.
          </p>

          <InlineVoiceWidget />

          <p className="mt-14 text-sm text-[#565656] tracking-wide">
            Powered by ElevenLabs · Anthropic Claude · PAR level
          </p>
        </div>

        {/* Bookmark toggle — bottom-right corner */}
        <button
          onClick={() => setShowTestimonials((v) => !v)}
          aria-label={showTestimonials ? "Hide testimonials" : "Show testimonials"}
          title={showTestimonials ? "Hide testimonials" : "Show testimonials"}
          className="absolute bottom-6 right-6 p-2 transition-colors duration-200 group"
        >
          <Bookmark
            size={18}
            className="transition-colors duration-200"
            style={{
              color: showTestimonials ? "#F43F5E" : "#565656",
              fill: showTestimonials ? "#F43F5E" : "none",
            }}
          />
        </button>
      </section>

      {/* ── SECTION 5 — TESTIMONIALS ────────────────────────────────────── */}
      {showTestimonials && (
        <section className="border-t border-[#F43F5E]/12 px-6 py-32 sm:py-40">
          <div className="max-w-5xl mx-auto">
            <p className="text-sm font-semibold uppercase tracking-[0.3em] mb-20"
              style={{ background: "linear-gradient(135deg, #F43F5E, #B92C9B)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" }}>
              What Operators Say
            </p>

            {/*
              Two-row grid strategy:
                Desktop (sm+): 3 columns × 2 rows
                  Row 1 (order 1-3): all three quotes — same grid row → always same height
                  Row 2 (order 4-6): all three attributions — same grid row → perfectly aligned
                Mobile: CSS order not applied, items fall in HTML order:
                  quote₀, attr₀, quote₁, attr₁, quote₂, attr₂  (card-by-card)
            */}
            <div className="grid grid-cols-1 sm:grid-cols-3">
              {testimonials.map((t, i) => (
                <Fragment key={i}>
                  {/* Quote cell — desktop row 1 */}
                  <div className={[
                    i === 0 && "sm:order-1 sm:pr-10",
                    i === 1 && "sm:order-2 sm:px-10 sm:border-l sm:border-[#F43F5E]/12  mt-16 pt-16 border-t border-[#F43F5E]/12 sm:mt-0 sm:pt-0 sm:border-t-0",
                    i === 2 && "sm:order-3 sm:pl-10 sm:border-l sm:border-[#F43F5E]/12  mt-16 pt-16 border-t border-[#F43F5E]/12 sm:mt-0 sm:pt-0 sm:border-t-0",
                    "pb-10",
                  ].filter(Boolean).join(" ")}>
                    <span className="text-4xl text-[#F43F5E]/30 font-serif leading-none select-none block mb-5">
                      &ldquo;
                    </span>
                    <p className="text-lg sm:text-xl text-[#9a9a9e] font-light leading-relaxed">
                      {t.quote}
                    </p>
                  </div>

                  {/* Attribution cell — desktop row 2 */}
                  <div className={[
                    i === 0 && "sm:order-4 sm:pr-10",
                    i === 1 && "sm:order-5 sm:px-10 sm:border-l sm:border-[#F43F5E]/12",
                    i === 2 && "sm:order-6 sm:pl-10 sm:border-l sm:border-[#F43F5E]/12",
                    "mt-6 sm:mt-0 border-t border-[#F43F5E]/12 pt-6",
                  ].filter(Boolean).join(" ")}>
                    <p className="text-base font-light text-[#f2ede2]">{t.name}</p>
                    <p className="text-sm text-[#565656] mt-1 leading-relaxed">
                      {t.title} &middot; {t.org}
                    </p>
                  </div>
                </Fragment>
              ))}
            </div>
          </div>
        </section>
      )}
    </>
  );
}
