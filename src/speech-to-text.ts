export interface SpeechToTextService {
  transcribe(audio: Blob): Promise<string>;
}

export type SpeechToTextErrorCode =
  | "empty-audio"
  | "configuration"
  | "network"
  | "http"
  | "invalid-response"
  | "empty-transcript";

export class SpeechToTextError extends Error {
  readonly code: SpeechToTextErrorCode;

  constructor(
    code: SpeechToTextErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "SpeechToTextError";
    this.code = code;
  }
}

const demoSpeechToText: SpeechToTextService = {
  async transcribe(audio) {
    assertAudioPresent(audio);
    await new Promise((resolve) => window.setTimeout(resolve, 700));
    const sizeInKilobytes = Math.max(1, Math.round(audio.size / 1024));

    return `Demo only: captured ${sizeInKilobytes} KB of audio. Configure VITE_TRANSCRIPTION_ENDPOINT to connect a transcription service.`;
  },
};

function assertAudioPresent(audio: Blob): void {
  if (audio.size === 0) {
    throw new SpeechToTextError(
      "empty-audio",
      "No audio data was captured. Speak into the microphone and try again.",
    );
  }
}

function resolveEndpoint(endpoint: string): string {
  try {
    const url = new URL(endpoint, window.location.origin);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw new Error("Unsupported URL scheme.");
    }
    const hasCredentialParameter = [...url.searchParams.keys()].some((key) =>
      /key|token|secret|auth/i.test(key),
    );
    if (url.username || url.password || hasCredentialParameter) {
      throw new Error("Credentials must not be included in the endpoint URL.");
    }
    return url.toString();
  } catch {
    throw new SpeechToTextError(
      "configuration",
      "VITE_TRANSCRIPTION_ENDPOINT must be a valid HTTP(S) URL or a path such as /api/transcribe. Do not put credentials in the URL or query string.",
    );
  }
}

function requireTranscript(value: unknown): string {
  if (typeof value !== "string") {
    throw new SpeechToTextError(
      "invalid-response",
      "The transcription endpoint returned an unexpected response. Expected plain text or JSON with a text or transcript field.",
    );
  }

  const transcript = value.trim();
  if (!transcript) {
    throw new SpeechToTextError(
      "empty-transcript",
      "The transcription service returned an empty transcript. Try recording again.",
    );
  }
  return transcript;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readTranscript(response: Response): Promise<string> {
  let body: string;
  try {
    body = await response.text();
  } catch (error) {
    throw new SpeechToTextError(
      "network",
      "The connection ended before the transcription response was received.",
      { cause: error },
    );
  }

  if (!body.trim()) {
    throw new SpeechToTextError(
      "empty-transcript",
      "The transcription service returned an empty transcript. Try recording again.",
    );
  }

  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  if (
    !contentType.includes("application/json") &&
    !contentType.includes("+json")
  ) {
    return requireTranscript(body);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch (error) {
    throw new SpeechToTextError(
      "invalid-response",
      "The transcription endpoint returned invalid JSON.",
      { cause: error },
    );
  }

  if (typeof payload === "string") {
    return requireTranscript(payload);
  }
  if (!isRecord(payload)) {
    return requireTranscript(undefined);
  }

  return requireTranscript(payload.transcript ?? payload.text);
}

export function createEndpointSpeechToTextService(
  endpoint: string,
): SpeechToTextService {
  const url = resolveEndpoint(endpoint);

  return {
    async transcribe(audio) {
      assertAudioPresent(audio);
      const form = new FormData();
      const extension =
        audio.type.split("/")[1]?.split(";")[0]?.replace(/[^a-z0-9]/gi, "") ||
        "webm";
      form.append("audio", audio, `recording.${extension}`);

      let response: Response;
      try {
        response = await fetch(url, {
          method: "POST",
          headers: { Accept: "application/json, text/plain" },
          body: form,
        });
      } catch (error) {
        throw new SpeechToTextError(
          "network",
          "Could not reach the transcription endpoint. Check its URL, network connection, and server.",
          { cause: error },
        );
      }

      if (!response.ok) {
        throw new SpeechToTextError(
          "http",
          `The transcription endpoint returned HTTP ${response.status}.`,
        );
      }

      return readTranscript(response);
    },
  };
}

export function transcribeAudio(audio: Blob): Promise<string> {
  assertAudioPresent(audio);

  const endpoint = import.meta.env.VITE_TRANSCRIPTION_ENDPOINT?.trim();
  if (!endpoint) {
    return demoSpeechToText.transcribe(audio);
  }

  return createEndpointSpeechToTextService(endpoint).transcribe(audio);
}
