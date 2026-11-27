import "./styles.css";
import { transcribeAudio } from "./speech-to-text";

type AppState =
  | { status: "idle" }
  | { status: "recording"; startedAt: number }
  | { status: "processing" }
  | { status: "done" }
  | { status: "error"; message: string };

function getElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`Missing required page element: #${id}`);
  }
  return element as T;
}

const stateBadge = getElement<HTMLSpanElement>("state-badge");
const stateDetail = getElement<HTMLParagraphElement>("state-detail");
const serviceNoteText = getElement<HTMLParagraphElement>("service-note-text");
const elapsedTime = getElement<HTMLOutputElement>("elapsed-time");
const recordButton = getElement<HTMLButtonElement>("record-button");
const recordButtonLabel = getElement<HTMLSpanElement>("record-button-label");
const transcriptInput = getElement<HTMLTextAreaElement>("transcript");
const targetInput = getElement<HTMLTextAreaElement>("target-input");
const copyButton = getElement<HTMLButtonElement>("copy-button");
const pasteButton = getElement<HTMLButtonElement>("paste-button");
const insertButton = getElement<HTMLButtonElement>("insert-button");
const clearButton = getElement<HTMLButtonElement>("clear-button");
const actionMessage = getElement<HTMLParagraphElement>("action-message");

let state: AppState = { status: "idle" };
let mediaRecorder: MediaRecorder | null = null;
let mediaStream: MediaStream | null = null;
let audioChunks: BlobPart[] = [];
let timerId: number | undefined;
let lastRecordingDuration = 0;
let recordingError: string | null = null;
let requestingMicrophone = false;
const endpointConfigured = Boolean(import.meta.env.VITE_TRANSCRIPTION_ENDPOINT?.trim());

const stateDescriptions: Record<AppState["status"], string> = {
  idle: "Ready when you are. Your browser will ask for microphone access.",
  recording: "Listening. Select Stop recording when you are finished.",
  processing: "Recording captured. Passing it to the speech-to-text adapter...",
  done: "Done. Review the transcript, then copy or insert it.",
  error: "Something went wrong. Check the message below and try again.",
};

function formatDuration(milliseconds: number): string {
  const totalSeconds = Math.floor(milliseconds / 1000);
  const minutes = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, "0");
  const seconds = (totalSeconds % 60).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function render(): void {
  const status = state.status;
  serviceNoteText.textContent = endpointConfigured
    ? "Endpoint mode: recorded audio is sent to the configured transcription endpoint."
    : "Demo mode: audio stays in this browser page and is not uploaded.";
  stateBadge.dataset.state = status;
  stateBadge.textContent = status[0].toUpperCase() + status.slice(1);
  stateDetail.dataset.state = status;
  stateDetail.textContent = requestingMicrophone
    ? "Waiting for microphone permission..."
    : state.status === "error"
      ? state.message
      : stateDescriptions[status];
  recordButtonLabel.textContent = requestingMicrophone
    ? "Requesting microphone..."
    : status === "recording"
      ? "Stop recording"
      : status === "processing"
        ? "Processing..."
        : status === "done"
          ? "Record again"
          : status === "error"
            ? "Try again"
            : "Start recording";
  recordButton.disabled = requestingMicrophone || status === "processing";
  clearButton.disabled =
    requestingMicrophone || status === "recording" || status === "processing";

  const hasTranscript = transcriptInput.value.trim().length > 0;
  copyButton.disabled = !hasTranscript;
  insertButton.disabled = !hasTranscript;

  elapsedTime.textContent =
    state.status === "recording"
      ? formatDuration(Date.now() - state.startedAt)
      : formatDuration(lastRecordingDuration);
}

function stopTimer(): void {
  if (timerId !== undefined) {
    window.clearInterval(timerId);
    timerId = undefined;
  }
}

function releaseMicrophone(): void {
  mediaStream?.getTracks().forEach((track) => track.stop());
  mediaStream = null;
  mediaRecorder = null;
}

function describeError(error: unknown): string {
  if (
    error instanceof DOMException &&
    (error.name === "NotAllowedError" || error.name === "PermissionDeniedError")
  ) {
    return "Microphone access was denied. Allow microphone access in your browser and try again.";
  }
  if (error instanceof DOMException && error.name === "SecurityError") {
    return "Microphone access requires localhost or HTTPS. Open this app from a secure origin and try again.";
  }
  if (error instanceof DOMException && error.name === "NotFoundError") {
    return "No microphone was found. Connect a microphone and try again.";
  }
  return error instanceof Error ? error.message : "An unexpected error occurred.";
}

async function startRecording(): Promise<void> {
  actionMessage.textContent = "";
  recordingError = null;
  audioChunks = [];
  lastRecordingDuration = 0;
  requestingMicrophone = true;
  render();

  try {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      state = {
        status: "error",
        message:
          "This browser does not support microphone recording. Try a current browser over localhost or HTTPS.",
      };
      return;
    }

    mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mimeType = "audio/webm;codecs=opus";
    const options = MediaRecorder.isTypeSupported(mimeType) ? { mimeType } : undefined;
    const recorder = new MediaRecorder(mediaStream, options);
    mediaRecorder = recorder;

    recorder.addEventListener("dataavailable", (event: BlobEvent) => {
      if (event.data.size > 0) {
        audioChunks.push(event.data);
      }
    });

    recorder.addEventListener("error", () => {
      recordingError = "The browser could not finish recording. Try again.";
      stopTimer();
      releaseMicrophone();
      state = { status: "error", message: recordingError };
      render();
    });

    recorder.addEventListener("stop", () => {
      stopTimer();
      releaseMicrophone();

      if (recordingError) {
        state = { status: "error", message: recordingError };
        render();
        return;
      }

      const audio = new Blob(audioChunks, {
        type: recorder.mimeType || "audio/webm",
      });
      audioChunks = [];
      void processRecording(audio);
    });

    recorder.start();
    state = { status: "recording", startedAt: Date.now() };
    timerId = window.setInterval(render, 250);
  } catch (error) {
    stopTimer();
    releaseMicrophone();
    state = { status: "error", message: describeError(error) };
  } finally {
    requestingMicrophone = false;
    render();
  }
}

function stopRecording(): void {
  if (state.status !== "recording" || !mediaRecorder) {
    return;
  }

  lastRecordingDuration = Date.now() - state.startedAt;
  state = { status: "processing" };
  render();

  try {
    mediaRecorder.stop();
  } catch (error) {
    stopTimer();
    releaseMicrophone();
    state = { status: "error", message: describeError(error) };
    render();
  }
}

async function processRecording(audio: Blob): Promise<void> {
  state = { status: "processing" };
  render();

  try {
    if (audio.size === 0) {
      throw new Error("No audio data was captured. Speak into the microphone and try again.");
    }

    const transcript = await transcribeAudio(audio);
    if (!transcript.trim()) {
      throw new Error("The speech-to-text service returned an empty transcript.");
    }
    transcriptInput.value = transcript;
    state = { status: "done" };
  } catch (error) {
    state = { status: "error", message: describeError(error) };
  }

  render();
}

recordButton.addEventListener("click", () => {
  if (state.status === "recording") {
    stopRecording();
  } else if (state.status !== "processing") {
    void startRecording();
  }
});

function insertAtCursor(target: HTMLTextAreaElement, text: string): void {
  const start = target.selectionStart;
  const end = target.selectionEnd;
  target.setRangeText(text, start, end, "end");
  target.focus();
  target.dispatchEvent(new Event("input", { bubbles: true }));
}

function showActionMessage(message: string, status: "success" | "error"): void {
  actionMessage.textContent = message;
  actionMessage.dataset.status = status;
}

function clipboardErrorMessage(action: "copy" | "read", error: unknown): string {
  if (!window.isSecureContext) {
    return "Clipboard access requires localhost or HTTPS.";
  }
  if (error instanceof DOMException && error.name === "NotAllowedError") {
    return `Clipboard ${action} permission was denied. Allow clipboard access in your browser and try again.`;
  }
  if (error instanceof Error && error.message.startsWith("Clipboard ")) {
    return error.message;
  }
  return `Could not ${action} clipboard text. Check browser permissions and try again.`;
}

copyButton.addEventListener("click", async () => {
  try {
    if (!navigator.clipboard?.writeText) {
      throw new Error("Clipboard writing is not available in this browser.");
    }
    await navigator.clipboard.writeText(transcriptInput.value);
    showActionMessage("Transcript copied to the clipboard.", "success");
  } catch (error) {
    showActionMessage(clipboardErrorMessage("copy", error), "error");
  }
});

pasteButton.addEventListener("click", async () => {
  try {
    if (!navigator.clipboard?.readText) {
      throw new Error("Clipboard reading is not available in this browser.");
    }
    const text = await navigator.clipboard.readText();
    if (!text) {
      showActionMessage("The clipboard is empty.", "error");
      return;
    }
    insertAtCursor(targetInput, text);
    showActionMessage("Clipboard text pasted into the sample input.", "success");
  } catch (error) {
    showActionMessage(clipboardErrorMessage("read", error), "error");
  }
});

insertButton.addEventListener("click", () => {
  insertAtCursor(targetInput, transcriptInput.value);
  showActionMessage("Transcript inserted into the sample input.", "success");
});

clearButton.addEventListener("click", () => {
  transcriptInput.value = "";
  actionMessage.textContent = "";
  delete actionMessage.dataset.status;
  lastRecordingDuration = 0;
  state = { status: "idle" };
  render();
});

transcriptInput.addEventListener("input", render);
render();
