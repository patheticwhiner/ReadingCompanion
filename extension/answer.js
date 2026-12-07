import { MarkdownIt, cjkFriendly, katex } from "./vendor/markdown/markdown.mjs";

const markdown = new MarkdownIt({ html: false }).use(cjkFriendly).use(katex, {
  delimiters: "all",
  mathFence: true,
  trust: false,
  throwOnError: false,
  maxSize: 12,
  maxExpand: 500
});

markdown.validateLink = (url) => /^https?:\/\//i.test(url);
markdown.renderer.rules.image = (tokens, index) => markdown.utils.escapeHtml(tokens[index].content);
markdown.renderer.rules.link_open = (tokens, index, options, _env, renderer) => {
  tokens[index].attrSet("target", "_blank");
  tokens[index].attrSet("rel", "noopener noreferrer");
  return renderer.renderToken(tokens, index, options);
};

export function renderAnswer(element, text) {
  const template = document.createElement("template");
  template.innerHTML = markdown.render(text);
  element.replaceChildren(template.content);
}
