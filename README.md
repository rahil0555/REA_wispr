# MyVoiceApp

A small browser-based voice-to-text starter with an explicit state flow:
`idle` → `recording` → `processing` → `done` (or `error`).

## Run locally

```powershell
npm install
npm run dev
```

Open the localhost URL printed by Vite. Microphone access requires localhost or
HTTPS and browser permission. For live speech recognition, open
`http://localhost:5173/` in Google Chrome or Microsoft Edge, not VS Code's
built-in Simple Browser; speech recognition also requires an internet
connection.

## Connect speech-to-text

`src/speech-to-text.ts` uses browser `SpeechRecognition` (or
`webkitSpeechRecognition`) for live interim and final results. It also defines
the `SpeechToTextService` boundary and includes a generic recorded-audio
endpoint fallback. Copy `.env.example` to `.env.local` and set
`VITE_TRANSCRIPTION_ENDPOINT` to a local or same-origin endpoint, for example
`/api/transcribe`. Restart Vite after changing environment configuration.

The adapter sends a `POST` multipart request with an `audio` file field. It
accepts either plain-text responses or JSON containing a `text` or `transcript`
string. The endpoint is used when browser speech recognition is unavailable;
without either option, unsupported browsers receive a clear error.

Vite exposes `VITE_*` values in browser code, so configure only the endpoint
URL there—never an API key or secret. If a provider requires credentials, put
them in a server-side proxy and point this app at that proxy. Cross-origin
endpoints must allow this app's origin with CORS. Credential-like URL query
parameters are rejected to help prevent accidental exposure.

Network failures, unsuccessful HTTP responses, invalid response bodies, empty
audio, and empty transcripts are surfaced as readable errors in the app.

The page provides an editable transcript, clipboard buttons, and a chat draft.
Live dictated text can be inserted at the draft's cursor, then sent to the
visible chat history manually or automatically when recording stops.

Automatic transcript cleanup is enabled by default. It trims and collapses
whitespace, removes spaces before punctuation, and capitalizes sentence starts.
Use the checkbox below the transcript to disable cleanup; when enabled, cleanup
also applies to edited text before it is copied, inserted, or sent.

Press Space outside text-entry fields and controls to start or stop recording.
Auto-copy to clipboard is optional and disabled by default; its badge shows
whether it is active. When a transcript is ready, the status below the toggle
confirms whether it was copied and is ready to paste. If using the external
Win+Ctrl AutoHotkey toggle, enable Auto-copy and wait for the copied/ready
status before using the toggle to paste. Browser clipboard access may require
localhost or HTTPS.

The chat target is a local draft and history preview; it does not type into
other desktop applications or connect to a remote chat service. Browser
clipboard access requires localhost or HTTPS and may prompt for permission.

## Paste into another Windows app

The **Copy & focus chat** helper copies the current transcript and focuses the
in-page chat draft. To paste into another window, switch to its input and press
Ctrl+V. For a dedicated hotkey, install AutoHotkey v2 and run
[`scripts/paste-dictation.ahk`](./scripts/paste-dictation.ahk). It binds
Ctrl+Alt+V to type the text in `A_Clipboard` into whichever window is focused.
The script also notes how to use that app's regular Ctrl+V paste command
instead. Browsers cannot focus or send keystrokes to other desktop windows
directly; the helper script provides that optional Windows-side action.

not the exact clone but yeah trying to build smhting