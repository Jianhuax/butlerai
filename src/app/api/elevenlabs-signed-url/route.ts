import { NextResponse } from "next/server";

/**
 * Returns a short-lived signed URL for the ElevenLabs Conversational AI agent.
 * No user auth required — the server authenticates with ELEVENLABS_API_KEY.
 */
export async function GET() {
  const agentId = process.env.ELEVENLABS_AGENT_ID;
  const apiKey  = process.env.ELEVENLABS_API_KEY;

  if (!agentId || !apiKey) {
    console.error("[Signed URL] Missing ELEVENLABS_AGENT_ID or ELEVENLABS_API_KEY");
    return NextResponse.json(
      { error: "Voice assistant is not configured on this server." },
      { status: 500 }
    );
  }

  try {
    const res = await fetch(
      `https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=${agentId}`,
      {
        headers: { "xi-api-key": apiKey },
        cache: "no-store",
      }
    );

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`ElevenLabs API error (${res.status}): ${text}`);
    }

    const data = await res.json();
    return NextResponse.json({ signedUrl: data.signed_url });
  } catch (err) {
    console.error("[Signed URL]", err);
    return NextResponse.json(
      { error: "Failed to generate voice session. Please try again." },
      { status: 500 }
    );
  }
}
