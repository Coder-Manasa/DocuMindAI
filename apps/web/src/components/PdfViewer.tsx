"use client";

import { useEffect, useState } from "react";
import {
  Document,
  Page,
  pdfjs,
} from "react-pdf";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  MessageSquare,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";

pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

interface PdfViewerProps {
  fileUrl: string;
  documentName: string;
  page: number;
  onPageChange: (page: number) => void;
  onAskSelection: (text: string) => void;
}

export default function PdfViewer({
  fileUrl,
  documentName,
  page,
  onPageChange,
  onAskSelection,
}: PdfViewerProps) {
  const [numPages, setNumPages] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [selectedText, setSelectedText] = useState("");
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    setNumPages(0);
    setLoadError("");
    setSelectedText("");
  }, [fileUrl]);

  const handleDocumentLoad = ({
    numPages: totalPages,
  }: {
    numPages: number;
  }) => {
    setNumPages(totalPages);
    setLoadError("");

    if (page > totalPages) {
      onPageChange(totalPages || 1);
    }
  };

  const captureSelection = () => {
    const selection = window.getSelection();

    if (!selection || selection.isCollapsed) {
      setSelectedText("");
      return;
    }

    const anchorNode = selection.anchorNode;
    const anchorElement =
      anchorNode instanceof Element
        ? anchorNode
        : anchorNode?.parentElement;

    const isPdfText = anchorElement?.closest(".textLayer");

    if (!isPdfText) {
      setSelectedText("");
      return;
    }

    const text = selection.toString().trim();
    setSelectedText(text.slice(0, 4000));
  };

  const copySelection = async () => {
    if (!selectedText) return;

    try {
      await navigator.clipboard.writeText(selectedText);
    } catch {
      setLoadError("Unable to copy the selected text.");
    }
  };

  const askAboutSelection = () => {
    if (!selectedText) return;

    onAskSelection(selectedText);
    setSelectedText("");
    window.getSelection()?.removeAllRanges();
  };

  return (
    <section className="pdf-workspace">
      <header className="pdf-workspace-header">
        <div className="pdf-workspace-title">
          <strong title={documentName}>{documentName}</strong>
          <span>
            {numPages > 0
              ? `${page} of ${numPages} pages`
              : "PDF document"}
          </span>
        </div>

        <div className="pdf-workspace-controls">
          <button
            type="button"
            title="Previous page"
            aria-label="Previous page"
            disabled={page <= 1}
            onClick={() => onPageChange(Math.max(1, page - 1))}
          >
            <ChevronLeft size={17} />
          </button>

          <input
            type="number"
            aria-label="PDF page number"
            min={1}
            max={numPages || undefined}
            value={page}
            onChange={(event) => {
              const nextPage = Number(event.target.value);

              if (
                Number.isInteger(nextPage) &&
                nextPage >= 1 &&
                nextPage <= (numPages || 1)
              ) {
                onPageChange(nextPage);
              }
            }}
          />

          <span className="pdf-page-total">
            / {numPages || "—"}
          </span>

          <button
            type="button"
            title="Next page"
            aria-label="Next page"
            disabled={!numPages || page >= numPages}
            onClick={() =>
              onPageChange(Math.min(numPages, page + 1))
            }
          >
            <ChevronRight size={17} />
          </button>

          <span className="pdf-control-divider" />

          <button
            type="button"
            title="Zoom out"
            aria-label="Zoom out"
            disabled={zoom <= 0.6}
            onClick={() =>
              setZoom((current) =>
                Math.max(0.6, Number((current - 0.1).toFixed(1)))
              )
            }
          >
            <ZoomOut size={16} />
          </button>

          <span className="pdf-zoom-value">
            {Math.round(zoom * 100)}%
          </span>

          <button
            type="button"
            title="Zoom in"
            aria-label="Zoom in"
            disabled={zoom >= 1.8}
            onClick={() =>
              setZoom((current) =>
                Math.min(1.8, Number((current + 0.1).toFixed(1)))
              )
            }
          >
            <ZoomIn size={16} />
          </button>
        </div>
      </header>

      {selectedText && (
        <div className="pdf-selection-toolbar">
          <span>Text selected</span>

          <button type="button" onClick={() => void copySelection()}>
            <Copy size={14} />
            Copy
          </button>

          <button
            type="button"
            className="pdf-ask-selection"
            onClick={askAboutSelection}
          >
            <MessageSquare size={14} />
            Ask DocuMind
          </button>
        </div>
      )}

      <div
        className="pdf-document-scroll"
        onMouseUp={captureSelection}
        onKeyUp={captureSelection}
      >
        {loadError ? (
          <div className="pdf-viewer-message">{loadError}</div>
        ) : (
          <Document
            file={fileUrl}
            onLoadSuccess={handleDocumentLoad}
            onLoadError={() =>
              setLoadError("Unable to load this PDF document.")
            }
            loading={
              <div className="pdf-viewer-message">
                <span className="loading-spinner" />
                Loading PDF pages...
              </div>
            }
            error={
              <div className="pdf-viewer-message">
                Unable to display this PDF.
              </div>
            }
            className="pdf-document"
          >
            <Page
              key={`${fileUrl}-${page}`}
              pageNumber={page}
              scale={zoom}
              renderTextLayer
              renderAnnotationLayer
              loading={
                <div className="pdf-viewer-message">
                  Rendering page...
                </div>
              }
            />
          </Document>
        )}
      </div>

      <footer className="pdf-workspace-footer">
        <span>PDF VIEWER</span>
        <span>Select text to ask questions about an excerpt.</span>
      </footer>
    </section>
  );
}

