"use client";

import {
  ChangeEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ArrowLeft,
  ArrowUpDown,
  Check,
  CheckCircle2,
  Clock3,
  FileText,
  FileUp,
  Files,
  Filter,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from "lucide-react";

const API_URL =
  process.env.NEXT_PUBLIC_API_URL ??
  (process.env.NODE_ENV === "development" ? "http://localhost:5000" : "");

interface DocumentItem {
  id: string;
  original_name: string;
  file_size: number | string;
  status: string;
  version: number;
  created_at: string;
  updated_at?: string;
}

type SortOption = "newest" | "oldest" | "name" | "largest";

async function apiRequest<T>(
  endpoint: string,
  token: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("Authorization", `Bearer ${token}`);

  if (
    options.body &&
    !(options.body instanceof FormData) &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${API_URL}${endpoint}`, {
    ...options,
    headers,
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      result.message || "Something went wrong. Please try again."
    );
  }

  return result as T;
}

function formatFileSize(size: number | string): string {
  const bytes = Number(size);

  if (!Number.isFinite(bytes) || bytes < 0) return "Unknown size";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatDate(date: string): string {
  const parsed = new Date(date);

  if (Number.isNaN(parsed.getTime())) return "Unknown date";

  return parsed.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function getStatusLabel(status: string): string {
  if (status.toLowerCase() === "completed") return "Processed";
  if (status.toLowerCase() === "processing") return "Processing";
  if (status.toLowerCase() === "failed") return "Failed";

  return status || "Unknown";
}

export default function DocumentsPage() {
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [token, setToken] = useState("");
  const [pageLoading, setPageLoading] = useState(true);
  const [uploadLoading, setUploadLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<SortOption>("newest");
  const [statusFilter, setStatusFilter] = useState("all");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [replacingId, setReplacingId] = useState("");
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);

  const loadDocuments = useCallback(async (authToken: string) => {
    const result = await apiRequest<{
      success: boolean;
      documents: DocumentItem[];
    }>("/api/documents", authToken);

    setDocuments(result.documents || []);
    setSelectedIds([]);
  }, []);

  useEffect(() => {
    const savedToken = localStorage.getItem("documind_token");

    if (!savedToken) {
      window.location.replace("/");
      return;
    }

    setToken(savedToken);

    loadDocuments(savedToken)
      .catch((err: unknown) => {
        const message =
          err instanceof Error ? err.message : "Unable to load documents.";

        if (
          message.toLowerCase().includes("token") ||
          message.toLowerCase().includes("authentication") ||
          message.toLowerCase().includes("unauthorized")
        ) {
          localStorage.removeItem("documind_token");
          window.location.replace("/");
          return;
        }

        setError(message);
      })
      .finally(() => setPageLoading(false));
  }, [loadDocuments]);

  const filteredDocuments = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();

    const result = documents.filter((document) => {
      const matchesSearch = document.original_name
        .toLowerCase()
        .includes(normalizedSearch);

      const matchesStatus =
        statusFilter === "all" ||
        document.status.toLowerCase() === statusFilter;

      return matchesSearch && matchesStatus;
    });

    return result.sort((a, b) => {
      if (sortBy === "name") {
        return a.original_name.localeCompare(b.original_name);
      }

      if (sortBy === "largest") {
        return Number(b.file_size) - Number(a.file_size);
      }

      const dateA = new Date(a.created_at).getTime();
      const dateB = new Date(b.created_at).getTime();

      return sortBy === "newest" ? dateB - dateA : dateA - dateB;
    });
  }, [documents, search, sortBy, statusFilter]);

  const allVisibleSelected =
    filteredDocuments.length > 0 &&
    filteredDocuments.every((document) =>
      selectedIds.includes(document.id)
    );

  const handleUpload = async (file?: File) => {
    if (!file || !token) return;

    if (
      file.type !== "application/pdf" &&
      !file.name.toLowerCase().endsWith(".pdf")
    ) {
      setError("Please select a PDF file.");
      return;
    }

    setError("");
    setNotice("");
    setUploadLoading(true);

    try {
      const formData = new FormData();
      formData.append("file", file);

      const result = await apiRequest<{
        success: boolean;
        message: string;
      }>("/api/documents/upload", token, {
        method: "POST",
        body: formData,
      });

      await loadDocuments(token);
      setNotice(result.message || "Document uploaded successfully.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to upload document."
      );
    } finally {
      setUploadLoading(false);

      if (uploadInputRef.current) {
        uploadInputRef.current.value = "";
      }
    }
  };

  const handleReplace = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    const documentId = replacingId;

    if (!file || !documentId || !token) return;

    if (
      file.type !== "application/pdf" &&
      !file.name.toLowerCase().endsWith(".pdf")
    ) {
      setError("Please select a PDF file.");
      event.target.value = "";
      return;
    }

    setError("");
    setNotice("");
    setUploadLoading(true);

    try {
      const formData = new FormData();
      formData.append("file", file);

      const result = await apiRequest<{
        success: boolean;
        message: string;
      }>(`/api/documents/${documentId}/replace`, token, {
        method: "PUT",
        body: formData,
      });

      await loadDocuments(token);
      setNotice(result.message || "Document replaced successfully.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to replace document."
      );
    } finally {
      setUploadLoading(false);
      setReplacingId("");

      if (replaceInputRef.current) {
        replaceInputRef.current.value = "";
      }
    }
  };

  const handleDelete = async (ids: string[]) => {
    if (!token || ids.length === 0 || deleting) return;

    const confirmed = window.confirm(
      ids.length === 1
        ? "Are you sure you want to delete this document? This action cannot be undone."
        : `Are you sure you want to delete ${ids.length} documents? This action cannot be undone.`
    );

    if (!confirmed) return;

    setDeleting(true);
    setError("");
    setNotice("");

    try {
      const results = await Promise.allSettled(
        ids.map((id) =>
          apiRequest<{ success: boolean }>(
            `/api/documents/${id}`,
            token,
            { method: "DELETE" }
          )
        )
      );

      const deletedCount = results.filter(
        (result) => result.status === "fulfilled"
      ).length;

      await loadDocuments(token);

      if (deletedCount === ids.length) {
        setNotice(
          ids.length === 1
            ? "Document deleted successfully."
            : `${deletedCount} documents deleted successfully.`
        );
      } else {
        setError(
          `${deletedCount} of ${ids.length} documents deleted. Some documents could not be deleted.`
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to delete documents."
      );
    } finally {
      setDeleting(false);
    }
  };

  const toggleSelection = (id: string) => {
    setSelectedIds((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id]
    );
  };

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      const visibleIds = new Set(
        filteredDocuments.map((document) => document.id)
      );

      setSelectedIds((current) =>
        current.filter((id) => !visibleIds.has(id))
      );
    } else {
      setSelectedIds((current) => [
        ...new Set([
          ...current,
          ...filteredDocuments.map((document) => document.id),
        ]),
      ]);
    }
  };

  const totalStorage = documents.reduce(
    (total, document) => total + Number(document.file_size || 0),
    0
  );

  if (pageLoading) {
    return (
      <main className="documents-loading">
        <Loader2 size={28} className="documents-spinner" />
        <span>Loading your documents...</span>
      </main>
    );
  }

  return (
    <main className="documents-page">
      <input
        ref={uploadInputRef}
        type="file"
        accept="application/pdf,.pdf"
        hidden
        onChange={(event) => handleUpload(event.target.files?.[0])}
      />

      <input
        ref={replaceInputRef}
        type="file"
        accept="application/pdf,.pdf"
        hidden
        onChange={handleReplace}
      />

      <header className="documents-topbar">
        <a href="/" className="documents-brand">
          <span className="documents-brand-icon">
            <Files size={21} />
          </span>
          <span>
            <strong>DocuMind</strong>
            <small>AI WORKSPACE</small>
          </span>
        </a>

        <a href="/" className="documents-back-link">
          <ArrowLeft size={16} />
          Back to workspace
        </a>
      </header>

      <section className="documents-content">
        <div className="documents-heading-row">
          <div>
            <div className="documents-eyebrow">
              <ShieldCheck size={14} />
              YOUR KNOWLEDGE LIBRARY
            </div>
            <h1>Documents</h1>
            <p>
              Organize, manage, and explore your uploaded PDF documents.
            </p>
          </div>

          <button
            type="button"
            className="documents-upload-button"
            onClick={() => uploadInputRef.current?.click()}
            disabled={uploadLoading}
          >
            {uploadLoading ? (
              <Loader2 size={17} className="documents-spinner" />
            ) : (
              <Upload size={17} />
            )}
            Upload PDF
          </button>
        </div>

        {error && (
          <div className="documents-alert documents-alert-error">
            <AlertCircleIcon />
            <span>{error}</span>
            <button type="button" onClick={() => setError("")}>
              <X size={16} />
            </button>
          </div>
        )}

        {notice && (
          <div className="documents-alert documents-alert-success">
            <CheckCircle2 size={17} />
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice("")}>
              <X size={16} />
            </button>
          </div>
        )}

        <div className="documents-stats">
          <div className="documents-stat-card">
            <div className="documents-stat-icon">
              <Files size={19} />
            </div>
            <div>
              <span>Total documents</span>
              <strong>{documents.length}</strong>
            </div>
          </div>

          <div className="documents-stat-card">
            <div className="documents-stat-icon">
              <CheckCircle2 size={19} />
            </div>
            <div>
              <span>Successfully processed</span>
              <strong>
                {
                  documents.filter(
                    (document) =>
                      document.status.toLowerCase() === "completed"
                  ).length
                }
              </strong>
            </div>
          </div>

          <div className="documents-stat-card">
            <div className="documents-stat-icon">
              <FileText size={19} />
            </div>
            <div>
              <span>Storage used</span>
              <strong>{formatFileSize(totalStorage)}</strong>
            </div>
          </div>
        </div>

        <section className="documents-library">
          <div className="documents-library-heading">
            <div>
              <h2>Your library</h2>
              <p>
                {filteredDocuments.length} of {documents.length} documents
              </p>
            </div>

            <button
              type="button"
              className="documents-refresh-button"
              onClick={() => {
                setError("");
                setNotice("");
                loadDocuments(token).catch((err: unknown) =>
                  setError(
                    err instanceof Error
                      ? err.message
                      : "Unable to refresh documents."
                  )
                );
              }}
              title="Refresh documents"
            >
              <RefreshCw size={16} />
              Refresh
            </button>
          </div>

          <div className="documents-toolbar">
            <div className="documents-search">
              <Search size={17} />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search documents..."
                aria-label="Search documents"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label="Clear search"
                >
                  <X size={15} />
                </button>
              )}
            </div>

            <label className="documents-select-control">
              <Filter size={15} />
              <select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
                aria-label="Filter by status"
              >
                <option value="all">All statuses</option>
                <option value="completed">Processed</option>
                <option value="processing">Processing</option>
                <option value="failed">Failed</option>
              </select>
            </label>

            <label className="documents-select-control">
              <ArrowUpDown size={15} />
              <select
                value={sortBy}
                onChange={(event) =>
                  setSortBy(event.target.value as SortOption)
                }
                aria-label="Sort documents"
              >
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="name">Name A–Z</option>
                <option value="largest">Largest first</option>
              </select>
            </label>
          </div>

          {selectedIds.length > 0 && (
            <div className="documents-selection-bar">
              <div>
                <Check size={16} />
                <strong>{selectedIds.length} selected</strong>
              </div>
              <button
                type="button"
                onClick={() => handleDelete(selectedIds)}
                disabled={deleting}
              >
                {deleting ? (
                  <Loader2 size={15} className="documents-spinner" />
                ) : (
                  <Trash2 size={15} />
                )}
                Delete selected
              </button>
              <button
                type="button"
                className="documents-clear-selection"
                onClick={() => setSelectedIds([])}
              >
                Clear
              </button>
            </div>
          )}

          {filteredDocuments.length > 0 ? (
            <>
              <div className="documents-select-all">
                <label>
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAll}
                  />
                  <span>Select all visible</span>
                </label>
              </div>

              <div className="documents-grid">
                {filteredDocuments.map((document) => {
                  const selected = selectedIds.includes(document.id);
                  const completed =
                    document.status.toLowerCase() === "completed";

                  return (
                    <article
                      className={`document-card ${
                        selected ? "document-card-selected" : ""
                      }`}
                      key={document.id}
                    >
                      <div className="document-card-top">
                        <label
                          className="document-card-checkbox"
                          title="Select document"
                        >
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={() => toggleSelection(document.id)}
                            aria-label={`Select ${document.original_name}`}
                          />
                        </label>

                        <div className="document-file-icon">
                          <FileText size={25} />
                          <span>PDF</span>
                        </div>

                        <span
                          className={`document-status ${
                            completed
                              ? "document-status-complete"
                              : document.status.toLowerCase() === "failed"
                                ? "document-status-failed"
                                : "document-status-pending"
                          }`}
                        >
                          {completed ? (
                            <CheckCircle2 size={13} />
                          ) : (
                            <Clock3 size={13} />
                          )}
                          {getStatusLabel(document.status)}
                        </span>
                      </div>

                      <div className="document-card-info">
                        <h3 title={document.original_name}>
                          {document.original_name}
                        </h3>
                        <p>
                          {formatFileSize(document.file_size)}
                          <span>·</span>
                          {formatDate(document.created_at)}
                        </p>
                      </div>

                      <div className="document-card-footer">
                        <span>Version {document.version || 1}</span>

                        <div className="document-card-actions">
                          <button
                            type="button"
                            title="Replace PDF"
                            aria-label={`Replace ${document.original_name}`}
                            disabled={uploadLoading}
                            onClick={() => {
                              setReplacingId(document.id);
                              replaceInputRef.current?.click();
                            }}
                          >
                            <RefreshCw size={15} />
                          </button>

                          <button
                            type="button"
                            title="Delete document"
                            aria-label={`Delete ${document.original_name}`}
                            disabled={deleting}
                            onClick={() => handleDelete([document.id])}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="documents-empty">
              <div className="documents-empty-icon">
                <FileUp size={30} />
              </div>
              <h3>
                {documents.length === 0
                  ? "Your library is empty"
                  : "No matching documents"}
              </h3>
              <p>
                {documents.length === 0
                  ? "Upload your first PDF to start building your AI-powered knowledge library."
                  : "Try another search term or change your filters."}
              </p>
              {documents.length === 0 ? (
                <button
                  type="button"
                  className="documents-upload-button"
                  onClick={() => uploadInputRef.current?.click()}
                  disabled={uploadLoading}
                >
                  <Upload size={16} />
                  Upload your first PDF
                </button>
              ) : (
                <button
                  type="button"
                  className="documents-empty-reset"
                  onClick={() => {
                    setSearch("");
                    setStatusFilter("all");
                  }}
                >
                  Clear filters
                </button>
              )}
            </div>
          )}
        </section>

        <footer className="documents-footer">
          <ShieldCheck size={15} />
          Your documents are private and accessible only through your account.
        </footer>
      </section>
    </main>
  );
}

function AlertCircleIcon() {
  return <span className="documents-alert-symbol">!</span>;
}
