"use client";

import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { DocumentsSlider, type CompanyDocumentItem } from "./DocumentsSlider";

type DocumentPreviewDialogProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    documents: CompanyDocumentItem[];
    initialIndex?: number;
    companyName?: string;
};

export function DocumentPreviewDialog({
    open,
    onOpenChange,
    documents,
    initialIndex = 0,
    companyName,
}: DocumentPreviewDialogProps) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-4xl w-[95vw] p-0 gap-0 overflow-hidden border-slate-200 bg-white">
                <DialogHeader className="px-6 pt-6 pb-4 border-b border-slate-100">
                    <DialogTitle className="text-lg font-semibold text-slate-900">
                        Document preview
                        {companyName && (
                            <span className="block text-sm font-normal text-slate-500 mt-0.5">
                                {companyName}
                            </span>
                        )}
                    </DialogTitle>
                </DialogHeader>
                <div className="px-6 py-5 max-h-[calc(90vh-5rem)] overflow-y-auto">
                    <DocumentsSlider
                        documents={documents}
                        initialIndex={initialIndex}
                    />
                </div>
            </DialogContent>
        </Dialog>
    );
}
