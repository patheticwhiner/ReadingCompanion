export const hostName = "local.reading_companion";

export function sourceUrl(value) {
  try {
    const url = new URL(value);
    if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) {
      return url;
    }
    if (url.protocol === "file:" && !url.host && /\.pdf$/i.test(decodeURIComponent(url.pathname))) {
      return url;
    }
  } catch {
    // A browser-internal tab or malformed URL is not a reading source.
  }
  return null;
}

export function pdfUrl(value) {
  const url = sourceUrl(value);
  return url?.protocol === "file:" ? url : null;
}

export function readerUrl(value) {
  try {
    const url = new URL(value);
    const reader = new URL(chrome.runtime.getURL("reader.html"));
    if (url.protocol === reader.protocol && url.host === reader.host && url.pathname === reader.pathname) {
      return pdfUrl(url.searchParams.get("file"));
    }
  } catch {
    // Other tabs are not managed PDF readers.
  }
  return null;
}

export function readingTab(tab) {
  if (!tab) return tab;
  const url = tab.url || tab.pendingUrl;
  const original = readerUrl(url);
  if (!original) return { ...tab, url };
  return { ...tab, url: original.href, reader: true };
}

export function openReaderUrl(value, page) {
  const url = new URL(chrome.runtime.getURL("reader.html"));
  const file = pdfUrl(value);
  file.hash = "";
  url.searchParams.set("file", file.href);
  if (page) url.hash = "page=" + page;
  return url.href;
}

const compactId = /^(?:[a-f\d]{32}|[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/i;

export function notionPageId(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !/(^|\.)(notion\.so|notion\.site|notion\.com)$/i.test(url.hostname)) {
    return null;
  }
  const path = url.pathname.replace(/\/$/, "");
  const query = url.searchParams.get("p");
  const id = compactId.test(query ?? "") ? query
    : path.match(/([\da-f]{32}|[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/i)?.[1];
  return id?.replaceAll("-", "").toLowerCase().replace(
    /^(........)(....)(....)(....)(............)$/, "$1-$2-$3-$4-$5"
  ) ?? null;
}

export function isWeRead(value) {
  const url = sourceUrl(value);
  return url?.origin === "https://weread.qq.com" && url.pathname.startsWith("/web/reader/");
}

export function isReadingMaterial(value) {
  const url = sourceUrl(value);
  return isWeRead(value) || Boolean(url && /\.pdf$/i.test(url.pathname));
}

export function sourceKey(value) {
  const url = sourceUrl(value);
  if (!url) return null;
  if (url.protocol === "file:") return "file:" + decodeURIComponent(url.pathname);
  if (isWeRead(url.href)) {
    const book = url.pathname.split("/")[3].match(/^[a-z\d]+?(?=k[a-f\d]{8,}$)/i)?.[0];
    return url.origin + "/web/reader/" + (book ?? url.pathname.split("/")[3]);
  }
  url.hash = "";
  return url.href;
}

export function sameSource(first, second) {
  const key = sourceKey(first);
  return key !== null && key === sourceKey(second);
}

export function pairKey(reading, note) {
  return JSON.stringify([sourceKey(reading), notionPageId(note)]);
}

export function validPage(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 && number < 1_000_000 ? number : null;
}

export function pageFromUrl(value) {
  try {
    return validPage(new URLSearchParams(new URL(value).hash.slice(1)).get("page"));
  } catch {
    return null;
  }
}

export function fileTitle(value) {
  return decodeURIComponent(pdfUrl(value).pathname.split("/").at(-1));
}

export async function native(request) {
  let result;
  try {
    result = await chrome.runtime.sendNativeMessage(hostName, request);
  } catch {
    throw new Error("未连接阅读搭档本地组件，请检查安装。");
  }
  if (!result.ok) throw new Error(result.error);
  return result;
}

export async function extensionRequest(action, fields = {}) {
  let result;
  try {
    result = await chrome.runtime.sendMessage({ action, ...fields });
  } catch {
    throw new Error("阅读搭档后台尚未连接。请在扩展管理页重新加载阅读搭档。");
  }
  if (!result?.ok) throw new Error(result?.error || "无法读取阅读搭档的状态。");
  return result;
}

export async function saveHandoff(result, output, prompt, engine) {
  prompt.value = result.prompt;
  output.hidden = false;
  if (engine && !result.launchError) {
    const names = { codex: "Codex", claude: "Claude Code", agy: "agy" };
    return `已启动 ${names[engine]}。${result.notice}`;
  }
  let copied;
  try {
    await navigator.clipboard.writeText(result.prompt);
    copied = "已复制 AI 指令。";
  } catch {
    copied = "可从下方复制 AI 指令。";
  }
  return `${result.launchError || ""}${copied}${result.notice}`;
}
