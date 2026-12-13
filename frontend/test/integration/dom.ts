import html from "../../index.html?raw";

/** Loads the real app markup into the jsdom document. */
export function loadAppDom(): void {
  const main = html.match(/<main[\s\S]*<\/main>/i)?.[0] ?? "";
  document.body.innerHTML = main;
}
