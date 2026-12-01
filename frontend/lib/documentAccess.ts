/**
 * Opening private S3 documents with a URL that is signed at click time.
 *
 * Why the dance with a blank tab: browsers only allow `window.open` synchronously inside
 * a user gesture. We must first `await` the API for a fresh URL, so the tab is opened
 * *before* the request and pointed at the document once the URL arrives. If the pop-up
 * was blocked anyway, we fall back to navigating the current tab.
 */
import type { DocumentAccess } from "./types";

export type AccessFetcher = () => Promise<DocumentAccess>;

const PLACEHOLDER_HTML =
  '<p style="font-family:system-ui,sans-serif;padding:24px;color:#475569">Opening document…</p>';

function reportError(err: unknown) {
  const message = err instanceof Error ? err.message : "Could not open the document.";
  window.alert(message);
}

/** View a document in a new tab. Call directly from a click handler (no `await` before it). */
export async function openDocument(getAccess: AccessFetcher): Promise<void> {
  const win = window.open("", "_blank");
  if (win) {
    try {
      win.opener = null; // same protection as rel="noopener"
      win.document.title = "Opening document…";
      win.document.body.innerHTML = PLACEHOLDER_HTML;
    } catch {
      // cross-origin or locked-down window — harmless, just no placeholder text
    }
  }
  try {
    const { url } = await getAccess();
    if (win && !win.closed) win.location.replace(url);
    else window.location.assign(url);
  } catch (err) {
    if (win && !win.closed) win.close();
    reportError(err);
  }
}

/** Download a document (the API signs it with Content-Disposition: attachment).
 * Navigating to an attachment does not unload the page, so no new tab is needed. */
export async function downloadDocument(getAccess: AccessFetcher): Promise<void> {
  try {
    const { url } = await getAccess();
    const a = document.createElement("a");
    a.href = url;
    a.rel = "noopener noreferrer";
    document.body.appendChild(a);
    a.click();
    a.remove();
  } catch (err) {
    reportError(err);
  }
}

// ─── Return to a document link after signing in ──────────────

const RETURN_KEY = "postLoginDocumentPath";
// Only in-app document deep links (e.g. /documents/interviews/<uuid>) — never an arbitrary URL.
const DOCUMENT_PATH = /^\/documents\/[a-z-]+\/[0-9a-fA-F-]{36}$/;

/** Called before bouncing an unauthenticated visitor to /login. */
export function rememberDocumentPath(pathname: string): void {
  if (!DOCUMENT_PATH.test(pathname)) return;
  try {
    sessionStorage.setItem(RETURN_KEY, pathname);
  } catch {
    /* storage unavailable — user just lands on the dashboard */
  }
}

/** Called after a successful login; returns the saved document path once, if any. */
export function consumeDocumentPath(): string | null {
  try {
    const p = sessionStorage.getItem(RETURN_KEY);
    sessionStorage.removeItem(RETURN_KEY);
    return p && DOCUMENT_PATH.test(p) ? p : null;
  } catch {
    return null;
  }
}
