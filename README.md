# PDF Audio Reader

Turn your PDF documents into private, browser-based listening experiences.

**PDF Audio Reader** is a lightweight, zero-backend web application built with HTML5, CSS3, Vanilla JavaScript, **PDF.js**, and the browser's native **Web Speech API**. Upload any text-based PDF, extract its contents locally in your browser memory, and listen to it like an audiobook.

---

## Key Features

- **100% Local & Private:** Your PDF files are never uploaded to a server. All text extraction and audio synthesis happen directly inside your browser.
- **Drag-and-Drop Upload:** Supports PDF validation, file size checks (up to 25 MB), and live page-by-page extraction progress.
- **Audiobook Controls:** Play, Pause, Resume, Stop, Previous Page, Next Page, and automatic continuous reading across pages.
- **Smart Text Chunking:** Automatically breaks long pages into manageable sentence chunks to prevent browser speech synthesis timeouts.
- **Customizable Narration:** Filter voices by language, switch narrator voices, adjust playback speed (`0.75x` to `2.0x`), and control volume.
- **Interactive Text Preview:** Click any paragraph section to start listening from that exact spot, or highlight specific text and click **Read Selected Text**.

---

## Project Structure

```text
pdf-audio-reader/
├── index.html      # Semantic HTML5 layout and UI controls
├── style.css       # Clean, responsive audiobook styling
├── app.js          # PDF.js extraction and Web Speech API playback engine
├── README.md       # Documentation and deployment instructions
└── .gitignore      # Standard Git ignore rules
```

---

## External Dependencies

- **PDF.js (`v3.11.174`)**: Loaded via cdnjs (`https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js`) to extract text from PDF documents in the browser without a backend server.
- **Web Speech API (`window.speechSynthesis`)**: Built directly into modern web browsers—no API keys or paid services required.

---

## Known Limitations

1. **Scanned / Image-Only PDFs:** Because this MVP uses PDF.js text extraction without an Optical Character Recognition (OCR) engine, PDFs made from scanned images will show zero extractable words.
2. **Voice Availability:** Narrator voices depend on the user's operating system (Windows, macOS, iOS, Android) and browser (Chrome, Edge, Safari, Firefox).
3. **Chunk-Level Highlighting:** The basic browser Web Speech API reliably notifies when a sentence chunk begins and ends, so highlighting operates at the sentence/chunk level rather than exact millisecond word-by-word karaoke sync.

---

## Local Development

No build tools, npm packages, or Node.js installation are required.

1. Download or clone this repository.
2. Open `index.html` directly in a modern browser (Chrome, Edge, or Safari), or serve the folder using VS Code **Live Server** (`http://127.0.0.1:5500`).

---

## Deploy to GitHub & Vercel

1. Push this folder to a new GitHub repository.
2. Log in to [Vercel](https://vercel.com) with your GitHub account.
3. Click **Add New... → Project** and import your `pdf-audio-reader` repository.
4. Keep **Framework Preset** as `Other`, leave **Build Command** blank, and leave **Output Directory** as `.` (root).
5. Click **Deploy** to get your live HTTPS link.
