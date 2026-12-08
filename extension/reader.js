import * as pdfjs from "./vendor/pdfjs/build/pdf.min.mjs";
import {
  extensionRequest, fileTitle, native, notionPageId, openReaderUrl, pageFromUrl, pdfUrl, validPage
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
let noteTabId;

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

async function openReadingPanel(seed) {
  try {
    if (noteTabId != null) chrome.sidePanel.open({ tabId: noteTabId }).catch(() => {});
    await chrome.sidePanel.open({ tabId: readerTab.id });
    const { windowId } = await chrome.tabs.get(readerTab.id);
    await chrome.storage.session.set({
      [`reading-seed:${windowId}`]: { tabId: readerTab.id, url: file.href, ...seed }
    });
  } catch (error) {
    showStatus(error.message, true);
  }
}

chrome.tabs.onUpdated.addListener((_tabId, change, tab) => {
  if (!readerTab || tab.windowId !== readerTab.windowId
      || (change.splitViewId === undefined && !change.url)) return;
  chrome.tabs.query({ windowId: tab.windowId }).then((tabs) => {
    const current = tabs.find((item) => item.id === readerTab.id);
    noteTabId = current?.splitViewId >= 0
      ? tabs.find((item) => item.splitViewId === current.splitViewId && notionPageId(item.url))?.id
      : undefined;
  }).catch(() => {});
});

$("ask-page").onclick = () => openReadingPanel({ page: viewer.currentPageNumber });

function selectedPassage() {
  const selection = window.getSelection();
  if (!ready || !selection?.rangeCount || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  const pageOf = (node) => {
    const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    const page = element?.closest(".textLayer")?.closest(".page");
    return page && $("viewer").contains(page) ? validPage(page.dataset.pageNumber) : null;
  };
  const page = pageOf(range.startContainer);
  const lastPage = pageOf(range.endContainer);
  const text = selection.toString().trim();
  return page && lastPage && text ? { page, lastPage, text } : null;
}

document.addEventListener("selectionchange", () => {
  const selection = selectedPassage();
  $("ask-selection").disabled = $("copy-selection").disabled = !selection;
});
for (const id of ["ask-selection", "copy-selection"]) {
  $(id).addEventListener("mousedown", (event) => event.preventDefault());
}
$("ask-selection").onclick = () => {
  const selection = selectedPassage();
  if (!selection) return;
  const { page, lastPage, text } = selection;
  return openReadingPanel({ page, lastPage, excerpt: text.slice(0, 50_000), truncated: text.length > 50_000 });
};
$("copy-selection").onclick = async () => {
  const selection = selectedPassage();
  if (!selection) return;
  const { page, lastPage, text } = selection;
  const pages = page === lastPage ? page : `${page}–${lastPage}`;
  try {
    await navigator.clipboard.writeText(`${text}\n\n来源：${fileTitle(file.href)}，第 ${pages} 页`);
    showStatus("已复制摘录、书名和页码。");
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
  noteTabId = state.noteTabId;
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
