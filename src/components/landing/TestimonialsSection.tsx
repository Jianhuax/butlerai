"use client";

import { Fragment, useState } from "react";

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

// Static strings required for Tailwind JIT to include the classes
const quoteClasses = [
  "sm:order-1 sm:pr-10",
  "sm:order-2 sm:px-10 sm:border-l sm:border-[#F43F5E]/12  mt-16 pt-16 border-t border-[#F43F5E]/12 sm:mt-0 sm:pt-0 sm:border-t-0",
  "sm:order-3 sm:pl-10 sm:border-l sm:border-[#F43F5E]/12  mt-16 pt-16 border-t border-[#F43F5E]/12 sm:mt-0 sm:pt-0 sm:border-t-0",
];
const attrClasses = [
  "sm:order-4 sm:pr-10",
  "sm:order-5 sm:px-10 sm:border-l sm:border-[#F43F5E]/12",
  "sm:order-6 sm:pl-10 sm:border-l sm:border-[#F43F5E]/12",
];

export default function TestimonialsSection() {
  const [visible, setVisible] = useState(true);

  return (
    <section className="border-t border-[#F43F5E]/12 px-6 py-32 sm:py-40">
      <div className="max-w-5xl mx-auto">

        {/* Header row */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-20">
          <p className="text-sm font-semibold uppercase tracking-[0.3em] text-[#F43F5E]">
            What Operators Say
          </p>
          <button
            onClick={() => setVisible((v) => !v)}
            className="text-sm text-[#565656] hover:text-[#9a9a9e] transition-colors tracking-wide underline underline-offset-4 self-start sm:self-auto"
          >
            {visible ? "Hide testimonials" : "Show testimonials"}
          </button>
        </div>

        {/*
          Two-row grid strategy:
            Desktop (sm+): 3 columns × 2 rows
              Row 1 (order 1-3): all three quotes — same grid row → always same height
              Row 2 (order 4-6): all three attributions — same grid row → perfectly aligned
            Mobile: CSS order not applied, so items fall in HTML order:
              quote₀, attr₀, quote₁, attr₁, quote₂, attr₂  (card-by-card)
        */}
        {visible && (
          <div className="grid grid-cols-1 sm:grid-cols-3">
            {testimonials.map((t, i) => (
              <Fragment key={i}>
                {/* Quote cell — desktop row 1 */}
                <div className={`${quoteClasses[i]} pb-10`}>
                  <span className="text-4xl text-[#F43F5E]/30 font-serif leading-none select-none block mb-5">
                    &ldquo;
                  </span>
                  <p className="text-lg sm:text-xl text-[#9a9a9e] font-light leading-relaxed">
                    {t.quote}
                  </p>
                </div>

                {/* Attribution cell — desktop row 2 */}
                <div className={`${attrClasses[i]} mt-6 sm:mt-0 border-t border-[#F43F5E]/12 pt-6`}>
                  <p className="text-base font-light text-[#f2ede2]">{t.name}</p>
                  <p className="text-sm text-[#565656] mt-1 leading-relaxed">
                    {t.title} &middot; {t.org}
                  </p>
                </div>
              </Fragment>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
