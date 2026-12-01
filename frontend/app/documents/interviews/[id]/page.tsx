"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { documentAccessService } from "@/lib/services";

/** Permanent link to an interview's document (used in emails). The emailed link never
 * expires: on each visit the signed-in user's access is re-checked and a fresh, short-lived
 * S3 URL is signed, then the browser is sent straight to the file. */
export default function InterviewDocumentRedirectPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    documentAccessService
      .interviewDocument(id)
      .then(({ url }) => {
        if (!cancelled) window.location.replace(url);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not open the document.");
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-sm text-slate-600 dark:text-slate-300">
      {error ? (
        <>
          <p className="text-red-500">{error}</p>
          <Link href="/interviews" className="text-indigo-600 dark:text-indigo-400 hover:underline">
            Go to interviews
          </Link>
        </>
      ) : (
        <>
          <Loader2 className="animate-spin text-indigo-500" size={22} aria-hidden />
          <p>Opening document…</p>
        </>
      )}
    </div>
  );
}
