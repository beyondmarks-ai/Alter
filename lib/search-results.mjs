export function isSearchSource(source) {
  if (!source || typeof source.url !== "string" || source.url.length > 2048 || /[\x00-\x20]/.test(source.url)
    || typeof source.title !== "string" || !source.title.trim() || source.title.length > 200 || /[\x00-\x1f]/.test(source.title)
    || (source.cited !== undefined && typeof source.cited !== "boolean")) return false;
  try {
    const url = new URL(source.url);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password;
  } catch { return false; }
}

export function searchResults(data, anthropic = false) {
  const sources = [];
  const sourceNumber = citation => {
    const source = { url: citation.url, title: String(citation.title || "Web source").replace(/[\x00-\x1f]/g, " ").slice(0, 200) };
    if (!isSearchSource(source)) return 0;
    const existing = sources.findIndex(item => item.url === source.url);
    if (existing >= 0) return existing + 1;
    if (sources.length >= 20) return 0;
    sources.push(source);
    return sources.length;
  };
  const link = number => ` [${number}](<${sources[number - 1].url.replaceAll("<", "%3C").replaceAll(">", "%3E")}>)`;
  const items = anthropic ? data?.content || [] : data?.output || [];
  const searched = anthropic ? items.some(item => item.type === "web_search_tool_result" && Array.isArray(item.content))
    : items.some(item => item.type === "web_search_call" && item.status === "completed");
  const searchFailed = anthropic ? items.some(item => item.type === "web_search_tool_result" && item.content?.type === "web_search_tool_result_error")
    : items.some(item => item.type === "web_search_call" && item.status === "failed");
  const blocks = anthropic ? items.filter(item => item.type === "text") : items.filter(item => item.type === "message").flatMap(item => item.content || []);
  const content = blocks.filter(block => ["text", "output_text", "refusal"].includes(block.type)).map(block => {
    let text = block.text || block.refusal || "";
    if (anthropic) {
      const numbers = [...new Set((block.citations || []).filter(citation => citation.type === "web_search_result_location").map(sourceNumber).filter(Boolean))];
      return text + numbers.map(link).join("");
    }
    // Native Azure citation positions count Unicode characters, not UTF-16 units.
    const offsets = [0];
    for (const character of text) offsets.push(offsets.at(-1) + character.length);
    const ranges = new Map();
    for (const citation of (block.annotations || []).filter(item => item.type === "url_citation")) {
      const number = sourceNumber(citation);
      if (!number) continue;
      const start = offsets[citation.start_index];
      const end = offsets[citation.end_index];
      const key = `${citation.start_index}:${citation.end_index}`;
      if (!ranges.has(key)) ranges.set(key, { start, end, numbers: new Set() });
      ranges.get(key).numbers.add(number);
    }
    // Group shared ranges and edit backwards without deleting the cited prose.
    let nextStart = text.length;
    for (const { start, end, numbers } of [...ranges.values()].sort((a, b) => b.end - a.end)) {
      const links = [...numbers].map(link).join("");
      if (Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end >= start && end <= nextStart) {
        let citedText = text.slice(start, end);
        const marker = citedText.match(/\uE200[^\uE201]*\uE201/);
        if (marker) citedText = citedText.replace(marker[0], links).replace(/\uE200[^\uE201]*\uE201/g, "");
        else if (/^\s*\(?\[[^\]]+\]\([^\n]+\)\)?\s*$/.test(citedText) && [...numbers].some(number => citedText.includes(sources[number - 1].url))) citedText = links;
        else citedText += links;
        text = text.slice(0, start) + citedText + text.slice(end);
        nextStart = start;
      } else text += links;
    }
    return text.replace(/\uE200[^\uE201]*\uE201/g, "");
  }).join("");
  const consulted = anthropic
    ? items.filter(item => item.type === "web_search_tool_result" && Array.isArray(item.content)).flatMap(item => item.content)
    : items.filter(item => item.type === "web_search_call" && item.status === "completed").flatMap(item => [...(item.action?.sources || []), ...(item.action?.url ? [{ url: item.action.url }] : [])]);
  for (const item of consulted) {
    if (sources.some(source => source.url === item.url) || sources.length >= 20) continue;
    let hostname;
    try { hostname = new URL(item.url).hostname.replace(/^www\./, ""); } catch { continue; }
    const source = { url: item.url, title: String(item.title || hostname).replace(/[\x00-\x1f]/g, " ").slice(0, 200), cited: false };
    if (isSearchSource(source)) sources.push(source);
  }
  return { content, sources, searched, searchFailed };
}
