"use client";

import { Children, isValidElement, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import DOMPurify from "dompurify";
import Icon from "./icon";

let renderer: Promise<typeof import("mermaid")["default"]> | undefined;
function loadRenderer() {
  return renderer ||= import("mermaid").then(({ default: mermaid }) => {
    mermaid.initialize({
      startOnLoad: false, securityLevel: "strict", suppressErrorRendering: true, htmlLabels: false,
      theme: "base", maxTextSize: 20_000, maxEdges: 150,
      flowchart: { curve: "basis", useMaxWidth: true, padding: 20, nodeSpacing: 28, rankSpacing: 40 },
      themeVariables: { fontFamily: "Arial, Helvetica, sans-serif", fontSize: "15px", primaryColor: "#1c2b3e", primaryTextColor: "#eef5ff", primaryBorderColor: "#547596", lineColor: "#8faacb", secondaryColor: "#20352f", tertiaryColor: "#2b2740", background: "#111822", mainBkg: "#1c2b3e", textColor: "#eef5ff", nodeBorder: "#547596", edgeLabelBackground: "#151e29", clusterBkg: "#151f2d", clusterBorder: "#34465e", actorBkg: "#1c2b3e", actorTextColor: "#eef5ff", actorBorder: "#547596", signalColor: "#8faacb", signalTextColor: "#c2d2e7", noteBkgColor: "#20352f", noteTextColor: "#d3efe5", noteBorderColor: "#54816f" },
    });
    return mermaid;
  });
}

function Diagram({ source }: { source: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [svg, setSvg] = useState("");
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [naturalWidth, setNaturalWidth] = useState(800);
  const [fitted, setFitted] = useState(false);
  const [canPan, setCanPan] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const canvas = useRef<HTMLDivElement>(null);
  const viewer = useRef<HTMLDialogElement>(null);
  const title = source.match(/^\s*accTitle:\s*(.+)$/m)?.[1].replace(/^["']|["']$/g, "") || "How it connects";
  const description = source.match(/^\s*accDescr:\s*(.+)$/m)?.[1].replace(/^["']|["']$/g, "");
  useEffect(() => {
    const area = canvas.current;
    if (!svg || !area) return;
    const observer = new ResizeObserver(() => {
      area.scrollLeft = (area.scrollWidth - area.clientWidth) / 2;
      setCanPan(area.scrollWidth > area.clientWidth + 1);
    });
    observer.observe(area);
    if (area.firstElementChild) observer.observe(area.firstElementChild);
    return () => observer.disconnect();
  }, [svg, expanded]);
  useEffect(() => {
    if (expanded) viewer.current?.showModal();
    else viewer.current?.close();
  }, [expanded]);
  useEffect(() => {
    let cancelled = false;
    setSvg("");
    setFailed(false);
    async function render() {
      try {
        if (source.length > 20_000 || !/^(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|pie|mindmap|timeline|gantt|quadrantChart)\b/.test(source)
          || /%%\{|https?:\/\/|data:|javascript:|\bclick\s|\b(?:img|icon)\s*:|\burl\s*\(|@import/i.test(source)) throw new Error("Unsupported diagram content");
        const mermaid = await loadRenderer();
        const output = await mermaid.render(`alter-diagram-${id}`, source);
        const safe = DOMPurify.sanitize(output.svg, { USE_PROFILES: { svg: true, svgFilters: true }, FORBID_TAGS: ["foreignObject", "image", "script"] });
        const document = new DOMParser().parseFromString(safe, "image/svg+xml");
        const root = document.documentElement;
        root.style.backgroundColor = "transparent";
        root.style.maxWidth = "none";
        root.querySelectorAll<SVGElement>(".node [style]").forEach(node => {
          for (const property of ["fill", "stroke", "stroke-width", "color"]) node.style.removeProperty(property);
        });
        root.querySelectorAll(".node rect, rect.actor").forEach(node => { node.setAttribute("rx", "14"); node.setAttribute("ry", "14"); });
        const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
        const prefix = `#${root.id}`;
        style.textContent = [
          [".node rect, .node polygon, .node circle, .node ellipse, .node path", "fill:#1c2b3e!important;stroke:#6284ab!important;stroke-width:1.25px!important;filter:drop-shadow(0 4px 6px #0003)!important"],
          [".node.input rect, .node.source rect", "fill:#20352f!important;stroke:#65b89b!important"],
          [".node.output rect, .node.result rect", "fill:#2b2740!important;stroke:#a398d2!important"],
          [".node text, .node .label, .node tspan", "fill:#eef5ff!important;color:#eef5ff!important;font-weight:600"],
          [".edgeLabel rect", "fill:#151e29!important"],
          [".edgeLabel text, .edgeLabel tspan", "fill:#c2d2e7!important;color:#c2d2e7!important"],
          [".flowchart-link", "stroke:#8faacb!important;stroke-width:1.6px!important"],
          ["marker path", "fill:#8faacb!important;stroke:#8faacb!important"],
        ].map(([selectors, declarations]) => `${selectors.split(", ").map(selector => `${prefix} ${selector}`).join(",")}{${declarations}}`).join("\n");
        root.append(style);
        const styled = new XMLSerializer().serializeToString(root);
        if (!cancelled) {
          setNaturalWidth(Number(root.getAttribute("viewBox")?.split(/\s+/)[2]) || 800);
          setSvg(styled);
        }
      } catch { if (!cancelled) setFailed(true); }
    }
    void render();
    return () => { cancelled = true; };
  }, [id, source]);

  function download() {
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "alter-diagram.svg";
    link.click();
    URL.revokeObjectURL(url);
  }

  const drawing = <div ref={canvas} className="diagram-canvas" role="region" aria-label={title} tabIndex={0}>
    <div className="diagram-drawing" style={{ width: `${zoom * 100}%`, minWidth: fitted ? undefined : `${naturalWidth * .85 * zoom}px`, maxWidth: `${naturalWidth * zoom}px` }} dangerouslySetInnerHTML={{ __html: svg }} />
  </div>;
  const controls = <div className="diagram-controls">
    <button onClick={() => setZoom(previous => Math.max(1, previous - .5))} disabled={zoom === 1} aria-label="Zoom out diagram" title="Zoom out"><Icon name="minus" width="16" height="16" /></button>
    <button onClick={() => { setZoom(1); setFitted(true); }} aria-label="Fit diagram" title="Fit to view">Fit</button>
    <button onClick={() => setZoom(previous => Math.min(3, previous + .5))} disabled={zoom === 3} aria-label="Zoom in diagram" title="Zoom in"><Icon name="plus" width="16" height="16" /></button>
    <button onClick={download} aria-label="Download diagram as SVG" title="Download SVG"><Icon name="download" width="16" height="16" /></button>
    <button onClick={() => setExpanded(previous => !previous)} aria-label={expanded ? "Close expanded diagram" : "Expand diagram"} title={expanded ? "Close" : "Expand diagram"}><Icon name={expanded ? "close" : "expand"} width="16" height="16" /></button>
  </div>;
  return <figure className="diagram-card">
    <figcaption><div className="diagram-heading"><span>Visual guide</span><strong>{title}</strong></div>{svg && !expanded && controls}</figcaption>
    {description && <p className="diagram-description">{description}</p>}
    {failed ? <p className="diagram-status">This visual needs a simpler layout. Ask Alter to redraw it; the explanation above is still available.</p>
      : svg ? !expanded && drawing : <p className="diagram-status" role="status">Building your visual…</p>}
    {svg && !expanded && canPan && <p className="diagram-pan-hint">Scroll sideways for details, or use Fit for the full picture.</p>}
    <details className="diagram-source"><summary>View diagram code</summary><pre><code>{source}</code></pre></details>
    <dialog ref={viewer} className="diagram-viewer" aria-label={title} onCancel={event => { event.preventDefault(); setExpanded(false); }} onClick={event => { if (event.target === event.currentTarget) setExpanded(false); }}>
      {expanded && <><div className="diagram-viewer-heading"><strong>{title}</strong>{controls}</div>{drawing}</>}
    </dialog>
  </figure>;
}

type SearchSource = { url: string; title: string; cited?: boolean };
const sourceHost = (source: SearchSource) => new URL(source.url).hostname.replace(/^www\./, "");

function Citation({ source, number }: { source: SearchSource; number: number }) {
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const host = sourceHost(source);
  useEffect(() => {
    if (!position) return;
    const hide = () => setPosition(null);
    window.addEventListener("wheel", hide, { passive: true });
    window.addEventListener("touchmove", hide, { passive: true });
    window.addEventListener("resize", hide);
    return () => { window.removeEventListener("wheel", hide); window.removeEventListener("touchmove", hide); window.removeEventListener("resize", hide); };
  }, [position]);
  function preview(element: HTMLAnchorElement) {
    const rect = element.getBoundingClientRect();
    setPosition({ left: Math.max(12, Math.min(rect.left, window.innerWidth - 292)), top: Math.max(12, Math.min(rect.bottom + 8, window.innerHeight - 156)) });
  }
  return <>
    <a className="citation-chip" href={source.url} target="_blank" rel="noopener noreferrer" aria-label={`Source ${number}: ${source.title} (${host})`}
      onMouseEnter={event => preview(event.currentTarget)} onMouseLeave={() => setPosition(null)} onFocus={event => preview(event.currentTarget)} onBlur={() => setPosition(null)} onKeyDown={event => { if (event.key === "Escape") setPosition(null); }}>
      <span>{host}</span><sup>{number}</sup>
    </a>
    {position && createPortal(<span className="citation-preview" style={position} aria-hidden="true"><small>{host}</small><strong>{source.title}</strong><span>Open source <Icon name="external" width="12" height="12" /></span></span>, document.body)}
  </>;
}

function SearchSources({ sources }: { sources: SearchSource[] }) {
  const panel = useRef<HTMLDialogElement>(null);
  const publishers = [...new Set(sources.map(sourceHost))].slice(0, 3);
  return <>
    <button className="sources-button" onClick={() => panel.current?.showModal()} aria-haspopup="dialog" aria-label={`Sources · ${sources.length}`}>
      <span className="source-publishers" aria-hidden="true">{publishers.map(host => <span key={host}>{host[0].toUpperCase()}</span>)}</span>
      <span>Sources</span><span className="sources-count">{sources.length}</span><Icon name="chevron" width="14" height="14" />
    </button>
    <dialog ref={panel} className="sources-panel" aria-label="Sources" onClick={event => { if (event.target === event.currentTarget) panel.current?.close(); }}>
      <header><div><strong>Sources</strong><span>{sources.length} links from this search</span></div><button onClick={() => panel.current?.close()} aria-label="Close sources"><Icon name="close" /></button></header>
      <div className="sources-panel-body">{[true, false].map(cited => {
        const group = sources.filter(source => (source.cited !== false) === cited);
        return group.length > 0 && <section key={String(cited)}><h2>{cited ? "Cited in this answer" : "Other search sources"}</h2>
          <nav aria-label={cited ? "Cited sources" : "Other search sources"}>{group.map(source => {
            const url = new URL(source.url);
            const host = sourceHost(source);
            return <a key={source.url} className="source-card" href={source.url} target="_blank" rel="noopener noreferrer">
              <span className="source-site-icon" aria-hidden="true">{host[0].toUpperCase()}</span>
              <span className="source-card-copy"><small>{host}</small><strong>{source.title}</strong><span>{url.pathname + url.search}</span></span>
              <Icon name="external" width="16" height="16" />
            </a>;
          })}</nav></section>;
      })}<p className="sources-panel-note">Search results may include cached pages. A listed link is not a guarantee that its full page was read or verified.</p></div>
    </dialog>
  </>;
}

export default function AssistantMessage({ content, sources = [], searched = false }: { content: string; sources?: SearchSource[]; searched?: boolean }) {
  return <div className="assistant-markdown">{searched && <div className="search-result-status"><Icon name="globe" width="14" height="14" /><span>Searched the web</span></div>}<Markdown remarkPlugins={[remarkGfm]} components={{
    pre({ children }) {
      const code = Children.toArray(children)[0];
      if (isValidElement<{ className?: string; children?: ReactNode }>(code) && code.props.className === "language-mermaid") return <Diagram source={String(code.props.children).trim()} />;
      return <div className="code-block"><pre>{children}</pre></div>;
    },
    code({ className, children }) { return <code className={className}>{children}</code>; },
    table({ children }) { return <div className="markdown-table"><table>{children}</table></div>; },
    a({ href, children }) {
      const label = Children.toArray(children).join("");
      const number = /^\d+$/.test(label) ? Number(label) : 0;
      const source = number > 0 ? sources[number - 1] : undefined;
      if (source && source.cited !== false && href === source.url) return <Citation source={source} number={number} />;
      return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
    },
    img({ alt }) { return <span className="image-placeholder">{alt || "Image"} (select image generation in the composer to create a picture)</span>; },
  }}>{content}</Markdown>{sources.length > 0 && <SearchSources sources={sources} />}</div>;
}
