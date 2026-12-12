
"use client";

import { useEffect, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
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
  const [renderedPages, setRenderedPages] = useState<number[]>([]);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const pageRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const initialScrollDone = useRef(false);

  const handleDocumentLoad = (pdf: { numPages: number }) => {
    console.log("PDF DOCUMENT LOADED:", pdf.numPages);

    setNumPages(pdf.numPages);
    setLoadError("");
    setRenderedPages([]);
    initialScrollDone.current = false;
    pageRefs.current.clear();

    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }

    if (page > pdf.numPages) {
      onPageChange(pdf.numPages || 1);
    }

    console.log("PDF PAGE COUNT RECEIVED:", pdf.numPages);
  };

  const handleDocumentError = (error: Error) => {
    console.error("PDF DOCUMENT ERROR:", error);

    setLoadError(
      `Unable to load PDF: ${error.message || "Unknown loading error"}`
    );
  };

  const handlePageRenderError = (error: Error, pageNumber: number) => {
    console.error(`PDF PAGE ${pageNumber} RENDER ERROR:`, error);

    setLoadError(
      `Unable to render page ${pageNumber}: ${
        error.message || "Unknown rendering error"
      }`
    );
  };

  const navigateToPage = (pageNumber: number) => {
    if (!numPages) return;

    const targetPage = Math.max(1, Math.min(numPages, pageNumber));

    onPageChange(targetPage);

    const container = scrollContainerRef.current;
    const pageElement = pageRefs.current.get(targetPage);

    if (!container || !pageElement) return;

    const containerRect = container.getBoundingClientRect();
    const pageRect = pageElement.getBoundingClientRect();

    container.scrollTo({
      top:
        container.scrollTop +
        pageRect.top -
        containerRect.top -
        24,
      behavior: "smooth",
    });
  };

  useEffect(() => {
    if (!numPages || initialScrollDone.current) return;

    const targetPage = Math.max(1, Math.min(numPages, page));
    const container = scrollContainerRef.current;
    const pageElement = pageRefs.current.get(targetPage);

    if (!container || !pageElement) return;

    initialScrollDone.current = true;

    container.scrollTop =
      container.scrollTop +
      pageElement.getBoundingClientRect().top -
      container.getBoundingClientRect().top -
      24;
  }, [numPages, page]);

  const handleScroll = () => {
    const container = scrollContainerRef.current;

    if (!container || !numPages) return;

    const containerRect = container.getBoundingClientRect();
    const referenceY = containerRect.top + 40;

    let visiblePage = 1;
    let smallestDistance = Number.POSITIVE_INFINITY;

    for (let pageNumber = 1; pageNumber <= numPages; pageNumber++) {
      const element = pageRefs.current.get(pageNumber);

      if (!element) continue;

      const rect = element.getBoundingClientRect();

      if (rect.top <= referenceY && rect.bottom >= referenceY) {
        visiblePage = pageNumber;
        break;
      }

      const distance =
        referenceY < rect.top
          ? rect.top - referenceY
          : referenceY - rect.bottom;

      if (distance < smallestDistance) {
        smallestDistance = distance;
        visiblePage = pageNumber;
      }
    }

    if (visiblePage !== page) {
      onPageChange(visiblePage);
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

    if (!anchorElement?.closest(".textLayer")) {
      setSelectedText("");
      return;
    }

    setSelectedText(selection.toString().trim().slice(0, 4000));
  };

  const copySelection = async () => {
    if (!selectedText) return;

    try {
      await navigator.clipboard.writeText(selectedText);
    } catch (error) {
      console.error("Copy selection failed:", error);
      setLoadError("Unable to copy the selected text.");
    }
  };

  const askAboutSelection = () => {
    if (!selectedText) return;

    onAskSelection(selectedText);
    setSelectedText("");
    window.getSelection()?.removeAllRanges();
  };

  console.log("PDF VIEWER RENDER:", {
    fileUrl,
    numPages,
    page,
    hasFile: Boolean(fileUrl),
  });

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
            disabled={page <= 1 || !numPages}
            onClick={() => navigateToPage(page - 1)}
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
                nextPage <= numPages
              ) {
                navigateToPage(nextPage);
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
            onClick={() => navigateToPage(page + 1)}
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
        ref={scrollContainerRef}
        className="pdf-document-scroll"
        onScroll={handleScroll}
        onMouseUp={captureSelection}
        onKeyUp={captureSelection}
      >
        {!fileUrl ? (
          <div className="pdf-viewer-message">
            No PDF file URL was provided.
          </div>
        ) : loadError ? (
          <div className="pdf-viewer-message">
            {loadError}
          </div>
        ) : (
          <Document
            key={fileUrl}
            file={fileUrl}
            onLoadSuccess={handleDocumentLoad}
            onLoadError={handleDocumentError}
            onSourceError={handleDocumentError}
            loading={
              <div className="pdf-viewer-message">
                <span className="loading-spinner" />
                Loading PDF document...
              </div>
            }
            error={
              <div className="pdf-viewer-message">
                Unable to display this PDF document.
              </div>
            }
            className="pdf-document"
          >
            {numPages > 0 &&
              Array.from(
                { length: numPages },
                (_, index) => index + 1
              ).map((pageNumber) => (
                <div
                  key={`${fileUrl}-${pageNumber}`}
                  className="pdf-page-wrapper"
                  ref={(element) => {
                    if (element) {
                      pageRefs.current.set(pageNumber, element);
                    } else {
                      pageRefs.current.delete(pageNumber);
                    }
                  }}
                  data-page-number={pageNumber}
                >
                  <Page
                    pageNumber={pageNumber}
                    scale={zoom}
                    renderTextLayer
                    renderAnnotationLayer
                    onRenderSuccess={() => {
                      console.log("PDF PAGE RENDERED:", pageNumber);

                      setRenderedPages((current) =>
                        current.includes(pageNumber)
                          ? current
                          : [...current, pageNumber]
                      );
                    }}
                    onRenderError={(error) =>
                      handlePageRenderError(error, pageNumber)
                    }
                    loading={
                      <div className="pdf-viewer-message">
                        Rendering page {pageNumber}...
                      </div>
                    }
                  />
                </div>
              ))}
          </Document>
        )}
      </div>

      <footer className="pdf-workspace-footer">
        <span>PDF VIEWER</span>

        <span>
          {numPages > 0
            ? `${renderedPages.length} of ${numPages} pages rendered`
            : "Select text to ask questions about an excerpt."}
        </span>
      </footer>
    </section>
  );
}
