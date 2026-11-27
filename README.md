# MyVoiceApp

A small browser-based voice-to-text starter with an explicit state flow:
`idle` → `recording` → `processing` → `done` (or `error`).

## Run locally

```powershell
npm install
npm run dev
```

Open the localhost URL printed by Vite. Microphone access requires localhost or
HTTPS and browser permission.

## Connect speech-to-text

`src/speech-to-text.ts` defines the `SpeechToTextService` boundary and includes
a generic endpoint adapter. Copy `.env.example` to `.env.local` and set
`VITE_TRANSCRIPTION_ENDPOINT` to a local or same-origin endpoint, for example
`/api/transcribe`. Restart Vite after changing environment configuration.

The adapter sends a `POST` multipart request with an `audio` file field. It
accepts either plain-text responses or JSON containing a `text` or `transcript`
string. The demo implementation remains active when no endpoint is configured;
it only reports the captured audio size and does not upload audio.

Vite exposes `VITE_*` values in browser code, so configure only the endpoint
URL there—never an API key or secret. If a provider requires credentials, put
them in a server-side proxy and point this app at that proxy. Cross-origin
endpoints must allow this app's origin with CORS. Credential-like URL query
parameters are rejected to help prevent accidental exposure.

Network failures, unsuccessful HTTP responses, invalid response bodies, empty
audio, and empty transcripts are surfaced as readable errors in the app.

The page provides an editable transcript, clipboard buttons, and a sample
input whose text is inserted at its current cursor or selection.

Insertion is limited to the sample input in this browser page; it does not type
into other desktop applications.

The sample input also has a Paste clipboard button. Browser clipboard access
requires localhost or HTTPS and may prompt for permission.


not the exact clone but yeah trying to build smhting