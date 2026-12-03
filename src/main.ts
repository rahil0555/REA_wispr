import "./styles.css";
import {
  createBrowserSpeechRecognition,
  transcribeAudio,
  type BrowserSpeechRecognitionLike,
} from "./speech-to-text";
import { cleanTranscript } from "./text-cleanup";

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
const autoCleanupCheckbox = getElement<HTMLInputElement>("auto-cleanup");
const autoCopyCheckbox = getElement<HTMLInputElement>("auto-copy");
const autoCopyBadge = getElement<HTMLSpanElement>("auto-copy-badge");
const autoCopyStatus = getElement<HTMLParagraphElement>("auto-copy-status");
const chatDraft = getElement<HTMLTextAreaElement>("chat-draft");
const autoInsertCheckbox = getElement<HTMLInputElement>("auto-insert");
const autoSendCheckbox = getElement<HTMLInputElement>("auto-send");
const chatHistory = getElement<HTMLDivElement>("chat-history");
const copyButton = getElement<HTMLButtonElement>("copy-button");
const copyFocusButton = getElement<HTMLButtonElement>("copy-focus-button");
const pasteButton = getElement<HTMLButtonElement>("paste-button");
const insertButton = getElement<HTMLButtonElement>("insert-button");
const sendButton = getElement<HTMLButtonElement>("send-button");
const clearButton = getElement<HTMLButtonElement>("clear-button");
const actionMessage = getElement<HTMLParagraphElement>("action-message");

let state: AppState = { status: "idle" };
let mediaRecorder: MediaRecorder | null = null;
let mediaStream: MediaStream | null = null;
let audioChunks: BlobPart[] = [];
let recognition: BrowserSpeechRecognitionLike | null = null;
let usingBrowserRecognition = false;
let finalSpeechText = "";
let speechInsertionBase: { before: string; after: string; start: number } | null =
  null;
let timerId: number | undefined;
let lastRecordingDuration = 0;
let recordingError: string | null = null;
let requestingMicrophone = false;
const endpointConfigured = Boolean(import.meta.env.VITE_TRANSCRIPTION_ENDPOINT?.trim());

const stateDescriptions: Record<AppState["status"], string> = {
  idle: "Ready when you are. Your browser will ask for microphone access.",
  recording: "Listening. Your words appear live; select Stop recording when finished.",
  processing: "Finishing your transcript...",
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
  autoCopyBadge.textContent = autoCopyCheckbox.checked ? "Auto-copy on" : "Auto-copy off";
  autoCopyBadge.dataset.active = String(autoCopyCheckbox.checked);
  serviceNoteText.textContent = endpointConfigured
    ? "Live browser speech recognition is preferred; the configured endpoint transcribes recorded audio if live recognition is unavailable."
    : "Live speech recognition runs in your browser. No recorded audio is uploaded.";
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
  copyFocusButton.disabled = !hasTranscript;
  insertButton.disabled = !hasTranscript;
  sendButton.disabled = !chatDraft.value.trim();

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

function updateChatDraftWithSpeech(text: string): void {
  if (!speechInsertionBase) {
    return;
  }
  const { before, after, start } = speechInsertionBase;
  chatDraft.value = `${before}${text}${after}`;
  const cursor = start + text.length;
  chatDraft.setSelectionRange(cursor, cursor);
  chatDraft.dispatchEvent(new Event("input", { bubbles: true }));
}

function updateLiveTranscript(event: Parameters<NonNullable<BrowserSpeechRecognitionLike["onresult"]>>[0]): void {
  let interimText = "";
  let completedText = "";

  for (let index = 0; index < event.results.length; index += 1) {
    const result = event.results[index];
    const text = result[0]?.transcript ?? "";
    if (result.isFinal) {
      completedText += text;
    } else {
      interimText += text;
    }
  }

  finalSpeechText = completedText;
  const liveText = `${completedText}${interimText}`;
  transcriptInput.value = liveText;
  if (autoInsertCheckbox.checked) {
    updateChatDraftWithSpeech(liveText);
  }
  render();
}

function finishWithTranscript(transcript: string): void {
  const cleanedTranscript = autoCleanupCheckbox.checked
    ? cleanTranscript(transcript)
    : transcript.trim();
  if (!cleanedTranscript) {
    state = {
      status: "error",
      message: "No speech was heard. Speak into the microphone and try again.",
    };
    render();
    return;
  }

  transcriptInput.value = cleanedTranscript;
  if (autoInsertCheckbox.checked) {
    updateChatDraftWithSpeech(cleanedTranscript);
  }
  state = { status: "done" };
  render();
  if (autoSendCheckbox.checked) {
    sendTranscriptToChat(cleanedTranscript);
  }
  if (autoCopyCheckbox.checked) {
    void copyTranscriptAutomatically(cleanedTranscript);
  } else {
    showClipboardStatus(
      "Transcript ready. Copy it or enable Auto-copy before your next recording.",
      "pending",
    );
  }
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
  clearAutoCopyStatus();
  recordingError = null;
  audioChunks = [];
  finalSpeechText = "";
  speechInsertionBase = {
    before: chatDraft.value.slice(0, chatDraft.selectionStart),
    after: chatDraft.value.slice(chatDraft.selectionEnd),
    start: chatDraft.selectionStart,
  };
  lastRecordingDuration = 0;
  requestingMicrophone = true;
  render();

  try {
    recognition = createBrowserSpeechRecognition();
    usingBrowserRecognition = recognition !== null;
    if (!usingBrowserRecognition &&
      (!endpointConfigured ||
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === "undefined")) {
      state = {
        status: "error",
        message:
          "Live speech recognition is not supported in this browser. Use a supported browser or configure VITE_TRANSCRIPTION_ENDPOINT as a recorded-audio fallback.",
      };
      return;
    }

    if (usingBrowserRecognition && recognition) {
      recognition.onresult = updateLiveTranscript;
      recognition.onerror = (event) => {
        recordingError =
          event.error === "not-allowed" || event.error === "service-not-allowed"
            ? "Microphone access was denied. Allow microphone access in your browser and try again."
            : event.error === "no-speech"
              ? "No speech was heard. Speak into the microphone and try again."
              : event.error === "network"
                ? "Speech recognition could not connect. Check your internet connection, then open http://localhost:5173/ in Google Chrome or Microsoft Edge (not VS Code's built-in Simple Browser) and try again."
                : `Speech recognition failed (${event.error}). Check your microphone and try again.`;
        stopTimer();
        recognition?.abort();
        recognition = null;
        state = { status: "error", message: recordingError };
        render();
      };
      recognition.onend = () => {
        recognition = null;
        stopTimer();
        if (state.status !== "processing") {
          if (state.status === "recording") {
            state = {
              status: "error",
              message: "Speech recognition stopped unexpectedly. Try recording again.",
            };
          }
          render();
          return;
        }
        releaseMicrophone();
        if (recordingError) {
          state = { status: "error", message: recordingError };
          render();
          return;
        }
        finishWithTranscript(finalSpeechText);
      };
      recognition.start();
    } else {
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
    }
    state = { status: "recording", startedAt: Date.now() };
    timerId = window.setInterval(render, 250);
  } catch (error) {
    stopTimer();
    recognition?.abort();
    recognition = null;
    releaseMicrophone();
    state = { status: "error", message: describeError(error) };
  } finally {
    requestingMicrophone = false;
    render();
  }
}

function stopRecording(): void {
  if (state.status !== "recording") {
    return;
  }

  lastRecordingDuration = Date.now() - state.startedAt;
  state = { status: "processing" };
  render();

  try {
    if (usingBrowserRecognition && recognition) {
      recognition.stop();
    } else if (mediaRecorder) {
      mediaRecorder.stop();
    }
  } catch (error) {
    stopTimer();
    releaseMicrophone();
    state = { status: "error", message: describeError(error) };
    render();
  }
}

async function processRecording(audio: Blob): Promise<void> {
  state = { status: "processing" };
  clearAutoCopyStatus();
  render();

  try {
    if (audio.size === 0) {
      throw new Error("No audio data was captured. Speak into the microphone and try again.");
    }

    const transcript = await transcribeAudio(audio);
    if (!transcript.trim()) {
      throw new Error("The speech-to-text service returned an empty transcript.");
    }
    finishWithTranscript(transcript);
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

document.addEventListener("keydown", (event: KeyboardEvent) => {
  if (
    event.key !== " " ||
    event.repeat ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey
  ) {
    return;
  }

  const target = event.target;
  if (
    target instanceof Element &&
    target.closest(
      'input, textarea, select, button, a, [contenteditable]:not([contenteditable="false"]), [role="textbox"]',
    )
  ) {
    return;
  }

  event.preventDefault();
  recordButton.click();
});

function insertAtCursor(target: HTMLTextAreaElement, text: string): void {
  const start = target.selectionStart;
  const end = target.selectionEnd;
  target.setRangeText(text, start, end, "end");
  target.focus();
  target.dispatchEvent(new Event("input", { bubbles: true }));
}

function sendDraftToChat(): void {
  const message = chatDraft.value.trim();
  if (!message) {
    showActionMessage("Write or dictate a message before sending it to chat.", "error");
    return;
  }

  const messageElement = document.createElement("p");
  messageElement.className = "chat-message";
  messageElement.textContent = message;
  chatHistory.querySelector(".chat-empty")?.remove();
  chatHistory.append(messageElement);
  chatDraft.value = "";
  speechInsertionBase = null;
  showActionMessage("Message added to chat history.", "success");
  render();
}

function sendTranscriptToChat(transcript: string): void {
  if (autoInsertCheckbox.checked) {
    sendDraftToChat();
  } else {
    const messageElement = document.createElement("p");
    messageElement.className = "chat-message";
    messageElement.textContent = transcript;
    chatHistory.querySelector(".chat-empty")?.remove();
    chatHistory.append(messageElement);
    showActionMessage("Dictated message added to chat history.", "success");
  }
  render();
}

function showActionMessage(message: string, status: "success" | "error"): void {
  actionMessage.textContent = message;
  actionMessage.dataset.status = status;
}

function clearAutoCopyStatus(): void {
  autoCopyStatus.textContent = "Waiting for a transcript.";
  autoCopyStatus.dataset.status = "pending";
}

function showClipboardStatus(
  message: string,
  status: "pending" | "success" | "error",
): void {
  autoCopyStatus.textContent = message;
  autoCopyStatus.dataset.status = status;
}

function getTranscriptForUse(): string {
  if (!autoCleanupCheckbox.checked) {
    return transcriptInput.value;
  }

  transcriptInput.value = cleanTranscript(transcriptInput.value);
  render();
  return transcriptInput.value;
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

async function copyTranscriptAutomatically(transcript: string): Promise<void> {
  try {
    if (!navigator.clipboard?.writeText) {
      throw new Error("Clipboard writing is not available in this browser.");
    }
    showClipboardStatus("Copying cleaned transcript to clipboard...", "pending");
    await navigator.clipboard.writeText(transcript);
    showClipboardStatus(
      "Copied to clipboard. Ready for your Win+Ctrl paste toggle.",
      "success",
    );
  } catch (error) {
    showClipboardStatus(clipboardErrorMessage("copy", error), "error");
  }
}

copyButton.addEventListener("click", async () => {
  try {
    if (!navigator.clipboard?.writeText) {
      throw new Error("Clipboard writing is not available in this browser.");
    }
    await navigator.clipboard.writeText(getTranscriptForUse());
    showClipboardStatus(
      "Copied to clipboard. Ready for your Win+Ctrl paste toggle.",
      "success",
    );
    showActionMessage("Transcript copied. Paste it into a chat or another window.", "success");
  } catch (error) {
    const message = clipboardErrorMessage("copy", error);
    showClipboardStatus(message, "error");
    showActionMessage(message, "error");
  }
});

copyFocusButton.addEventListener("click", async () => {
  try {
    if (!navigator.clipboard?.writeText) {
      throw new Error("Clipboard writing is not available in this browser.");
    }
    await navigator.clipboard.writeText(getTranscriptForUse());
    chatDraft.focus();
    showClipboardStatus(
      "Copied to clipboard. Ready for your Win+Ctrl paste toggle.",
      "success",
    );
    showActionMessage(
      "Copied. The chat draft is focused; paste here or switch to another window.",
      "success",
    );
  } catch (error) {
    const message = clipboardErrorMessage("copy", error);
    showClipboardStatus(message, "error");
    showActionMessage(message, "error");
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
    insertAtCursor(chatDraft, text);
    showActionMessage("Clipboard text pasted into the chat draft.", "success");
  } catch (error) {
    showActionMessage(clipboardErrorMessage("read", error), "error");
  }
});

insertButton.addEventListener("click", () => {
  insertAtCursor(chatDraft, getTranscriptForUse());
  showActionMessage("Transcript inserted into the chat draft.", "success");
});

sendButton.addEventListener("click", sendDraftToChat);

autoCleanupCheckbox.addEventListener("change", () => {
  if (autoCleanupCheckbox.checked) {
    transcriptInput.value = cleanTranscript(transcriptInput.value);
  }
  render();
});

autoCopyCheckbox.addEventListener("change", () => {
  clearAutoCopyStatus();
  render();
});

clearButton.addEventListener("click", () => {
  transcriptInput.value = "";
  clearAutoCopyStatus();
  actionMessage.textContent = "";
  delete actionMessage.dataset.status;
  lastRecordingDuration = 0;
  state = { status: "idle" };
  render();
});

transcriptInput.addEventListener("input", render);
chatDraft.addEventListener("input", render);
render();
