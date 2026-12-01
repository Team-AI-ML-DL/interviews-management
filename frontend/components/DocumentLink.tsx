"use client";

import type { AnchorHTMLAttributes, MouseEvent, ReactNode } from "react";
import { downloadDocument, openDocument, type AccessFetcher } from "@/lib/documentAccess";

type Props = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "target" | "rel"> & {
  /** Asks the API for a freshly signed URL (re-checks permissions every time). */
  access: AccessFetcher;
  /** The URL from the last API response. Only used for hover/status-bar and assistive tech —
   * clicks never navigate to it because it may have expired. */
  href?: string | null;
  mode?: "open" | "download";
  children: ReactNode;
};

/** Drop-in replacement for `<a href={presignedUrl} target="_blank">` on private documents.
 * Renders the same anchor (so existing classes/styling apply unchanged) but resolves a fresh
 * S3 URL on every click, so links keep working however long the page has been open. */
export default function DocumentLink({ access, href, mode = "open", onClick, onAuxClick, children, ...rest }: Props) {
  const handle = (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    if (mode === "download") void downloadDocument(access);
    else void openDocument(access);
  };

  return (
    <a
      {...rest}
      href={href || "#"}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => {
        onClick?.(e);
        handle(e);
      }}
      onAuxClick={(e) => {
        onAuxClick?.(e);
        if (e.button === 1) handle(e); // middle-click: same fresh-URL path
      }}
    >
      {children}
    </a>
  );
}
