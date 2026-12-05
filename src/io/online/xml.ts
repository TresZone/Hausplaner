/**
 * A small, strict XML reader for the answers of the map servers (GML) and for plot files.
 *
 * Why not the browser's DOMParser: this one also runs in the tests, and it is deliberately limited – it reads
 * elements, attributes and text only. Document type declarations (<!DOCTYPE …>, entities) are refused, so a
 * hostile answer cannot expand entities or reference other files. Nothing is ever turned into HTML or code.
 */

export interface XmlElement {
  /** Name with prefix, e.g. "gml:posList". */
  readonly name: string;
  /** Name without prefix, e.g. "posList". */
  readonly local: string;
  readonly attributes: Readonly<Record<string, string>>;
  readonly children: XmlElement[];
  /** Text directly inside this element (entities decoded, whitespace kept). */
  text: string;
}

export class XmlError extends Error {}

/** Limits that keep a broken or hostile document from blocking the app. */
const MAX_ELEMENTS = 400_000;
const MAX_DEPTH = 64;

const ENTITIES: Readonly<Record<string, string>> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function decode(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (whole, entity: string) => {
    if (entity.startsWith('#x')) return safeCodePoint(parseInt(entity.slice(2), 16), whole);
    if (entity.startsWith('#')) return safeCodePoint(parseInt(entity.slice(1), 10), whole);
    return ENTITIES[entity] ?? whole;
  });
}

function safeCodePoint(code: number, fallback: string): string {
  return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : fallback;
}

const localName = (name: string): string => name.slice(name.indexOf(':') + 1);

const NAME = /^[A-Za-z_][\w.\-:]*/;
const ATTRIBUTE = /\s*([A-Za-z_][\w.\-:]*)\s*=\s*("([^"]*)"|'([^']*)')/y;

/** Parses an XML document and returns its root element. Throws XmlError for anything it does not accept. */
export function parseXml(source: string): XmlElement {
  const root: XmlElement = { name: '#document', local: '#document', attributes: {}, children: [], text: '' };
  const stack: XmlElement[] = [root];
  let count = 0;
  let index = 0;
  const length = source.length;
  while (index < length) {
    const open = source.indexOf('<', index);
    const textEnd = open === -1 ? length : open;
    if (textEnd > index) stack[stack.length - 1]!.text += decode(source.slice(index, textEnd));
    if (open === -1) break;
    if (source.startsWith('<?', open)) {
      const end = source.indexOf('?>', open + 2);
      if (end === -1) throw new XmlError('Unvollständige Verarbeitungsanweisung.');
      index = end + 2;
    } else if (source.startsWith('<!--', open)) {
      const end = source.indexOf('-->', open + 4);
      if (end === -1) throw new XmlError('Unvollständiger Kommentar.');
      index = end + 3;
    } else if (source.startsWith('<![CDATA[', open)) {
      const end = source.indexOf(']]>', open + 9);
      if (end === -1) throw new XmlError('Unvollständiger CDATA-Abschnitt.');
      stack[stack.length - 1]!.text += source.slice(open + 9, end);
      index = end + 3;
    } else if (source.startsWith('<!', open)) {
      // <!DOCTYPE …> and entity declarations: never needed for map data, refused on purpose
      throw new XmlError('Dokumenttyp-Deklarationen werden nicht unterstützt.');
    } else if (source.startsWith('</', open)) {
      const end = source.indexOf('>', open + 2);
      if (end === -1) throw new XmlError('Unvollständiges End-Tag.');
      const name = source.slice(open + 2, end).trim();
      const current = stack.pop();
      if (!current || current === root || current.name !== name) throw new XmlError(`Unerwartetes End-Tag </${name}>.`);
      index = end + 1;
    } else {
      const nameMatch = NAME.exec(source.slice(open + 1, open + 200));
      if (!nameMatch) throw new XmlError('Ungültiges Tag.');
      const name = nameMatch[0];
      let cursor = open + 1 + name.length;
      const attributes: Record<string, string> = {};
      for (;;) {
        ATTRIBUTE.lastIndex = cursor;
        const match = ATTRIBUTE.exec(source);
        if (!match) break;
        attributes[match[1]!] = decode(match[3] ?? match[4] ?? '');
        cursor = ATTRIBUTE.lastIndex;
      }
      while (cursor < length && /\s/.test(source[cursor]!)) cursor++;
      const selfClosing = source.startsWith('/>', cursor);
      if (!selfClosing && source[cursor] !== '>') throw new XmlError(`Ungültiges Tag <${name}>.`);
      const element: XmlElement = { name, local: localName(name), attributes, children: [], text: '' };
      stack[stack.length - 1]!.children.push(element);
      if (++count > MAX_ELEMENTS) throw new XmlError('Die Antwort ist zu groß.');
      if (!selfClosing) {
        stack.push(element);
        if (stack.length > MAX_DEPTH) throw new XmlError('Die Antwort ist zu tief verschachtelt.');
      }
      index = cursor + (selfClosing ? 2 : 1);
    }
  }
  if (stack.length !== 1) throw new XmlError('Das Dokument endet unerwartet.');
  const top = root.children[0];
  if (!top || root.children.length !== 1) throw new XmlError('Das Dokument hat kein eindeutiges Wurzelelement.');
  return top;
}

/** All descendants (depth first) with this local name. */
export function findAll(element: XmlElement, local: string, result: XmlElement[] = []): XmlElement[] {
  for (const child of element.children) {
    if (child.local === local) result.push(child);
    findAll(child, local, result);
  }
  return result;
}

/** First descendant with one of these local names. */
export function findFirst(element: XmlElement, ...locals: string[]): XmlElement | undefined {
  for (const child of element.children) {
    if (locals.includes(child.local)) return child;
    const found = findFirst(child, ...locals);
    if (found) return found;
  }
  return undefined;
}

/** Text of a direct child with one of these local names, trimmed; undefined when missing or empty. */
export function childText(element: XmlElement, ...locals: string[]): string | undefined {
  for (const local of locals) {
    const child = element.children.find((c) => c.local === local);
    const text = child?.text.trim();
    if (text) return text;
  }
  return undefined;
}

/** Escapes text for use inside an XML element or attribute (e.g. a filter literal). */
export function escapeXml(text: string): string {
  return text.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!);
}
