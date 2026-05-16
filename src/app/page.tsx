import HeroCTA from "@/components/landing/HeroCTA";
import VoiceDemoAndTestimonials from "@/components/landing/VoiceDemoAndTestimonials";

export default function Home() {
  return (
    <div className="bg-[#0d0a12] text-[#f2ede2] min-h-screen font-sans">

      {/* ── HERO ───────────────────────────────────────────────────────────── */}
      <section
        className="min-h-screen flex flex-col items-center justify-center text-center px-6 pt-28 pb-36"
        style={{
          backgroundImage:
            "linear-gradient(rgba(242,237,226,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(242,237,226,0.04) 1px, transparent 1px)",
          backgroundSize: "72px 72px",
        }}
      >
        <p className="text-sm font-semibold uppercase tracking-[0.3em] mb-10"
          style={{ background: "linear-gradient(135deg, #F43F5E, #B92C9B)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" }}>
          Butler AI
        </p>
        <h1 className="text-5xl sm:text-6xl md:text-7xl font-light leading-[1.08] tracking-tight max-w-4xl text-[#f2ede2] mb-6">
          Every other hotel says{" "}
          <em className="not-italic" style={{ background: "linear-gradient(135deg, #F43F5E, #B92C9B)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" }}>"let me check."</em>
          <br />
          Butler AI just answers.
        </h1>
        <p className="text-xl sm:text-2xl text-[#9a9a9e] font-light mt-6 mb-14 tracking-wide">
          Your hotel. Voice-activated.
        </p>
        <HeroCTA />
      </section>

      {/* ── SECTION 2 — THE PROBLEM ────────────────────────────────────────── */}
      <section className="border-t border-[#F43F5E]/12 px-6 py-32 sm:py-40 bg-[#1c1428]">
        <div className="max-w-2xl mx-auto text-center">
          <h2 className="text-3xl sm:text-4xl md:text-5xl font-light leading-snug text-[#f2ede2] mb-10">
            A returning guest sits at the bar. The bartender asks what they want.
          </h2>
          <p className="text-lg sm:text-xl text-[#9a9a9e] font-light leading-relaxed max-w-xl mx-auto">
            Ultra-luxury guests don&apos;t want to ask for things. They want needs anticipated.
            The best bar experiences feel effortless — because the right people already knew.
          </p>
        </div>
      </section>

      {/* ── SECTION 3 — HOW IT WORKS ───────────────────────────────────────── */}
      <section className="border-t border-[#F43F5E]/12 px-6 py-32 sm:py-40">
        <div className="max-w-5xl mx-auto">
          <p className="text-sm font-semibold uppercase tracking-[0.3em] mb-20 text-center"
            style={{ background: "linear-gradient(135deg, #F43F5E, #B92C9B)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" }}>
            How It Works
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#F43F5E]/12">
            <div className="px-0 sm:px-10 pb-12 sm:pb-0 sm:pr-12">
              <p className="text-sm font-semibold uppercase tracking-[0.2em] mb-5" style={{ background: "linear-gradient(135deg, #F43F5E, #B92C9B)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" }}>
                Butler AI knows the shelf.
              </p>
              <p className="text-lg text-[#9a9a9e] font-light leading-relaxed">
                Live inventory. What&apos;s in stock right now, what&apos;s running low,
                what needs reordering. Not last week&apos;s count.
              </p>
            </div>
            <div className="px-0 sm:px-10 py-12 sm:py-0">
              <p className="text-sm font-semibold uppercase tracking-[0.2em] mb-5" style={{ background: "linear-gradient(135deg, #F43F5E, #B92C9B)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" }}>
                Butler AI knows the guest.
              </p>
              <p className="text-lg text-[#9a9a9e] font-light leading-relaxed">
                Drink preferences. Order history. The context a great bartender carries
                in their head — Butler AI carries it everywhere.
              </p>
            </div>
            <div className="px-0 sm:px-10 pt-12 sm:pt-0 sm:pl-12">
              <p className="text-sm font-semibold uppercase tracking-[0.2em] mb-5" style={{ background: "linear-gradient(135deg, #F43F5E, #B92C9B)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" }}>
                Butler AI connects them.
              </p>
              <p className="text-lg text-[#9a9a9e] font-light leading-relaxed">
                The Macallan 18 is in stock. The guest prefers it neat. Butler AI surfaces
                that moment through voice before anyone has to ask.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ── SECTIONS 4 & 5 — VOICE DEMO + TESTIMONIALS (shared toggle) ─────── */}
      <VoiceDemoAndTestimonials />

      {/* ── FOOTER ─────────────────────────────────────────────────────────── */}
      <footer className="border-t border-[#F43F5E]/12 px-6 py-14 text-center">
        <p className="text-sm text-[#565656]">
          Butler AI powered by{" "}
          <a
            href="https://parlevel.com"
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#9a9a9e] hover:text-[#F43F5E] transition-colors underline underline-offset-4"
          >
            parlevel.com
          </a>
        </p>
      </footer>

    </div>
  );
}
