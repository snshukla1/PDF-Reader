/**
 * ============================================================================
 * PDF Audio Reader — Vanilla JavaScript Application Logic (v2 Refactored)
 * ============================================================================
 * Key Improvements in v2:
 * - Native <label for="fileInput"> drop-zone + global window dragover/drop guard
 *   so dropping a PDF anywhere never navigates away or fails to trigger upload.
 * - Fixed multiline string literal escaping in text reconstruction & chunking.
 * - Safe event binding & fallback worker handling for local/offline testing.
 * ============================================================================
 */

"use strict";

/* --------------------------------------------------------------------------
   1. CONFIGURATION & APPLICATION STATE
   -------------------------------------------------------------------------- */
const CONFIG = {
  MAX_FILE_SIZE_BYTES: 25 * 1024 * 1024, // 25 MB limit
  PDF_WORKER_URL: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js",
  MAX_CHUNK_LENGTH: 220 // Safe character length per speech utterance
};

const state = {
  fileName: "",
  fileSize: 0,
  totalPages: 0,
  totalWords: 0,
  pages: [],                // [{ pageNumber: 1, rawText: "...", chunks: ["...", "..."] }]
  currentPageIndex: 0,      // 0-based index of currently displayed/active page
  currentChunkIndex: 0,     // 0-based index of active chunk on currentPageIndex
  isPlaying: false,
  isPaused: false,
  isSpeakingSelection: false,
  voices: [],
  selectedVoiceURI: "",
  rate: 1.0,
  volume: 1.0,
  readingMode: "document",  // "document" | "page"
  utteranceId: 0            // Increments to invalidate stale speech callbacks
};

/* --------------------------------------------------------------------------
   2. DOM ELEMENT REFERENCES
   -------------------------------------------------------------------------- */
const dom = {
  browserWarning: document.getElementById("browserWarning"),
  errorBanner: document.getElementById("errorBanner"),
  errorTitle: document.getElementById("errorTitle"),
  errorMessage: document.getElementById("errorMessage"),
  dismissErrorBtn: document.getElementById("dismissErrorBtn"),

  dropZone: document.getElementById("dropZone"),
  fileInput: document.getElementById("fileInput"),
  browseBtn: document.getElementById("browseBtn"),
  progressContainer: document.getElementById("progressContainer"),
  progressStatus: document.getElementById("progressStatus"),
  progressPercent: document.getElementById("progressPercent"),
  progressFill: document.getElementById("progressFill"),

  fileInfoBar: document.getElementById("fileInfoBar"),
  metaFileName: document.getElementById("metaFileName"),
  metaFileSize: document.getElementById("metaFileSize"),
  metaTotalPages: document.getElementById("metaTotalPages"),
  metaWordCount: document.getElementById("metaWordCount"),
  clearFileBtn: document.getElementById("clearFileBtn"),

  readingStatusBadge: document.getElementById("readingStatusBadge"),
  pageIndicatorText: document.getElementById("pageIndicatorText"),
  chunkIndicatorText: document.getElementById("chunkIndicatorText"),
  playbackProgressFill: document.getElementById("playbackProgressFill"),

  prevPageBtn: document.getElementById("prevPageBtn"),
  playPauseBtn: document.getElementById("playPauseBtn"),
  playIcon: document.getElementById("playIcon"),
  pauseIcon: document.getElementById("pauseIcon"),
  playPauseLabel: document.getElementById("playPauseLabel"),
  stopBtn: document.getElementById("stopBtn"),
  nextPageBtn: document.getElementById("nextPageBtn"),

  readingModeSelect: document.getElementById("readingModeSelect"),
  readSelectedBtn: document.getElementById("readSelectedBtn"),
  languageFilterSelect: document.getElementById("languageFilterSelect"),
  voiceSelect: document.getElementById("voiceSelect"),
  speedSelect: document.getElementById("speedSelect"),
  volumeRange: document.getElementById("volumeRange"),
  volumeValueLabel: document.getElementById("volumeValueLabel"),

  previewPrevBtn: document.getElementById("previewPrevBtn"),
  previewNextBtn: document.getElementById("previewNextBtn"),
  pageJumpInput: document.getElementById("pageJumpInput"),
  pageJumpTotal: document.getElementById("pageJumpTotal"),
  scannedNotice: document.getElementById("scannedNotice"),
  textPreviewContainer: document.getElementById("textPreviewContainer")
};

/* --------------------------------------------------------------------------
   3. INITIALIZATION
   -------------------------------------------------------------------------- */
function initApp() {
  // Always bind UI & drag-and-drop events first so upload controls never fail
  bindEvents();

  // Configure PDF.js worker
  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = CONFIG.PDF_WORKER_URL;
  } else {
    showError(
      "PDF Engine Failed to Load",
      "Could not load PDF.js from the CDN. Please check your internet connection and refresh the page."
    );
  }

  // Check Web Speech API support
  if (!("speechSynthesis" in window)) {
    dom.browserWarning.classList.remove("hidden");
  } else {
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
  }
}

/* --------------------------------------------------------------------------
   4. EVENT LISTENERS (BULLETPROOF FILE UPLOAD & DRAG-AND-DROP)
   -------------------------------------------------------------------------- */
function bindEvents() {
  // Error banner dismissal
  if (dom.dismissErrorBtn) {
    dom.dismissErrorBtn.addEventListener("click", hideError);
  }

  // File input change handler (fires when user selects a file via Browse dialog)
  if (dom.fileInput) {
    dom.fileInput.addEventListener("change", (e) => {
      const files = e.target.files;
      if (files && files.length > 0) {
        handleFileUpload(files[0]);
      }
    });
  }

  // Keyboard accessibility (Enter / Space) on the label drop zone
  if (dom.dropZone) {
    dom.dropZone.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        dom.fileInput.click();
      }
    });

    // Visual highlight when dragging files over the drop zone
    ["dragenter", "dragover"].forEach((eventName) => {
      dom.dropZone.addEventListener(eventName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dom.dropZone.classList.add("drag-over");
      });
    });

    ["dragleave", "dragend"].forEach((eventName) => {
      dom.dropZone.addEventListener(eventName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dom.dropZone.classList.remove("drag-over");
      });
    });

    // Handle file drop directly onto the drop zone
    dom.dropZone.addEventListener("drop", (e) => {
      e.preventDefault();
      e.stopPropagation();
      dom.dropZone.classList.remove("drag-over");

      const dt = e.dataTransfer;
      if (dt && dt.files && dt.files.length > 0) {
        handleFileUpload(dt.files[0]);
      }
    });
  }

  // Global window guard: prevents browser from opening a dropped PDF in the tab
  // if the user accidentally drops slightly outside the dashed box
  window.addEventListener("dragover", (e) => {
    e.preventDefault();
  });

  window.addEventListener("drop", (e) => {
    e.preventDefault();
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileUpload(e.dataTransfer.files[0]);
    }
  });

  // Remove / Reset PDF
  dom.clearFileBtn.addEventListener("click", resetDocumentState);

  // Audio Transport Controls
  dom.playPauseBtn.addEventListener("click", togglePlayPause);
  dom.stopBtn.addEventListener("click", stopSpeech);
  dom.prevPageBtn.addEventListener("click", () => goToPage(state.currentPageIndex - 1, state.isPlaying));
  dom.nextPageBtn.addEventListener("click", () => goToPage(state.currentPageIndex + 1, state.isPlaying));

  // Preview Page Navigation Controls
  dom.previewPrevBtn.addEventListener("click", () => goToPage(state.currentPageIndex - 1, false));
  dom.previewNextBtn.addEventListener("click", () => goToPage(state.currentPageIndex + 1, false));

  dom.pageJumpInput.addEventListener("change", () => {
    const requestedPage = parseInt(dom.pageJumpInput.value, 10);
    if (!isNaN(requestedPage) && requestedPage >= 1 && requestedPage <= state.totalPages) {
      goToPage(requestedPage - 1, false);
    } else {
      dom.pageJumpInput.value = state.currentPageIndex + 1;
    }
  });

  // Reading Scope & Selected Text
  dom.readingModeSelect.addEventListener("change", (e) => {
    state.readingMode = e.target.value;
  });

  dom.readSelectedBtn.addEventListener("click", speakSelectedText);

  // Voice, Language, Speed, Volume Settings
  dom.languageFilterSelect.addEventListener("change", populateVoiceDropdown);

  dom.voiceSelect.addEventListener("change", (e) => {
    state.selectedVoiceURI = e.target.value;
    restartCurrentChunkIfSpeaking();
  });

  dom.speedSelect.addEventListener("change", (e) => {
    state.rate = parseFloat(e.target.value);
    restartCurrentChunkIfSpeaking();
  });

  dom.volumeRange.addEventListener("input", (e) => {
    state.volume = parseFloat(e.target.value);
    dom.volumeValueLabel.textContent = `${Math.round(state.volume * 100)}%`;
    restartCurrentChunkIfSpeaking();
  });

  // Ensure speech stops cleanly if user closes or refreshes tab
  window.addEventListener("beforeunload", () => {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  });
}

/* --------------------------------------------------------------------------
   5. PDF VALIDATION & TEXT EXTRACTION (PDF.js)
   -------------------------------------------------------------------------- */
async function handleFileUpload(file) {
  if (!file) return;

  hideError();
  stopSpeech();

  if (!window.pdfjsLib) {
    showError(
      "PDF Engine Unavailable",
      "PDF.js did not load. Please ensure you have an internet connection and refresh the page."
    );
    dom.fileInput.value = "";
    return;
  }

  // Validate file type
  const isPdfMime = file.type === "application/pdf";
  const isPdfExt = file.name.toLowerCase().endsWith(".pdf");
  if (!isPdfMime && !isPdfExt) {
    showError("Invalid File Type", `Selected file "${file.name}" is not a PDF (.pdf) document.`);
    dom.fileInput.value = "";
    return;
  }

  // Validate file size
  if (file.size === 0) {
    showError("Empty File", "The uploaded PDF file is empty (0 bytes).");
    dom.fileInput.value = "";
    return;
  }

  if (file.size > CONFIG.MAX_FILE_SIZE_BYTES) {
    showError(
      "File Too Large",
      `This file is ${formatBytes(file.size)}. Please upload a PDF smaller than 25 MB.`
    );
    dom.fileInput.value = "";
    return;
  }

  // Release previous document memory before processing new file
  releaseDocumentMemory();

  // Show extraction progress bar
  dom.progressContainer.classList.remove("hidden");
  updateExtractionProgress("Loading PDF into browser memory...", 10);

  let pdfDocument = null;

  try {
    const arrayBuffer = await file.arrayBuffer();
    const loadingTask = window.pdfjsLib.getDocument({ data: arrayBuffer });
    pdfDocument = await loadingTask.promise;

    const numPages = pdfDocument.numPages;
    if (numPages === 0) {
      throw new Error("EMPTY_PDF");
    }

    const extractedPages = [];
    let cumulativeWords = 0;

    for (let pageNum = 1; pageNum <= numPages; pageNum++) {
      const percent = 10 + Math.round((pageNum / numPages) * 85);
      updateExtractionProgress(`Extracting text from page ${pageNum} of ${numPages}...`, percent);

      const page = await pdfDocument.getPage(pageNum);
      const textContent = await page.getTextContent();

      // Reconstruct readable text preserving line breaks where Y-coordinates shift
      const pageText = reconstructPageText(textContent.items);
      const chunks = splitTextIntoChunks(pageText, CONFIG.MAX_CHUNK_LENGTH);
      const wordCount = countWords(pageText);

      cumulativeWords += wordCount;

      extractedPages.push({
        pageNumber: pageNum,
        rawText: pageText,
        chunks: chunks
      });

      // Clean up page resources
      page.cleanup();
    }

    updateExtractionProgress("Finalizing audiobook workspace...", 100);

    // Save extracted data to application state
    state.fileName = file.name;
    state.fileSize = file.size;
    state.totalPages = numPages;
    state.totalWords = cumulativeWords;
    state.pages = extractedPages;
    state.currentPageIndex = 0;
    state.currentChunkIndex = 0;

    // Update UI
    renderFileMetadata();
    enablePlayerControls(true);
    renderCurrentPagePreview();
    updatePlaybackUI();

    if (cumulativeWords === 0) {
      updateStatusBadge("No Text Found", "status-paused");
    } else {
      updateStatusBadge("Ready to Play", "status-idle");
    }
  } catch (err) {
    console.error("PDF Extraction Error:", err);
    releaseDocumentMemory();

    if (err && err.name === "PasswordException") {
      showError(
        "Password-Protected PDF",
        "This PDF is encrypted with a password. Please unlock or remove the password before uploading."
      );
    } else if (err && err.name === "InvalidPDFException") {
      showError(
        "Corrupted or Invalid PDF",
        "The file could not be parsed as a valid PDF. It may be damaged or incomplete."
      );
    } else {
      showError(
        "Unable to Read PDF",
        "An unexpected error occurred while reading this PDF. Ensure it is a valid, unencrypted PDF file."
      );
    }
  } finally {
    // Destroy PDF.js document instance to free WebAssembly/worker memory
    if (pdfDocument) {
      await pdfDocument.destroy();
    }
    dom.fileInput.value = "";
    setTimeout(() => {
      dom.progressContainer.classList.add("hidden");
    }, 400);
  }
}

/**
 * Reconstructs clean text from PDF.js text items while preserving paragraph breaks.
 */
function reconstructPageText(items) {
  if (!items || items.length === 0) return "";

  let lines = [];
  let currentLine = "";
  let lastY = null;

  for (const item of items) {
    const str = item.str;
    if (!str) continue;

    // item.transform[5] is the vertical Y position on the page
    const currentY = item.transform ? item.transform[5] : null;

    if (lastY !== null && currentY !== null && Math.abs(currentY - lastY) > 6) {
      if (currentLine.trim()) {
        lines.push(currentLine.trim());
      }
      currentLine = str;
    } else {
      // Add space between adjacent words on the same line if needed
      if (currentLine && !currentLine.endsWith(" ") && !str.startsWith(" ")) {
        currentLine += " ";
      }
      currentLine += str;
    }

    if (currentY !== null) {
      lastY = currentY;
    }
  }

  if (currentLine.trim()) {
    lines.push(currentLine.trim());
  }

  return lines.join("\n").replace(/\s+\n/g, "\n").trim();
}

/**
 * Splits page text into natural sentence/clause chunks so Web Speech API
 * does not silently stop or cut off on long documents.
 */
function splitTextIntoChunks(text, maxLen) {
  if (!text || !text.trim()) return [];

  // Split first by line breaks or sentence-ending punctuation
  const rawSegments = text
    .replace(/\n+/g, " ")
    .match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [text];

  const chunks = [];

  for (let segment of rawSegments) {
    segment = segment.trim();
    if (!segment) continue;

    if (segment.length <= maxLen) {
      chunks.push(segment);
    } else {
      // Break overly long sentences at commas or word boundaries
      const words = segment.split(/\s+/);
      let currentChunk = "";

      for (const word of words) {
        if ((currentChunk + " " + word).trim().length <= maxLen) {
          currentChunk = (currentChunk + " " + word).trim();
        } else {
          if (currentChunk) chunks.push(currentChunk);
          currentChunk = word;
        }
      }
      if (currentChunk) chunks.push(currentChunk);
    }
  }

  return chunks;
}

/* --------------------------------------------------------------------------
   6. VOICE & LANGUAGE MANAGEMENT (Web Speech API)
   -------------------------------------------------------------------------- */
function loadVoices() {
  if (!("speechSynthesis" in window)) return;

  const availableVoices = window.speechSynthesis.getVoices();
  if (!availableVoices || availableVoices.length === 0) return;

  state.voices = availableVoices;

  // Extract unique language codes (e.g., en-US, en-GB, es-ES, fr-FR)
  const languages = Array.from(new Set(availableVoices.map((v) => v.lang))).sort();
  const previousLang = dom.languageFilterSelect.value;

  dom.languageFilterSelect.innerHTML = `<option value="all">All Languages (${availableVoices.length} voices)</option>`;
  languages.forEach((lang) => {
    const opt = document.createElement("option");
    opt.value = lang;
    opt.textContent = formatLanguageLabel(lang);
    dom.languageFilterSelect.appendChild(opt);
  });

  if (languages.includes(previousLang)) {
    dom.languageFilterSelect.value = previousLang;
  }

  populateVoiceDropdown();
}

function populateVoiceDropdown() {
  const selectedLang = dom.languageFilterSelect.value;
  const filtered =
    selectedLang === "all"
      ? state.voices
      : state.voices.filter((v) => v.lang === selectedLang);

  dom.voiceSelect.innerHTML = "";

  if (filtered.length === 0) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "No voices available";
    dom.voiceSelect.appendChild(opt);
    return;
  }

  filtered.forEach((voice) => {
    const opt = document.createElement("option");
    opt.value = voice.voiceURI;
    opt.textContent = `${voice.name} (${voice.lang})`;
    dom.voiceSelect.appendChild(opt);
  });

  // Preserve previous selection or pick default English voice
  const stillExists = filtered.some((v) => v.voiceURI === state.selectedVoiceURI);
  if (stillExists) {
    dom.voiceSelect.value = state.selectedVoiceURI;
  } else {
    const defaultEnglish = filtered.find((v) => v.lang.startsWith("en") && v.default) ||
                           filtered.find((v) => v.lang.startsWith("en")) ||
                           filtered[0];
    state.selectedVoiceURI = defaultEnglish.voiceURI;
    dom.voiceSelect.value = state.selectedVoiceURI;
  }
}

/* --------------------------------------------------------------------------
   7. TEXT-TO-SPEECH AUDIOBOOK PLAYBACK ENGINE
   -------------------------------------------------------------------------- */
function togglePlayPause() {
  if (!("speechSynthesis" in window)) {
    showError("Speech Not Supported", "Your browser does not support Text-to-Speech.");
    return;
  }

  if (state.pages.length === 0) return;

  // Case 1: Currently playing -> Pause
  if (state.isPlaying && !state.isPaused) {
    window.speechSynthesis.pause();
    state.isPaused = true;
    updatePlayPauseButton(false);
    updateStatusBadge("Paused", "status-paused");
    return;
  }

  // Case 2: Currently paused -> Resume
  if (state.isPlaying && state.isPaused) {
    window.speechSynthesis.resume();
    state.isPaused = false;
    updatePlayPauseButton(true);
    updateStatusBadge("Playing", "status-playing");
    return;
  }

  // Case 3: Stopped/Idle -> Start speaking from current page & chunk
  startSpeakingFromCurrentPosition();
}

function startSpeakingFromCurrentPosition() {
  const currentPage = state.pages[state.currentPageIndex];
  if (!currentPage) return;

  // If current page has no text (e.g., scanned page), try finding next readable page
  if (currentPage.chunks.length === 0) {
    const nextReadableIndex = findNextReadablePage(state.currentPageIndex + 1);
    if (state.readingMode === "document" && nextReadableIndex !== -1) {
      state.currentPageIndex = nextReadableIndex;
      state.currentChunkIndex = 0;
      renderCurrentPagePreview();
    } else {
      showError(
        "No Readable Text",
        "This page contains no extractable text to read aloud."
      );
      return;
    }
  }

  state.isSpeakingSelection = false;
  state.isPlaying = true;
  state.isPaused = false;

  updatePlayPauseButton(true);
  updateStatusBadge("Playing", "status-playing");
  speakCurrentChunk();
}

function speakCurrentChunk() {
  if (!("speechSynthesis" in window)) return;

  // Cancel any queued speech cleanly
  window.speechSynthesis.cancel();
  state.utteranceId += 1;
  const activeId = state.utteranceId;

  const page = state.pages[state.currentPageIndex];
  if (!page || !page.chunks[state.currentChunkIndex]) {
    handleChunkComplete();
    return;
  }

  const textToSpeak = page.chunks[state.currentChunkIndex];
  highlightActiveChunk();
  updatePlaybackUI();

  const utterance = new SpeechSynthesisUtterance(textToSpeak);
  utterance.rate = state.rate;
  utterance.volume = state.volume;

  const chosenVoice = state.voices.find((v) => v.voiceURI === state.selectedVoiceURI);
  if (chosenVoice) {
    utterance.voice = chosenVoice;
    utterance.lang = chosenVoice.lang;
  }

  utterance.onend = () => {
    // Ignore stale events if user skipped, stopped, or uploaded a new PDF
    if (activeId !== state.utteranceId || !state.isPlaying) return;
    handleChunkComplete();
  };

  utterance.onerror = (event) => {
    if (activeId !== state.utteranceId) return;
    // 'interrupted' and 'canceled' happen normally when user clicks Stop or Next Page
    if (event.error === "interrupted" || event.error === "canceled") return;

    console.error("SpeechSynthesisUtterance error:", event);
    stopSpeech();
    showError(
      "Audio Playback Interrupted",
      "The browser speech engine encountered an error. Try selecting a different voice or pressing Play again."
    );
  };

  window.speechSynthesis.speak(utterance);
}

function handleChunkComplete() {
  const page = state.pages[state.currentPageIndex];
  if (!page) {
    stopSpeech();
    return;
  }

  // Advance to next chunk on the same page
  if (state.currentChunkIndex + 1 < page.chunks.length) {
    state.currentChunkIndex += 1;
    speakCurrentChunk();
    return;
  }

  // End of current page reached
  if (state.readingMode === "page") {
    stopSpeech();
    updateStatusBadge("Finished Page", "status-idle");
    return;
  }

  // Entire Document mode: find next page with text
  const nextPageIdx = findNextReadablePage(state.currentPageIndex + 1);
  if (nextPageIdx !== -1) {
    state.currentPageIndex = nextPageIdx;
    state.currentChunkIndex = 0;
    renderCurrentPagePreview();
    speakCurrentChunk();
  } else {
    // Reached end of entire PDF
    stopSpeech();
    state.currentChunkIndex = 0;
    highlightActiveChunk();
    updatePlaybackUI();
    updateStatusBadge("Finished Document", "status-idle");
  }
}

function speakSelectedText() {
  const selection = window.getSelection();
  const selectedText = selection ? selection.toString().trim() : "";

  if (!selectedText) {
    showError(
      "No Text Selected",
      "Highlight a sentence or paragraph inside the Document Text Preview panel first, then click 'Read Selected Text'."
    );
    return;
  }

  hideError();
  stopSpeech();

  state.isSpeakingSelection = true;
  state.isPlaying = true;
  state.isPaused = false;
  state.utteranceId += 1;
  const activeId = state.utteranceId;

  updatePlayPauseButton(true);
  updateStatusBadge("Reading Selection", "status-playing");

  const utterance = new SpeechSynthesisUtterance(selectedText);
  utterance.rate = state.rate;
  utterance.volume = state.volume;

  const chosenVoice = state.voices.find((v) => v.voiceURI === state.selectedVoiceURI);
  if (chosenVoice) {
    utterance.voice = chosenVoice;
    utterance.lang = chosenVoice.lang;
  }

  utterance.onend = () => {
    if (activeId !== state.utteranceId) return;
    stopSpeech();
    updateStatusBadge("Selection Complete", "status-idle");
  };

  utterance.onerror = (event) => {
    if (activeId !== state.utteranceId) return;
    if (event.error === "interrupted" || event.error === "canceled") return;
    stopSpeech();
  };

  window.speechSynthesis.speak(utterance);
}

function stopSpeech() {
  state.utteranceId += 1;
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
  state.isPlaying = false;
  state.isPaused = false;
  state.isSpeakingSelection = false;

  updatePlayPauseButton(false);
  if (state.pages.length > 0) {
    updateStatusBadge("Stopped", "status-idle");
  } else {
    updateStatusBadge("Idle — Upload a PDF", "status-idle");
  }
}

function restartCurrentChunkIfSpeaking() {
  if (state.isPlaying && !state.isPaused && !state.isSpeakingSelection) {
    speakCurrentChunk();
  }
}

/* --------------------------------------------------------------------------
   8. PAGE & CHUNK NAVIGATION
   -------------------------------------------------------------------------- */
function goToPage(targetIndex, autoPlay = false) {
  if (targetIndex < 0 || targetIndex >= state.totalPages) return;

  const wasPlaying = autoPlay || (state.isPlaying && !state.isPaused);
  stopSpeech();

  state.currentPageIndex = targetIndex;
  state.currentChunkIndex = 0;

  renderCurrentPagePreview();
  updatePlaybackUI();

  if (wasPlaying) {
    startSpeakingFromCurrentPosition();
  }
}

function jumpToChunk(chunkIndex) {
  const page = state.pages[state.currentPageIndex];
  if (!page || chunkIndex < 0 || chunkIndex >= page.chunks.length) return;

  stopSpeech();
  state.currentChunkIndex = chunkIndex;
  startSpeakingFromCurrentPosition();
}

function findNextReadablePage(startIndex) {
  for (let i = startIndex; i < state.pages.length; i++) {
    if (state.pages[i].chunks.length > 0) {
      return i;
    }
  }
  return -1;
}

/* --------------------------------------------------------------------------
   9. UI RENDERING & STATE HELPERS
   -------------------------------------------------------------------------- */
function renderCurrentPagePreview() {
  const page = state.pages[state.currentPageIndex];
  if (!page) return;

  dom.pageJumpInput.value = page.pageNumber;
  dom.pageJumpTotal.textContent = `/ ${state.totalPages}`;

  // Update page navigation button states
  dom.prevPageBtn.disabled = state.currentPageIndex === 0;
  dom.previewPrevBtn.disabled = state.currentPageIndex === 0;
  dom.nextPageBtn.disabled = state.currentPageIndex >= state.totalPages - 1;
  dom.previewNextBtn.disabled = state.currentPageIndex >= state.totalPages - 1;

  dom.textPreviewContainer.innerHTML = "";

  const pageHeader = document.createElement("div");
  pageHeader.className = "page-divider-header";
  pageHeader.textContent = `Page ${page.pageNumber} of ${state.totalPages}`;
  dom.textPreviewContainer.appendChild(pageHeader);

  if (page.chunks.length === 0) {
    dom.scannedNotice.classList.remove("hidden");
    const emptyMsg = document.createElement("p");
    emptyMsg.className = "empty-sub";
    emptyMsg.textContent = "[No selectable text detected on this page]";
    dom.textPreviewContainer.appendChild(emptyMsg);
    return;
  }

  dom.scannedNotice.classList.add("hidden");

  page.chunks.forEach((chunkText, index) => {
    const span = document.createElement("span");
    span.className = "speech-chunk";
    span.dataset.chunkIndex = index;
    span.textContent = chunkText;
    span.title = "Click to start listening from this section";

    if (index === state.currentChunkIndex) {
      span.classList.add("active-chunk");
    }

    span.addEventListener("click", () => {
      // Only trigger click-to-play if user wasn't dragging to highlight text
      const selection = window.getSelection();
      if (selection && selection.toString().trim().length > 0) return;
      jumpToChunk(index);
    });

    dom.textPreviewContainer.appendChild(span);
  });
}

function highlightActiveChunk() {
  const allChunks = dom.textPreviewContainer.querySelectorAll(".speech-chunk");
  allChunks.forEach((el, idx) => {
    if (idx === state.currentChunkIndex) {
      el.classList.add("active-chunk");
      el.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } else {
      el.classList.remove("active-chunk");
    }
  });
}

function updatePlaybackUI() {
  if (state.totalPages === 0) {
    dom.pageIndicatorText.textContent = "Page 0 of 0";
    dom.chunkIndicatorText.textContent = "Chunk 0 of 0";
    dom.playbackProgressFill.style.width = "0%";
    return;
  }

  const page = state.pages[state.currentPageIndex];
  const totalChunks = page ? page.chunks.length : 0;
  const displayChunk = totalChunks > 0 ? state.currentChunkIndex + 1 : 0;

  dom.pageIndicatorText.textContent = `Page ${state.currentPageIndex + 1} of ${state.totalPages}`;
  dom.chunkIndicatorText.textContent = `Section ${displayChunk} of ${totalChunks}`;

  // Calculate overall document progress percentage
  const pageFraction = totalChunks > 0 ? state.currentChunkIndex / totalChunks : 0;
  const overallProgress = ((state.currentPageIndex + pageFraction) / state.totalPages) * 100;
  dom.playbackProgressFill.style.width = `${Math.min(100, Math.round(overallProgress))}%`;
}

function renderFileMetadata() {
  dom.metaFileName.textContent = state.fileName;
  dom.metaFileName.title = state.fileName;
  dom.metaFileSize.textContent = formatBytes(state.fileSize);
  dom.metaTotalPages.textContent = state.totalPages.toLocaleString();
  dom.metaWordCount.textContent = state.totalWords.toLocaleString();
  dom.fileInfoBar.classList.remove("hidden");
}

function enablePlayerControls(enabled) {
  dom.playPauseBtn.disabled = !enabled;
  dom.stopBtn.disabled = !enabled;
  dom.readingModeSelect.disabled = !enabled;
  dom.readSelectedBtn.disabled = !enabled;
  dom.pageJumpInput.disabled = !enabled;

  if (!enabled) {
    dom.prevPageBtn.disabled = true;
    dom.nextPageBtn.disabled = true;
    dom.previewPrevBtn.disabled = true;
    dom.previewNextBtn.disabled = true;
  }
}

function updatePlayPauseButton(isCurrentlyPlaying) {
  if (isCurrentlyPlaying) {
    dom.playIcon.classList.add("hidden");
    dom.pauseIcon.classList.remove("hidden");
    dom.playPauseLabel.textContent = "Pause";
  } else {
    dom.playIcon.classList.remove("hidden");
    dom.pauseIcon.classList.add("hidden");
    dom.playPauseLabel.textContent = state.isPaused ? "Resume" : "Play";
  }
}

function updateStatusBadge(text, className) {
  dom.readingStatusBadge.textContent = text;
  dom.readingStatusBadge.className = `status-badge ${className}`;
}

function updateExtractionProgress(statusText, percent) {
  dom.progressStatus.textContent = statusText;
  dom.progressPercent.textContent = `${percent}%`;
  dom.progressFill.style.width = `${percent}%`;
}

function releaseDocumentMemory() {
  stopSpeech();
  state.fileName = "";
  state.fileSize = 0;
  state.totalPages = 0;
  state.totalWords = 0;
  state.pages = [];
  state.currentPageIndex = 0;
  state.currentChunkIndex = 0;
}

function resetDocumentState() {
  hideError();
  releaseDocumentMemory();
  dom.fileInfoBar.classList.add("hidden");
  dom.scannedNotice.classList.add("hidden");
  dom.pageJumpInput.value = 1;
  dom.pageJumpTotal.textContent = "/ 0";
  enablePlayerControls(false);
  updatePlaybackUI();

  dom.textPreviewContainer.innerHTML = `
    <div class="empty-state">
      <p>No document loaded yet.</p>
      <p class="empty-sub">Upload a PDF above to extract its text and start listening.</p>
    </div>
  `;
}

function showError(title, message) {
  dom.errorTitle.textContent = title;
  dom.errorMessage.textContent = message;
  dom.errorBanner.classList.remove("hidden");
}

function hideError() {
  dom.errorBanner.classList.add("hidden");
}

/* --------------------------------------------------------------------------
   10. UTILITY FORMATTERS
   -------------------------------------------------------------------------- */
function formatBytes(bytes) {
  if (bytes === 0) return "0 Bytes";
  const k = 1024;
  const sizes = ["Bytes", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

function countWords(text) {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).length;
}

function formatLanguageLabel(langCode) {
  try {
    if (window.Intl && Intl.DisplayNames) {
      const displayNames = new Intl.DisplayNames(["en"], { type: "language" });
      const readable = displayNames.of(langCode);
      return readable ? `${readable} (${langCode})` : langCode;
    }
  } catch (e) {
    // Fallback to raw language code if Intl.DisplayNames throws on non-standard locale
  }
  return langCode;
}

// Start the application
document.addEventListener("DOMContentLoaded", initApp);
