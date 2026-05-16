import { useMemo } from "react";
import ms from "milsymbol";

interface MilSymbolProps {
  sidc: string;
  size?: number;
  /** Optional inline style overrides for the wrapper span. */
  style?: React.CSSProperties;
}

/**
 * Renders a NATO APP-6C military symbol inline using milsymbol.js.
 * The SVG is generated from the given SIDC and rendered via dangerouslySetInnerHTML.
 * The SVG content is trusted as it is produced internally by the milsymbol library.
 */
export function MilSymbol({ sidc, size = 32, style }: MilSymbolProps) {
  const svg = useMemo(() => {
    try {
      return new ms.Symbol(sidc, { size }).asSVG();
    } catch {
      return null;
    }
  }, [sidc, size]);

  if (!svg) return null;

  return (
    <span
      // milsymbol produces its own self-contained SVG with no external references.
      // eslint-disable-next-line react/no-danger
      dangerouslySetInnerHTML={{ __html: svg }}
      style={{ display: "inline-block", lineHeight: 0, verticalAlign: "middle", ...style }}
    />
  );
}

/** Generate a base64 data URL for a milsymbol SVG (for use in deck.gl IconLayer). */
const _cache = new Map<string, string>();
export function milSymbolDataUrl(sidc: string, size = 64): string {
  const key = `${sidc}@${size}`;
  if (_cache.has(key)) return _cache.get(key)!;
  try {
    const svg = new ms.Symbol(sidc, { size }).asSVG();
    const url = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
    _cache.set(key, url);
    return url;
  } catch {
    return "";
  }
}
