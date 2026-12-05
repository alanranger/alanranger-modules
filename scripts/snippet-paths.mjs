/**
 * Squarespace paste snippet paths.
 * Root = current paste files. archive/ = legacy v1 rollbacks.
 */
import path from "path";
import { fileURLToPath } from "url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const SNIPPETS_DIR = path.join(root, "Squarespace Snippets");
export const ARCHIVE_DIR = path.join(SNIPPETS_DIR, "archive");

export function snippetPath(filename) {
  return path.join(SNIPPETS_DIR, filename);
}

export function archivePath(filename) {
  return path.join(ARCHIVE_DIR, filename);
}

/** Current paste targets (Bearer v2 where it exists). */
export const STRIP_SNIPPET = snippetPath("academy-do-next-strip-snippet-v2-sends-bearer-token.html");
export const HEADER_SNIPPET = snippetPath("academy-header-elements-snippet-v2-sends-bearer-token.html");
export const DASHBOARD_SNIPPET = snippetPath("academy-dashboard-snippet-v2-sends-bearer-token.html");
export const BOOKMARK_SNIPPET = snippetPath("academy-bookmark-buttons-snippet-v2-sends-bearer-token.html");
export const FOUNDATION_SNIPPET = snippetPath("academy-foundation-page-snippet-v2-sends-bearer-token.html");

/** Legacy v1 rollbacks (do not paste for new work). */
export const STRIP_SNIPPET_V1 = archivePath("academy-do-next-strip-squarespace-snippet-v1.html");
export const HEADER_SNIPPET_V1 = archivePath("academy-header-elements-squarespace-snippet-v1.html");
export const DASHBOARD_SNIPPET_V1 = archivePath("academy-dashboard-squarespace-snippet-v1.html");
export const BOOKMARK_SNIPPET_V1 = archivePath("academy-bookmark-buttons-squarespace-snippet-v1.html");
export const FOUNDATION_SNIPPET_V1 = archivePath("academy-foundation-page-squarespace-snippet-v1.html");
