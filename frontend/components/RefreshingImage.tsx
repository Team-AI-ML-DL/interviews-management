"use client";

import { useState, type ImgHTMLAttributes } from "react";
import type { AccessFetcher } from "@/lib/documentAccess";

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "onError"> & {
  src: string | null | undefined;
  /** Called once if `src` fails to load (typically an expired presigned URL). */
  refresh: AccessFetcher;
};

/** `<img>` for a private S3 image. If the presigned `src` from an earlier API response has
 * expired (e.g. the chat has been open for hours), it asks the API for a freshly signed URL
 * and retries exactly once per `src` — no reload, no loop. */
export default function RefreshingImage({ src, refresh, alt = "", ...rest }: Props) {
  // Both pieces of state are tagged with the `src` they belong to, so a new `src` prop
  // automatically resets them without an effect.
  const [fresh, setFresh] = useState<{ for: string; url: string } | null>(null);
  const [retriedFor, setRetriedFor] = useState<string | null>(null);

  const current = src && fresh?.for === src ? fresh.url : (src ?? undefined);

  return (
    // eslint-disable-next-line @next/next/no-img-element -- presigned S3 URL, not a static/local asset next/image can optimize
    <img
      {...rest}
      alt={alt}
      src={current}
      onError={() => {
        if (!src || retriedFor === src) return;
        setRetriedFor(src);
        refresh()
          .then((a) => setFresh({ for: src, url: a.url }))
          .catch(() => {
            /* leave the broken image; the user can still open the file via its link */
          });
      }}
    />
  );
}
