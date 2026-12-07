import * as pdfjs from "./vendor/pdfjs/build/pdf.min.mjs";
import {
  extensionRequest, fileTitle, native, openReaderUrl, pageFromUrl, pdfUrl, validPage
} from "./shared.js";

const { EventBus, PDFViewer, PDFLinkService } = await import("./vendor/pdfjs/web/pdf_viewer.mjs");
const $ = (id) => document.getElementById(id);
const vendor = new URL("./vendor/pdfjs/", import.meta.url);
pdfjs.GlobalWorkerOptions.workerSrc = new URL("build/pdf.worker.min.mjs", vendor).href;

const CHUNK = 512 * 1024;
const file = pdfUrl(new URL(location.href).searchParams.get("file"));
const bus = new EventBus();
const links = new PDFLinkService({ eventBus: bus, externalLinkTarget: 2 });
const viewer = new PDFViewer({
  container: $("viewer-container"),
  viewer: $("viewer"),
  eventBus: bus,
  linkService: links,
  annotationMode: pdfjs.AnnotationMode.ENABLE,
  imageResourcesPath: new URL("web/images/", vendor).href
});
links.setViewer(viewer);
let ready = false;
let readerTab;

function showStatus(text, error = false) {
  $("status").textContent = text;
  $("status").dataset.error = String(error);
  $("status").hidden = !text;
}

class LocalPdfTransport extends pdfjs.PDFDataRangeTransport {
  constructor({ size, revision }) {
    super(size, null);
    this.revision = revision;
    this.aborted = false;
  }

  requestDataRange(start, end) {
    this.loadRange(start, end).catch((error) => {
      showStatus(error.message, true);
      loadingTask?.destroy();
    });
  }

  async loadRange(start, end) {
    const bytes = new Uint8Array(end - start);
    for (let offset = start; offset < end && !this.aborted; offset += CHUNK) {
      const { data } = await native({
        action: "pdf_bytes", url: file.href, revision: this.revision, offset,
        count: Math.min(CHUNK, end - offset)
      });
      bytes.set(Uint8Array.fromBase64(data), offset - start);
    }
    if (!this.aborted) this.onDataRange(start, bytes);
  }

  abort() {
    this.aborted = true;
  }
}

let loadingTask;

function updatePageControls(page) {
  $("page").value = page;
  $("prev").disabled = page <= 1;
  $("next").disabled = page >= viewer.pagesCount;
}

function rememberPage(page) {
  updatePageControls(page);
  $("progress").textContent = `第 ${page} 页`;
  const url = openReaderUrl(file.href, page);
  if (location.href !== url) history.replaceState(null, "", url);
  extensionRequest("reader_page", { page }).then(() => {
    if (viewer.currentPageNumber === page) {
      $("progress").textContent = `已记住第 ${page} 页`;
    }
  }).catch((error) => showStatus(error.message, true));
}

bus.on("pagechanging", ({ pageNumber }) => {
  if (ready) rememberPage(pageNumber);
});

function goTo(page) {
  if (!ready) return;
  const number = validPage(page);
  if (number && number <= viewer.pagesCount) viewer.currentPageNumber = number;
  else updatePageControls(viewer.currentPageNumber);
}

$("ask-page").onclick = async () => {
  try {
    await chrome.sidePanel.open({ tabId: readerTab.id });
    const { windowId } = await chrome.tabs.get(readerTab.id);
    await chrome.storage.session.set({
      [`reading-seed:${windowId}`]: { url: file.href, page: viewer.currentPageNumber }
    });
  } catch (error) {
    showStatus(error.message, true);
  }
};

window.addEventListener("hashchange", () => goTo(pageFromUrl(location.href)));
chrome.storage.local.get({ theme: "system" }).then(({ theme }) => {
  document.documentElement.dataset.theme = theme;
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.theme) {
    document.documentElement.dataset.theme = changes.theme.newValue ?? "system";
  }
});

$("prev").onclick = () => goTo(viewer.currentPageNumber - 1);
$("next").onclick = () => goTo(viewer.currentPageNumber + 1);
$("page").onchange = () => goTo($("page").value);
$("page").onkeydown = (event) => {
  if (event.key === "Enter") {
    goTo(event.currentTarget.value);
    event.currentTarget.blur();
  }
};
$("scale").onchange = () => { viewer.currentScaleValue = $("scale").value; };
$("original").onclick = () => {
  if (!file) return;
  file.hash = "page=" + viewer.currentPageNumber;
  // Browsers allow the extension to create a new file tab. Extension documents cannot navigate to file URLs.
  chrome.tabs.create({ url: file.href });
};
async function start() {
  if (!file) throw new Error("请选择一份本地 PDF。");
  document.title = $("file-title").textContent = fileTitle(file.href);
  $("file-title").title = file.href;
  const [state, info, tab] = await Promise.all([
    extensionRequest("reader_state"), native({ action: "pdf_info", url: file.href }), chrome.tabs.getCurrent()
  ]);
  readerTab = tab;
  if (state.noteTitle) $("progress").title = `笔记 · ${state.noteTitle}`;

  loadingTask = pdfjs.getDocument({
    range: new LocalPdfTransport(info),
    rangeChunkSize: CHUNK,
    disableAutoFetch: true,
    disableStream: true,
    isEvalSupported: false,
    cMapUrl: new URL("cmaps/", vendor).href,
    cMapPacked: true,
    standardFontDataUrl: new URL("standard_fonts/", vendor).href,
    wasmUrl: new URL("wasm/", vendor).href
  });
  loadingTask.onPassword = () => {
    showStatus("这是受密码保护的 PDF。请从「原始 PDF」打开。", true);
    loadingTask.destroy();
  };
  const pdf = await loadingTask.promise;
  bus.on("pagesinit", () => {
    viewer.currentScaleValue = $("scale").value;
    viewer.currentPageNumber = Math.min(state.page, pdf.numPages);
    $("page-total").textContent = "/ " + pdf.numPages;
    $("page").max = pdf.numPages;
    $("page").disabled = $("scale").disabled = $("ask-page").disabled = false;
    ready = true;
    rememberPage(viewer.currentPageNumber);
  }, { once: true });
  links.setDocument(pdf);
  viewer.setDocument(pdf);
}

start().catch((error) => {
  if ($("status").hidden) showStatus(error.message, true);
});
