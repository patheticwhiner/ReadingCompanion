import {
  extensionRequest, hostName, isWeRead, native, notionPageId, openReaderUrl, pageFromUrl,
  pdfUrl, readingTab, sameSource, saveHandoff, sourceKey, sourceUrl
} from "./shared.js";

const $ = (id) => document.getElementById(id);
let tabs = [];
let pairs = [];
let captured;
let source;
let note;
let busy = false;
let windowId;
let manualSource;
let manualNote;
let pageEdited = false;
let chatKey;
let turns = [];
let activeRequest;
let contextEditor;
let commandIndex = 0;

const modes = {
  page: ["pdf-fields", "pages"],
  model: ["model-editor", "engine"],
  quote: ["extract", "excerpt"],
  theme: ["theme-editor", "theme"],
  tools: ["tools", null]
};

function showView(shelf) {
  closeCommands();
  showContext();
  $("reading").hidden = shelf;
  $("shelf").hidden = !shelf;
  $("show-reading").hidden = !shelf;
  $("show-shelf").hidden = shelf;
  updateHeader();
  if (shelf) $("shelf-search").focus();
}

function updateHeader() {
  const title = source ? (source.title || source.url).replace(/\.pdf$/i, "") : "阅读搭档";
  $("source").textContent = $("shelf").hidden ? title : "书架";
  $("source").title = $("shelf").hidden ? title : "";
}

function status(message, isError = false) {
  $("status").textContent = message;
  $("status").dataset.error = String(isError);
}

function addOption(select, value, label) {
  select.add(new Option(label, value));
}

function fillTabs(select, candidates, chosen) {
  select.replaceChildren();
  addOption(select, "", "请选择标签页");
  for (const tab of candidates) addOption(select, tab.id, tab.title || tab.url);
  select.value = chosen ? String(chosen.id) : "";
}

function renderPairs() {
  const query = $("shelf-search").value.trim().toLowerCase();
  const matches = pairs.filter((pair) => !query || [pair.title, pair.noteTitle].some(
    (text) => text?.toLowerCase().includes(query)
  ));
  $("shelf-empty").hidden = !!matches.length;
  $("shelf-empty").textContent = query ? "没有匹配的书。" : "书架还是空的。打开一本书后，可以把它加进来。";
  $("pin-current").hidden = !source || pairs.some((pair) => sameSource(pair.url, source.url));
  const list = document.createDocumentFragment();
  for (const pair of matches) {
    const row = document.createElement("li");
    const open = document.createElement("button");
    const title = document.createElement("strong");
    const info = document.createElement("span");
    const options = document.createElement("details");
    const summary = document.createElement("summary");
    const remove = document.createElement("button");
    open.className = "book";
    title.textContent = pair.title.replace(/\.pdf$/i, "");
    info.className = "muted";
    info.textContent = [pair.pdfPage ? `第 ${pair.pdfPage} 页` : null, pair.noteTitle].filter(Boolean).join(" · ");
    open.append(title, info);
    open.onclick = () => restorePair(pair).then(() => showView(false)).catch((error) => status(error.message, true));
    options.className = "book-options";
    summary.textContent = "⋯";
    summary.setAttribute("aria-label", `${title.textContent}的操作`);
    remove.textContent = "移出书架";
    remove.setAttribute("aria-label", `移除 ${title.textContent}`);
    remove.onclick = () => removePair(pair.id).catch((error) => status(error.message, true));
    options.append(summary, remove);
    row.append(open, options);
    list.append(row);
  }
  $("shelf-items").replaceChildren(list);
}

function selectedTab(id) {
  return tabs.find((tab) => String(tab.id) === $(id).value);
}

function localPair(reading, notion) {
  return pairs.find((pair) =>
    sameSource(pair.url, reading?.url) && notionPageId(pair.noteUrl) === notionPageId(notion?.url)
  );
}

function noteTarget() {
  if (note) return note.url;
  const matches = pairs.filter((pair) => sameSource(pair.url, source?.url));
  return matches.length === 1 ? matches[0].noteUrl : "";
}

function refreshInputs() {
  const previousSource = source;
  source = selectedTab("source-tab");
  note = selectedTab("notion-tab");
  const associated = localPair(source, note);
  updateHeader();
  $("pin-current").hidden = !source || pairs.some((pair) => sameSource(pair.url, source.url));
  if (contextEditor === "page" && !pdfUrl(source?.url)) showContext();
  $("adopt").hidden = !pdfUrl(source?.url) || source.reader;
  $("notion-command").disabled = !notionPageId(noteTarget());
  $("launch").disabled = $("handoff").disabled = busy || !source;
  $("save").disabled = !source || !note;

  if (source?.id !== previousSource?.id || (source && !sameSource(source.url, previousSource?.url))) {
    pageEdited = false;
    refreshExcerpt();
    $("output").hidden = true;
  }
  if (!pageEdited) {
    $("pages").value = pageFromUrl(source?.reader ? source.readerLocation : source?.url)
      ?? associated?.pdfPage ?? "";
  }
  loadConversation();
  refreshComposer();
}

function refreshExcerpt() {
  const selection = captured && sameSource(captured.url, source?.url) ? captured : null;
  $("excerpt").value = selection?.text ?? "";
  $("selection-hint").textContent = selection
    ? (selection.truncated ? "已收集前 50,000 字符" : "已收集选区")
    : "";
}

async function refreshTabs() {
  const windowTabs = await chrome.tabs.query({ windowId });
  tabs = windowTabs.map((tab) => ({ ...readingTab(tab), readerLocation: tab.url }));
  const active = tabs.find((tab) => tab.active);
  const split = active?.splitViewId >= 0
    ? tabs.filter((tab) => tab.splitViewId === active.splitViewId)
    : [];
  const sources = tabs.filter((tab) => sourceUrl(tab.url) && !notionPageId(tab.url));
  const notes = tabs.filter((tab) => notionPageId(tab.url));
  const read = sources.find((tab) => tab.id === manualSource)
    ?? sources.find((tab) => split.includes(tab)) ?? sources.find((tab) => tab.active)
    ?? (captured ? sources.find((tab) => sameSource(tab.url, captured.url)) : undefined)
    ?? (sources.length === 1 ? sources[0] : undefined);
  const savedForSource = pairs.filter((pair) => sameSource(pair.url, read?.url));
  const pairedNote = notes.find((tab) => tab.id === manualNote)
    ?? notes.find((tab) => split.includes(tab)) ?? notes.find((tab) => tab.active)
    ?? (savedForSource.length === 1 ? notes.find((tab) =>
      notionPageId(tab.url) === notionPageId(savedForSource[0].noteUrl)) : undefined)
    ?? (notes.length === 1 ? notes[0] : undefined);
  fillTabs($("source-tab"), sources, read);
  fillTabs($("notion-tab"), notes, pairedNote);
  refreshInputs();
}

async function syncPanel() {
  $("retry-sync").disabled = true;
  try {
    ({ pairs } = await extensionRequest("sync", { windowId }));
    $("connection").hidden = true;
    renderPairs();
    refreshInputs();
  } catch {
    $("connection").hidden = false;
  } finally {
    $("retry-sync").disabled = false;
  }
}

async function start() {
  const [browserWindow, session, preferences] = await Promise.all([
    chrome.windows.getCurrent(),
    chrome.storage.session.get("captured"),
    chrome.storage.local.get({ pairs: [], engine: "codex", theme: "system" })
  ]);
  windowId = browserWindow.id;
  pairs = preferences.pairs;
  $("engine").value = preferences.engine;
  applyTheme(preferences.theme);
  captured = session.captured;
  renderPairs();
  await refreshTabs();
  const seedKey = `reading-seed:${windowId}`;
  const seed = (await chrome.storage.session.get(seedKey))[seedKey];
  if (seed) await applySeed(seed);
  if (!source && !pairs.length) $("manual").open = true;
  if (captured) await chrome.action.setBadgeText({ text: "" });
  await syncPanel();
}

function parsePages() {
  const input = $("pages").value.trim();
  if (!input) return null;
  const range = input.match(/^(\d{1,6})(?:\s*[-–—~至]\s*(\d{1,6}))?$/);
  const first = Number(range?.[1]);
  const last = Number(range?.[2] ?? range?.[1]);
  if (!(first > 0 && last >= first && last - first < 30)) {
    throw new Error("请输入一页或连续的最多 30 页，例如 15 或 15–18。");
  }
  return { first, last };
}

async function savePair() {
  const response = await extensionRequest("save_pair", {
    readingId: source.id, noteId: note.id,
    page: pdfUrl(source.url) ? parsePages()?.first : null
  });
  pairs = response.pairs;
  renderPairs();
  status("已保存这组搭配。");
}

async function removePair(id) {
  ({ pairs } = await extensionRequest("remove_pair", { id }));
  renderPairs();
  status("已移除这组搭配。");
}

async function pinBook() {
  if (!source) return;
  const page = pdfUrl(source.url) ? pageFromUrl(source.readerLocation || source.url) : null;
  ({ pairs } = await extensionRequest("pin_book", { readingId: source.id, page }));
  renderPairs();
  status("已加入书架。");
}

async function adoptPdf() {
  const page = parsePages()?.first;
  const splitWithNote = source.splitViewId >= 0 && source.splitViewId === note?.splitViewId;
  if (note && (splitWithNote || localPair(source, note))) {
    await extensionRequest("save_pair", { readingId: source.id, noteId: note.id, page });
  } else if (page) {
    await extensionRequest("set_pdf_start", { readingId: source.id, page });
  }
  await chrome.tabs.update(source.id, { url: openReaderUrl(source.url, page), active: true });
}

async function restorePair(pair) {
  const file = pdfUrl(pair.url);
  const url = file ? openReaderUrl(pair.url, pair.pdfPage) : pair.url;
  const windowTabs = (await chrome.tabs.query({ windowId })).map(readingTab);
  if (!pair.noteUrl) {
    const open = windowTabs.find((tab) => sameSource(tab.url, pair.url));
    if (open) await chrome.tabs.update(open.id, { url, active: true });
    else await chrome.tabs.create({ windowId, url });
    return;
  }
  const openSource = windowTabs.find((tab) =>
    tab.splitViewId >= 0 && sameSource(tab.url, pair.url)
    && windowTabs.some((other) => other.id !== tab.id && other.splitViewId === tab.splitViewId
      && notionPageId(other.url) === notionPageId(pair.noteUrl))
  );
  if (openSource) {
    const properties = file && !openSource.reader ? { url, active: true } : { active: true };
    await chrome.tabs.update(openSource.id, properties);
  } else {
    const reading = await chrome.tabs.create({ windowId, url, active: false });
    if (typeof chrome.tabs.createSplit === "function") {
      try {
        await chrome.tabs.create({ windowId, url: pair.noteUrl, splitWithTabId: reading.id });
        return;
      } catch {
        status("浏览器未能创建分屏，正在打开两个标签。");
      }
    }
    await chrome.tabs.create({ windowId, url: pair.noteUrl, active: false });
    await chrome.tabs.update(reading.id, { active: true });
  }
}

async function handoff(engine) {
  const reading = source;
  const matches = pairs.filter((pair) => sameSource(pair.url, reading.url));
  const noteUrl = note?.url ?? (matches.length === 1 ? matches[0].noteUrl : "");
  const excerpt = $("excerpt").value.trim();
  const file = pdfUrl(reading.url);
  const pages = file ? parsePages() : null;
  if (!file && !excerpt) {
    throw new Error(isWeRead(reading.url) ? "先复制微信读书选区，然后粘贴到原文框。" : "请先收集选区或粘贴摘录。");
  }
  const result = await native({
    action: "create_context",
    url: reading.url, title: reading.title || reading.url, noteUrl,
    excerpt, question: $("question").value.trim(), pages, wholePdf: !!file && !pages, engine
  });
  status(await saveHandoff(result, $("output"), $("prompt"), engine), !!result.launchError);
  if (engine && !result.launchError) $("output").hidden = true;
}

function refreshComposer() {
  $("ask").disabled = !!activeRequest || !source || !$("question").value.trim();
  $("ask").hidden = !!activeRequest;
  $("stop").hidden = !activeRequest;
  const file = pdfUrl(source?.url);
  $("scope-chip").hidden = !source;
  $("scope-chip").textContent = file
    ? ($("pages").value.trim() ? `第 ${$("pages").value.trim()} 页` : "当前页")
    : ($("excerpt").value ? "已附摘录" : "附摘录");
  $("model-chip").textContent = $("engine").selectedOptions[0]?.textContent ?? "模型";
}

async function openCitation(page, url) {
  const matched = tabs.find((tab) => sameSource(tab.url, url));
  if (matched) {
    await chrome.tabs.update(matched.id, { url: openReaderUrl(url, page), active: true });
    return;
  }
  await chrome.tabs.create({ windowId, url: openReaderUrl(url, page) });
}

function actionButton(label, handler) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.onclick = () => handler().catch((error) => status(error.message, true));
  return button;
}

function renderConversation() {
  const container = $("conversation");
  const items = document.createDocumentFragment();
  const pending = activeRequest?.key === chatKey ? activeRequest.turn : null;
  for (const turn of pending ? [...turns, pending] : turns) {
    const article = document.createElement("article");
    article.className = "turn";
    const question = document.createElement("p");
    question.className = "question";
    question.textContent = turn.question;
    const answer = document.createElement("p");
    answer.className = "answer";
    answer.textContent = turn.answer || turn.progress;
    article.append(question, answer);
    if (turn.answer) {
      const actions = document.createElement("div");
      actions.className = "actions";
      actions.append(actionButton("复制为笔记", async () => {
        const attribution = turn.title ? `\n\n来源：${turn.title}` : "";
        await navigator.clipboard.writeText(`### ${turn.question}\n\n${turn.answer}${attribution}`);
        status("已复制为 Markdown 笔记。");
      }));
      const cited = new Set([...turn.answer.matchAll(/\[PDF 第\s*(\d+)\s*页\]/g)].map((item) => Number(item[1])));
      for (const page of turn.pages.filter((page) => cited.has(page))) {
        actions.append(actionButton(`第 ${page} 页 ↗`, () => openCitation(page, turn.url)));
      }
      article.append(actions);
    }
    items.append(article);
  }
  if (!source) {
    const empty = document.createElement("button");
    empty.className = "quiet empty";
    empty.type = "button";
    empty.textContent = "从书架打开一本书";
    empty.onclick = () => showView(true);
    items.append(empty);
  }
  container.replaceChildren(items);
  refreshComposer();
}

function loadConversation() {
  const key = source ? `reading-chat:${sourceKey(source.url)}` : undefined;
  if (key === chatKey && $("conversation").childNodes.length) return;
  if (key === chatKey && key) return;
  chatKey = key;
  turns = [];
  $("question").value = "";
  renderConversation();
  if (!key) return;
  chrome.storage.local.get({ [key]: [] }).then((saved) => {
    if (chatKey !== key) return;
    turns = saved[key];
    renderConversation();
  }).catch((error) => status(error.message, true));
}

function runReadingRequest(request, task) {
  return new Promise((resolve, reject) => {
    const port = chrome.runtime.connectNative(hostName);
    task.cancel = () => {
      task.turn.progress = "正在停止…";
      renderConversation();
      port.postMessage({ action: "cancel" });
    };
    port.onMessage.addListener((message) => {
      if (message.phase) {
        task.turn.progress = `正在等待 ${request.engine} 回答…`;
        renderConversation();
        return;
      }
      if (message.ok) resolve(message);
      else reject(new Error(message.error));
      port.disconnect();
    });
    port.onDisconnect.addListener(() => reject(new Error("本地阅读组件连接已断开。请检查扩展是否已重新加载。")));
    port.postMessage(request);
  });
}

async function askReading() {
  const reading = source;
  const key = chatKey;
  const question = $("question").value.trim();
  if (!reading || !key || !question || activeRequest) return;
  const excerpt = $("excerpt").value.trim();
  const file = pdfUrl(reading.url);
  const current = pageFromUrl(reading.readerLocation || reading.url) ?? localPair(reading, note)?.pdfPage ?? 1;
  const pages = file ? parsePages() ?? { first: current, last: current } : null;
  if (!file && !excerpt) {
    showContext("quote");
    throw new Error("请先附上要读的原文。");
  }
  const task = { key, turn: { question, progress: "正在准备选定的正文…" } };
  activeRequest = task;
  renderConversation();
  $("conversation").lastElementChild?.scrollIntoView({ block: "nearest" });
  status("");
  try {
    const saved = await chrome.storage.local.get({ [key]: [] });
    const result = await runReadingRequest({
      action: "ask_reading", engine: $("engine").value, url: reading.url,
      title: reading.title || reading.url, excerpt, question, pages, history: saved[key].slice(-4)
    }, task);
    const turn = { question, answer: result.answer, pages: result.pages, url: reading.url, title: reading.title };
    await navigator.locks.request(key, async () => {
      const latest = await chrome.storage.local.get({ [key]: [] });
      const next = [...latest[key], turn].slice(-20);
      await chrome.storage.local.set({ [key]: next });
      if (chatKey === key) {
        turns = next;
        if ($("question").value.trim() === question) $("question").value = "";
      }
    });
    status(result.notice || "");
  } finally {
    activeRequest = undefined;
    renderConversation();
  }
}

async function applySeed(seed) {
  const reading = tabs.find((tab) => sameSource(tab.url, seed.url));
  if (reading) {
    manualSource = reading.id;
    await refreshTabs();
  }
  if (!sameSource(source?.url, seed.url)) return;
  showView(false);
  $("pages").value = seed.page;
  pageEdited = false;
  $("question").focus();
  await chrome.storage.session.remove(`reading-seed:${windowId}`);
}

function showContext(kind, focus = true) {
  contextEditor = kind;
  $("context-editor").hidden = !kind;
  for (const [mode, [container]] of Object.entries(modes)) $(container).hidden = mode !== kind;
  if (kind && focus && modes[kind][1]) $(modes[kind][1]).focus();
}

function toggleContext(kind) {
  closeCommands();
  showContext(contextEditor === kind ? undefined : kind);
}

function applyTheme(value) {
  const theme = ["light", "dark"].includes(value) ? value : "system";
  $("theme").value = theme;
  document.documentElement.dataset.theme = theme;
}

function commands() {
  return [
    ["shelf", "书架", () => showView(true)],
    ["page", "页码", () => showContext("page"), !!pdfUrl(source?.url)],
    ["model", "模型", () => showContext("model")],
    ["quote", "摘录", () => showContext("quote"), !!source],
    ["pin", "加入书架", pinBook, !!source && !pairs.some((pair) => sameSource(pair.url, source.url))],
    ["theme", "外观", () => showContext("theme")],
    ["tools", "其他工具", () => showContext("tools"), !!source || !!note]
  ].filter((item) => item[3] !== false);
}

function closeCommands() {
  $("command-menu").hidden = true;
  $("open-commands").setAttribute("aria-expanded", "false");
}

function inputCommand() {
  return $("question").value.match(/^\/([^\s/]*)$/u);
}

function runCommand(command) {
  if (inputCommand()) $("question").value = "";
  closeCommands();
  refreshComposer();
  Promise.resolve().then(command[2]).catch((error) => status(error.message, true));
}

function commandOptions() {
  return [...$("command-menu").querySelectorAll("button")];
}

function selectCommand(index) {
  const buttons = commandOptions();
  if (!buttons.length) return;
  commandIndex = (index + buttons.length) % buttons.length;
  buttons.forEach((button, i) => button.setAttribute("aria-selected", String(i === commandIndex)));
  buttons[commandIndex].scrollIntoView({ block: "nearest" });
}

function showCommands(query = "") {
  showContext();
  const entries = commands().filter(([key, label]) =>
    key.startsWith(query.toLowerCase()) || label.includes(query) || (key === "theme" && query === "主题")
  );
  $("command-menu").replaceChildren(...entries.map((entry) => {
    const [key, label] = entry;
    const button = document.createElement("button");
    const shortcut = document.createElement("kbd");
    button.type = "button";
    button.setAttribute("role", "option");
    button.textContent = label;
    shortcut.textContent = "/" + key;
    button.append(shortcut);
    button.onclick = () => runCommand(entry);
    return button;
  }));
  $("command-menu").hidden = !entries.length;
  $("open-commands").setAttribute("aria-expanded", String(!!entries.length));
  selectCommand(0);
}

function finishContext() {
  showContext();
  refreshComposer();
  $("question").focus();
}

function confirmPages() {
  try {
    parsePages();
    finishContext();
  } catch (error) {
    status(error.message, true);
  }
}

$("show-reading").onclick = () => { showView(false); $("question").focus(); };
$("show-shelf").onclick = () => showView(true);
$("shelf-search").addEventListener("input", renderPairs);
$("shelf-search").addEventListener("keydown", (event) => {
  if (event.isComposing || event.keyCode === 229) return;
  const first = $("shelf-items").querySelector(".book");
  if (!first) return;
  if (event.key === "Enter") {
    event.preventDefault();
    first.click();
  } else if (event.key === "ArrowDown") {
    event.preventDefault();
    first.focus();
  }
});
$("pin-current").onclick = () => pinBook().catch((error) => status(error.message, true));
$("open-commands").onclick = () => {
  if ($("command-menu").hidden) {
    showCommands();
    $("question").focus();
  } else {
    closeCommands();
  }
};
$("model-chip").onclick = () => toggleContext("model");
$("scope-chip").onclick = () => toggleContext(pdfUrl(source?.url) ? "page" : "quote");
$("apply-pages").onclick = confirmPages;
$("apply-excerpt").onclick = finishContext;
$("pages").addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || event.isComposing) return;
  event.preventDefault();
  confirmPages();
});
$("excerpt").addEventListener("input", refreshComposer);
$("question").addEventListener("input", () => {
  const match = inputCommand();
  if (match) showCommands(match[1]);
  else closeCommands();
  refreshComposer();
});
$("question").addEventListener("keydown", (event) => {
  if (event.isComposing || event.keyCode === 229) return;
  if (!$("command-menu").hidden && ["ArrowDown", "ArrowUp"].includes(event.key)) {
    event.preventDefault();
    selectCommand(commandIndex + (event.key === "ArrowDown" ? 1 : -1));
  } else if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    if (!$("command-menu").hidden) commandOptions()[commandIndex]?.click();
    else $("composer").requestSubmit();
  }
});
document.addEventListener("keydown", (event) => {
  if (event.isComposing || event.keyCode === 229) return;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    showView(true);
  } else if (event.key === "Escape") {
    if (!$("command-menu").hidden || contextEditor) {
      if (!$("command-menu").hidden && inputCommand()) $("question").value = "";
      closeCommands();
      finishContext();
    } else if (!$("shelf").hidden) {
      showView(false);
      $("question").focus();
    }
  }
});
$("composer").onsubmit = (event) => {
  event.preventDefault();
  if (!$("command-menu").hidden) commandOptions()[commandIndex]?.click();
  else askReading().catch((error) => status(error.message, true));
};
$("stop").onclick = () => activeRequest?.cancel?.();
if (!document.documentElement.dataset.theme) {
  applyTheme("system");
}

function onClick(id, handler) {
  $(id).addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    const button = $(id);
    button.disabled = true;
    status(["launch", "handoff"].includes(id) ? "正在准备阅读正文…" : "");
    try {
      await handler();
    } catch (error) {
      status(error.message, true);
    } finally {
      busy = false;
      button.disabled = false;
      refreshInputs();
    }
  });
}

$("source-tab").addEventListener("change", () => {
  manualSource = selectedTab("source-tab")?.id;
  refreshInputs();
});
$("notion-tab").addEventListener("change", () => {
  manualNote = selectedTab("notion-tab")?.id;
  refreshInputs();
});
$("pages").addEventListener("input", () => { pageEdited = true; });
$("retry-sync").addEventListener("click", syncPanel);
$("engine").addEventListener("change", () => {
  chrome.storage.local.set({ engine: $("engine").value });
  finishContext();
});
$("theme").addEventListener("change", () => {
  const theme = $("theme").value;
  applyTheme(theme);
  chrome.storage.local.set({ theme });
  finishContext();
});
onClick("save", savePair);
onClick("adopt", adoptPdf);
onClick("handoff", () => handoff());
onClick("launch", () => handoff($("engine").value));
onClick("notion-command", async () => {
  await navigator.clipboard.writeText(`ntn pages get ${notionPageId(noteTarget())}`);
  status("已复制 ntn 命令。");
});

function observeTabs(changedWindowId) {
  if (windowId === changedWindowId) refreshTabs().catch((error) => status(error.message, true));
}

chrome.tabs.onActivated.addListener((event) => {
  if (windowId !== event.windowId) return;
  manualSource = manualNote = undefined;
  observeTabs(event.windowId);
});
chrome.tabs.onUpdated.addListener((_id, change, tab) => {
  if (change.url || change.title || change.splitViewId !== undefined) observeTabs(tab.windowId);
});
chrome.tabs.onRemoved.addListener((_id, event) => observeTabs(event.windowId));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.pairs) {
    pairs = changes.pairs.newValue ?? [];
    renderPairs();
    refreshInputs();
  }
  if (area === "local" && changes.engine) {
    $("engine").value = changes.engine.newValue ?? "codex";
    refreshComposer();
  }
  if (area === "local" && changes.theme) applyTheme(changes.theme.newValue);
  if (area === "session" && changes[`reading-seed:${windowId}`]?.newValue) {
    applySeed(changes[`reading-seed:${windowId}`].newValue);
  }
  if (area === "session" && changes.captured) {
    captured = changes.captured.newValue;
    if (captured && sameSource(captured.url, source?.url)) refreshExcerpt();
    observeTabs(windowId);
    chrome.action.setBadgeText({ text: "" });
  }
});
start().catch((error) => status(error.message, true));
