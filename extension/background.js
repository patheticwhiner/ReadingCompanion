import {
  fileTitle, isWeRead, notionPageId, pageFromUrl, pairKey, pdfUrl, readerUrl,
  readingTab, sameSource, sourceUrl, validPage
} from "./shared.js";

const menuId = "capture-reading-selection";
const defaults = { pairs: [], pdfPositions: {}, ignoredPairs: [] };
let pending = Promise.resolve();

function changeState(task) {
  const operation = pending.then(async () => {
    const state = await chrome.storage.local.get(defaults);
    const update = await task(state);
    if (update) await chrome.storage.local.set(update);
    return { ...state, ...update };
  });
  pending = operation.catch(() => {});
  return operation;
}

function applyPair(state, reading, note, options = {}) {
  const key = pairKey(reading.url, note?.url);
  if (!options.explicit && state.ignoredPairs.includes(key)) return;
  let index = state.pairs.findIndex((pair) => pairKey(pair.url, pair.noteUrl) === key);
  if (index < 0 && note) {
    index = state.pairs.findIndex((pair) => !pair.noteUrl && sameSource(pair.url, reading.url));
  }
  const old = state.pairs[index];
  const fileKey = pdfUrl(reading.url)?.pathname;
  const initialPage = fileKey && (reading.reader
    ? state.pdfPositions[fileKey]
    : pageFromUrl(reading.url) ?? state.pdfPositions[fileKey]);
  const pair = {
    id: old?.id ?? crypto.randomUUID(),
    url: reading.url,
    title: fileKey ? fileTitle(reading.url) : reading.title || reading.url,
    noteUrl: note?.url ?? "",
    noteTitle: note ? note.title || "Notion" : "",
    pdfPage: options.page ?? old?.pdfPage ?? initialPage ?? undefined
  };
  if (old) {
    if (JSON.stringify(old) === JSON.stringify(pair) && !options.explicit) return;
    state.pairs.splice(index, 1, pair);
  } else {
    state.pairs.unshift(pair);
  }
  if (options.explicit) state.ignoredPairs = state.ignoredPairs.filter((item) => item !== key);
}

function splitTabs(tab, tabs) {
  return tab?.splitViewId >= 0 ? tabs.filter((item) => item.splitViewId === tab.splitViewId) : [];
}

function recognizable(tab) {
  return pdfUrl(tab.url) || isWeRead(tab.url);
}

async function syncWindow(windowId) {
  const tabs = (await chrome.tabs.query({ windowId })).map(readingTab);
  return changeState((state) => {
    const previous = JSON.stringify(state.pairs);
    for (const note of tabs.filter((tab) => notionPageId(tab.url))) {
      const reading = splitTabs(note, tabs).find((tab) => recognizable(tab));
      if (reading) applyPair(state, reading, note);
    }
    for (const book of state.pairs.filter((pair) => !pair.noteUrl && isWeRead(pair.url))) {
      const reading = tabs.find((tab) => tab.active && sameSource(tab.url, book.url));
      if (reading) applyPair(state, reading);
    }
    if (JSON.stringify(state.pairs) !== previous) return { pairs: state.pairs };
  });
}

async function currentReader(tab) {
  const file = readerUrl(tab?.url);
  if (!file) throw new Error("当前标签页不是阅读搭档的 PDF 阅读器。");
  const tabs = (await chrome.tabs.query({ windowId: tab.windowId })).map(readingTab);
  const note = splitTabs(tab, tabs).find((item) => notionPageId(item.url));
  return { file, note };
}

function findReaderPair(state, file, note) {
  const candidates = state.pairs.filter((item) => sameSource(item.url, file.href));
  return note
    ? candidates.find((item) => notionPageId(item.noteUrl) === notionPageId(note.url))
    : candidates.length === 1 ? candidates[0] : undefined;
}

async function readerState(tab) {
  const { file, note } = await currentReader(tab);
  const state = await syncWindow(tab.windowId);
  const pair = findReaderPair(state, file, note);
  return {
    page: pageFromUrl(tab.url) ?? pair?.pdfPage ?? state.pdfPositions[file.pathname] ?? 1,
    noteUrl: note?.url ?? pair?.noteUrl ?? "",
    noteTitle: note?.title ?? pair?.noteTitle ?? ""
  };
}

async function recordPage(tab, page) {
  await changeState(async (current) => {
    const { file, note } = await currentReader(tab);
    const pair = findReaderPair(current, file, note);
    if (pair) pair.pdfPage = page;
    current.pdfPositions[file.pathname] = page;
    return { pairs: current.pairs, pdfPositions: current.pdfPositions };
  });
  return { page };
}

function observeWindow(windowId) {
  syncWindow(windowId).catch((error) => console.warn("Reading split:", error.message));
}

chrome.tabs.onUpdated.addListener((_id, change, tab) => {
  if (change.splitViewId !== undefined || ((tab.splitViewId >= 0 || isWeRead(tab.url)) && (change.url || change.title))) {
    observeWindow(tab.windowId);
  }
});

chrome.tabs.onActivated.addListener(({ windowId }) => observeWindow(windowId));

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({
    id: menuId,
    title: "阅读搭档：收集选中文字",
    contexts: ["selection"]
  });
  const windows = await chrome.windows.getAll({ windowTypes: ["normal"] });
  for (const window of windows) observeWindow(window.id);
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== menuId || !info.selectionText?.trim()) return;
  const reading = readingTab(tab);
  const url = sourceUrl(reading?.url ?? info.pageUrl);
  if (!url) return;
  await chrome.storage.session.set({
    captured: {
      url: url.href,
      text: info.selectionText.slice(0, 50000),
      truncated: info.selectionText.length > 50000
    }
  });
  await chrome.action.setBadgeBackgroundColor({ color: "#28594c" });
  await chrome.action.setBadgeText({ text: "1" });
});

async function route(request, sender) {
  switch (request.action) {
    case "sync":
      return { pairs: (await syncWindow(request.windowId)).pairs };
    case "pin_book": {
      const reading = await chrome.tabs.get(request.readingId).then(readingTab);
      if (!sourceUrl(reading.url)) throw new Error("请先选择要加入书架的阅读页。");
      const state = await changeState((current) => {
        if (current.pairs.some((pair) => sameSource(pair.url, reading.url))) return;
        applyPair(current, reading, undefined, { explicit: true, page: validPage(request.page) });
        return { pairs: current.pairs, ignoredPairs: current.ignoredPairs };
      });
      return { pairs: state.pairs };
    }
    case "save_pair": {
      const [reading, note] = await Promise.all([
        chrome.tabs.get(request.readingId).then(readingTab),
        chrome.tabs.get(request.noteId).then(readingTab)
      ]);
      if (!sourceUrl(reading.url) || !notionPageId(note.url)) throw new Error("请选择阅读页和 Notion 笔记。");
      const state = await changeState((current) => {
        applyPair(current, reading, note, { explicit: true, page: validPage(request.page) });
        return { pairs: current.pairs, ignoredPairs: current.ignoredPairs };
      });
      return { pairs: state.pairs, id: state.pairs.find((pair) =>
        pairKey(pair.url, pair.noteUrl) === pairKey(reading.url, note.url))?.id };
    }
    case "remove_pair": {
      const state = await changeState((current) => {
        const pair = current.pairs.find((item) => item.id === request.id);
        if (!pair) return;
        return {
          pairs: current.pairs.filter((item) => item !== pair),
          ignoredPairs: [...new Set([...current.ignoredPairs, pairKey(pair.url, pair.noteUrl)])]
        };
      });
      return { pairs: state.pairs };
    }
    case "set_pdf_start": {
      const tab = await chrome.tabs.get(request.readingId).then(readingTab);
      const file = pdfUrl(tab.url);
      const page = validPage(request.page);
      if (!file || !page) throw new Error("PDF 或页码无效。");
      await changeState((state) => ({
        pdfPositions: { ...state.pdfPositions, [file.pathname]: page }
      }));
      return {};
    }
    case "reader_state":
      return readerState(sender.tab);
    case "reader_page": {
      const page = validPage(request.page);
      if (!page) throw new Error("页码无效。");
      return recordPage(sender.tab, page);
    }
    default:
      throw new Error("未知的阅读请求。");
  }
}

chrome.runtime.onMessage.addListener((request, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return false;
  route(request, sender).then(
    (result) => reply({ ok: true, ...result }),
    (error) => reply({ ok: false, error: error.message })
  );
  return true;
});

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch((error) => {
  console.warn("Reading side panel:", error.message);
});
