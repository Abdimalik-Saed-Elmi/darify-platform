"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
    ChevronLeft,
    ChevronRight,
    Download,
    ExternalLink,
    FileText,
    ImageIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type CompanyDocumentItem = {
    id: string;
    name: string;
    type: string;
    status: string;
    fileSize?: number;
    fileType?: string;
    createdAt?: string;
    uploadedAt?: string;
    url: string;
};

function formatDate(dateString: string) {
    return new Date(dateString).toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
    });
}

function isImageDocument(doc: CompanyDocumentItem) {
    const mime = doc.fileType?.toLowerCase() ?? "";
    if (mime.startsWith("image/")) return true;
    const url = doc.url.toLowerCase().split("?")[0];
    return /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/.test(url);
}

function isPdfDocument(doc: CompanyDocumentItem) {
    const mime = doc.fileType?.toLowerCase() ?? "";
    if (mime === "application/pdf") return true;
    return doc.url.toLowerCase().split("?")[0].endsWith(".pdf");
}

function DocumentPreview({ doc }: { doc: CompanyDocumentItem }) {
    if (isImageDocument(doc)) {
        return (
            // eslint-disable-next-line @next/next/no-img-element
            <img
                src={doc.url}
                alt={doc.name}
                className="max-h-full max-w-full object-contain"
            />
        );
    }

    if (isPdfDocument(doc)) {
        return (
            <iframe
                src={`${doc.url}#toolbar=1&navpanes=0`}
                title={doc.name}
                className="h-full w-full rounded-md border-0 bg-white"
            />
        );
    }

    return (
        <div className="flex flex-col items-center justify-center text-center px-6 py-10">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-slate-100 mb-4">
                <FileText className="h-8 w-8 text-slate-400" />
            </div>
            <p className="text-sm font-medium text-slate-900">{doc.name}</p>
            <p className="text-xs text-slate-500 mt-1 max-w-xs">
                Preview is not available for this file type. Open or download the file to view it.
            </p>
            <div className="flex gap-2 mt-4">
                <Button size="sm" variant="outline" asChild>
                    <a href={doc.url} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="h-3.5 w-3.5 mr-1.5" />
                        Open file
                    </a>
                </Button>
                <Button size="sm" asChild>
                    <a href={doc.url} download>
                        <Download className="h-3.5 w-3.5 mr-1.5" />
                        Download
                    </a>
                </Button>
            </div>
        </div>
    );
}

export function DocumentsSlider({
    documents,
    initialIndex = 0,
}: {
    documents: CompanyDocumentItem[];
    initialIndex?: number;
}) {
    const [index, setIndex] = useState(initialIndex);

    const sorted = useMemo(
        () =>
            [...documents].sort((a, b) => {
                const da = new Date(a.uploadedAt || a.createdAt || 0).getTime();
                const db = new Date(b.uploadedAt || b.createdAt || 0).getTime();
                return db - da;
            }),
        [documents]
    );

    const current = sorted[index];
    const total = sorted.length;

    const goPrev = useCallback(() => {
        setIndex((i) => (i <= 0 ? total - 1 : i - 1));
    }, [total]);

    const goNext = useCallback(() => {
        setIndex((i) => (i >= total - 1 ? 0 : i + 1));
    }, [total]);

    useEffect(() => {
        if (index >= total) setIndex(Math.max(0, total - 1));
    }, [index, total]);

    // Resolve initialIndex against the caller's list, then map into sorted order
    // so date-sorting does not show the wrong document.
    useEffect(() => {
        const target = documents[initialIndex];
        if (!target) {
            setIndex(0);
            return;
        }
        const sortedIdx = sorted.findIndex((d) => d.id === target.id);
        setIndex(sortedIdx >= 0 ? sortedIdx : 0);
    }, [documents, initialIndex, sorted]);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "ArrowLeft") goPrev();
            if (e.key === "ArrowRight") goNext();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [goPrev, goNext]);

    if (total === 0) {
        return (
            <div className="py-10 text-center text-sm text-slate-500">
                <FileText className="h-8 w-8 mx-auto mb-2 text-slate-300" />
                No documents attached to this company.
            </div>
        );
    }

    const dateLabel = current.uploadedAt || current.createdAt;

    return (
        <div className="space-y-4 pb-2">
            {/* Main preview */}
            <div className="relative rounded-lg border border-slate-200 bg-slate-50 overflow-hidden">
                <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-3">
                    <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-slate-900 truncate">{current.name}</p>
                        <p className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2">
                            <span>{current.type}</span>
                            {current.fileSize != null && (
                                <span>{(current.fileSize / 1024).toFixed(1)} KB</span>
                            )}
                            {dateLabel && <span>{formatDate(dateLabel)}</span>}
                            <span className="text-slate-400">
                                {index + 1} of {total}
                            </span>
                        </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                        <Button size="sm" variant="outline" className="h-8" asChild>
                            <a href={current.url} target="_blank" rel="noopener noreferrer">
                                <ExternalLink className="h-3.5 w-3.5 mr-1.5" />
                                Open
                            </a>
                        </Button>
                        <Button size="sm" className="h-8 bg-slate-900 hover:bg-slate-800" asChild>
                            <a href={current.url} download>
                                <Download className="h-3.5 w-3.5 mr-1.5" />
                                Download
                            </a>
                        </Button>
                    </div>
                </div>

                <div className="relative flex items-center justify-center min-h-[320px] md:min-h-[420px] p-4">
                    {total > 1 && (
                        <>
                            <button
                                type="button"
                                onClick={goPrev}
                                className="absolute left-3 z-10 flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-50 transition-colors"
                                aria-label="Previous document"
                            >
                                <ChevronLeft className="h-5 w-5" />
                            </button>
                            <button
                                type="button"
                                onClick={goNext}
                                className="absolute right-3 z-10 flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-50 transition-colors"
                                aria-label="Next document"
                            >
                                <ChevronRight className="h-5 w-5" />
                            </button>
                        </>
                    )}

                    <div className="h-[280px] md:h-[380px] w-full flex items-center justify-center">
                        <DocumentPreview doc={current} />
                    </div>
                </div>
            </div>

            {/* Thumbnail strip */}
            {total > 1 && (
                <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-thin">
                    {sorted.map((doc, i) => {
                        const isActive = i === index;
                        const isImage = isImageDocument(doc);
                        return (
                            <button
                                key={doc.id}
                                type="button"
                                onClick={() => setIndex(i)}
                                className={cn(
                                    "relative shrink-0 w-24 rounded-lg border-2 overflow-hidden transition-all",
                                    isActive
                                        ? "border-slate-900 ring-2 ring-slate-900/20"
                                        : "border-slate-200 hover:border-slate-400 opacity-80 hover:opacity-100"
                                )}
                                aria-label={`View ${doc.name}`}
                                aria-current={isActive}
                            >
                                <div className="aspect-4/3 bg-slate-100 flex items-center justify-center overflow-hidden">
                                    {isImage ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img
                                            src={doc.url}
                                            alt=""
                                            className="h-full w-full object-cover"
                                        />
                                    ) : isPdfDocument(doc) ? (
                                        <div className="flex flex-col items-center gap-1 p-2">
                                            <FileText className="h-6 w-6 text-red-500" />
                                            <span className="text-[9px] font-medium text-slate-600 uppercase">
                                                PDF
                                            </span>
                                        </div>
                                    ) : (
                                        <ImageIcon className="h-6 w-6 text-slate-400" />
                                    )}
                                </div>
                                <div className="px-1.5 py-1 bg-white border-t border-slate-100">
                                    <p className="text-[10px] text-slate-700 truncate text-left font-medium">
                                        {doc.name}
                                    </p>
                                </div>
                            </button>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
