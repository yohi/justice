// src/runtime/dialog-pager.ts
//
// Shared Dialog pager (Daily / S4 advisory and the Model Manager). Display only: it neither reads nor
// changes any state. It uses only the public Native `dialog.alert` / `dialog.confirm` / `dialog.set`
// surface, so a text longer than one page is shown page by page (Next / Close) instead of being cut.
// Structural typing only (no `@opencode/*` runtime import).

// All sizes below are ESTIMATES of the Host Dialog (characters per row, rows per page); the real
// rendering is not measured here. `dialog.set({size:"xlarge"})` gave about 115 columns on a 200-column
// terminal on Host 2.3.2, so without a usable `renderer.width` a conservative width is assumed.
const DEFAULT_DIALOG_WIDTH_CHARS = 60;
const MAX_DIALOG_WIDTH_CHARS = 100;
const MIN_DIALOG_WIDTH_CHARS = 20;
const DEFAULT_PAGE_LINES = 8;
const MIN_PAGE_LINES = 6;
const MAX_PAGE_LINES = 30;
const DIALOG_CHROME_LINES = 14;

/**
 * Rows of message text per page for a terminal `height` rows high. ESTIMATE: the Dialog's top margin
 * is assumed to grow with the screen (a quarter of the height, conservatively), the frame, title and
 * buttons take a fixed amount, and the result is bounded so a tall terminal never gets a page taller
 * than the Dialog can show. Only 24 and 40 rows were measured on Host 2.3.2.
 */
export function dialogPageBudget(height: number): number {
  if (!Number.isFinite(height)) return DEFAULT_PAGE_LINES;
  const h = Math.floor(height);
  return Math.max(MIN_PAGE_LINES, Math.min(MAX_PAGE_LINES, h - DIALOG_CHROME_LINES - Math.ceil(h / 4)));
}

function visualLines(line: string, width: number): number {
  return Math.max(1, Math.ceil(line.length / Math.max(1, width)));
}

/** Cuts at most `rows * width` characters, preferring a break after a space; always takes >= 1 char. */
function takeRows(text: string, rows: number, width: number): [string, string] {
  const limit = Math.max(1, rows * width);
  if (text.length <= limit) return [text, ""];
  const window = text.slice(0, limit);
  const space = window.lastIndexOf(" ");
  const cut = space + 1 > limit / 2 ? space + 1 : limit;
  return [text.slice(0, cut), text.slice(cut)];
}

/**
 * Splits text into pages for a Dialog that can neither scroll nor grow. Display only: no character
 * of the text is dropped or reordered; the only additions are continuation headings on split GAP or
 * Worktree blocks. A block (heading line + lines indented by two spaces) is kept together when it fits
 * one page; otherwise it is split between its lines, and a single line larger than a page is split by
 * characters. Each page stays within `maxLines` ESTIMATED rows (characters / width), including the
 * continuation heading when one is added.
 */
export function paginateForDialog(text: string, width: number, maxLines: number): string[] {
  const w = Number.isFinite(width) ? Math.max(1, Math.floor(width)) : DEFAULT_DIALOG_WIDTH_CHARS;
  const budget = Number.isFinite(maxLines) ? Math.max(1, Math.floor(maxLines)) : DEFAULT_PAGE_LINES;
  type Block = { lines: string[]; contHeading: string | null; placed: boolean };
  const blocks: Block[] = [];
  for (const line of text.split("\n")) {
    const last = blocks[blocks.length - 1];
    if (line.startsWith("  ") && last !== undefined) last.lines.push(line);
    else {
      const match = /^(\[GAP-\d+\] \S+|\[GIT-WORKTREE-SCOPE\])/u.exec(line);
      blocks.push({ lines: [line], contHeading: match === null ? null : `${match[0]} (cont.)`, placed: false });
    }
  }
  const pages: string[][] = [];
  let current: string[] = [];
  let used = 0;
  const newPage = (): void => {
    pages.push(current);
    current = [];
    used = 0;
  };
  /** Heading for a page that continues `block`; omitted when it would leave no room for content. */
  const headingFor = (block: Block): string | null =>
    block.placed && block.contHeading !== null && visualLines(block.contHeading, w) < budget
      ? block.contHeading
      : null;
  const startPage = (block: Block): void => {
    const heading = headingFor(block);
    if (heading !== null) {
      current.push(heading);
      used += visualLines(heading, w);
    }
  };
  for (const block of blocks) {
    const blockCost = block.lines.reduce((sum, line) => sum + visualLines(line, w), 0);
    if (current.length > 0 && used + blockCost > budget && blockCost <= budget) newPage();
    for (const line of block.lines) {
      let rest: string | null = line;
      while (rest !== null) {
        if (current.length === 0) startPage(block);
        const space = budget - used;
        const cost = visualLines(rest, w);
        if (space >= cost) {
          current.push(rest);
          used += cost;
          block.placed = true;
          rest = null;
        } else if (current.length > 0 && cost <= budget - (headingFor(block) === null ? 0 : visualLines(headingFor(block) ?? "", w))) {
          newPage(); // the whole line fits a fresh page: do not split it
        } else if (space <= 0) {
          newPage();
        } else {
          const [head, tail] = takeRows(rest, space, w);
          current.push(head);
          used += visualLines(head, w);
          block.placed = true;
          rest = tail;
          newPage();
        }
      }
    }
  }
  if (current.length > 0 || pages.length === 0) pages.push(current);
  return pages.map((page) => page.join("\n"));
}

/** Terminal size, used only to size dialog pages. */
export type PagerRenderer = { readonly height?: unknown; readonly width?: unknown } | undefined;

/** Narrow slice of the Host `ui.dialog` used by the pager. */
export interface PagerDialog {
  alert(options: { readonly title: string; readonly message: string }): Promise<void>;
  confirm?(options: {
    readonly title: string;
    readonly message: string;
    readonly label?: { readonly confirm?: string; readonly cancel?: string };
  }): Promise<boolean | undefined>;
  set?(options: { readonly size?: "medium" | "large" | "xlarge"; readonly centered?: boolean }): void;
}

export function estimateDialogWidth(renderer: PagerRenderer): number {
  const width: unknown = renderer?.width;
  return typeof width === "number" && Number.isFinite(width)
    ? Math.min(MAX_DIALOG_WIDTH_CHARS, Math.max(MIN_DIALOG_WIDTH_CHARS, Math.floor(width * 0.5)))
    : DEFAULT_DIALOG_WIDTH_CHARS;
}

export function estimatePageBudget(renderer: PagerRenderer): number {
  const height: unknown = renderer?.height;
  return typeof height === "number" && Number.isFinite(height) ? dialogPageBudget(height) : DEFAULT_PAGE_LINES;
}

/**
 * Shows `message` page by page. `isCurrent` is checked before the first Dialog, before every page and
 * right after each confirm resolves; when it turns false nothing more is shown. A multi-page text without
 * `dialog.confirm` is replaced by `multiPageWithoutConfirm`.
 */
export async function showPagedDialog(options: {
  readonly dialog: PagerDialog;
  readonly renderer: PagerRenderer;
  readonly title: string;
  readonly message: string;
  readonly isCurrent: () => boolean;
  readonly multiPageWithoutConfirm: string;
}): Promise<void> {
  const { dialog, renderer, title, message, isCurrent, multiPageWithoutConfirm } = options;
  if (!isCurrent()) return;
  try {
    // `dialog.set` acts on the ACTIVE dialog, so it is called right after one is opened.
    const widen = (): void => {
      try {
        dialog.set?.({ size: "xlarge" });
      } catch {
        /* fail-open: a narrower dialog is still readable */
      }
    };
    const pages = paginateForDialog(message, estimateDialogWidth(renderer), estimatePageBudget(renderer));
    const confirm = dialog.confirm;
    if (pages.length <= 1 || typeof confirm !== "function") {
      const single = dialog.alert({ title, message: pages.length <= 1 ? message : multiPageWithoutConfirm });
      widen();
      await single;
      return;
    }
    for (let index = 0; index < pages.length; index += 1) {
      if (!isCurrent()) return;
      const page = pages[index] ?? "";
      const label = `${title} (${index + 1}/${pages.length})`;
      if (index === pages.length - 1) {
        const last = dialog.alert({ title: label, message: page });
        widen();
        await last;
        return;
      }
      const pending = confirm.call(dialog, { title: label, message: page, label: { confirm: "Next", cancel: "Close" } });
      widen();
      const next = await pending;
      if (next !== true || !isCurrent()) return;
    }
  } catch {
    /* fail-open */
  }
}
