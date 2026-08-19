/**
 * A ready-to-paste prompt describing the call-script contract, so users can ask an AI
 * assistant to generate a working script for their own voice platform.
 */
export const CALL_SCRIPT_AI_PROMPT = `Write a WebRTC call script for Bruno's "WebRTC Call Test" feature.

## Required contract

The script is a CommonJS module that exports exactly one async function:

\`\`\`js
module.exports = async function placeCall(page, { callId, vars }) {
  // place one call here
  return {
    connected: true,           // required: did the call connect?
    connectedAtMs: Date.now(), // optional: timestamp when it connected
    error: null                // optional: error message when connected is false
  };
};
\`\`\`

## Runtime environment

- \`page\` is a real Playwright Page in Chromium. It is already launched with
  \`--use-fake-device-for-media-stream\` and a fake audio capture file, so
  \`navigator.mediaDevices.getUserMedia({ audio: true })\` returns a real audio track
  playing a synthesized tone. Do NOT mock media.
- \`callId\` is a unique string for this call (use it for the SIP user / caller id / logs).
- \`vars\` is an object of the user's Bruno environment variables (plain strings).
  Read every piece of configuration from \`vars\` — never hardcode URLs, tokens or numbers.
- The function runs in the Electron main process, so Node APIs and \`require\` are available.
  Browser APIs (RTCPeerConnection, WebSocket) are only available inside
  \`page.evaluate(...)\`.
- The script is called once per concurrent call, many times in parallel. It must be
  stateless and must not leak listeners or timers.
- If the function throws, or takes longer than the configured "Call Timeout (ms)",
  the call is recorded as failed. Prefer returning
  \`{ connected: false, connectedAtMs: null, error: '<message>' }\` with a clear message
  over throwing.

## Requirements

- Keep the call up for \`Number(vars.CALL_HOLD_SECONDS || 5)\` seconds after it connects,
  then hang up cleanly.
- Treat SIP provisional responses (status < 200) as "not final" — keep waiting for the
  final response instead of parsing them as the answer.
- Validate the remote SDP answer starts with \`v=\` before calling
  \`setRemoteDescription\`, and throw a descriptive error if not.
- Handle errors explicitly; never swallow them silently.

## My setup

<Describe your platform here: signaling protocol (SIP over WebSocket / a web UI / a
custom API), the URLs, how authentication works, and which variable names you want to
read from \`vars\`.>
`;
