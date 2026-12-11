
"use client";

import dynamic from "next/dynamic";

import {
  FormEvent,
  ChangeEvent,
  DragEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Copy,
  FileText,
  FileUp,
  History,
  LogOut,
  Menu,
  MessageSquare,
  MoreHorizontal,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  ArrowUpRight,
  UserRound,
  Clock3,
  PanelRightClose,
  RefreshCw,
} from "lucide-react";

const PdfViewer = dynamic(() => import("../components/PdfViewer"), { ssr: false });

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

interface User {
  id: string;
  name: string;
  email: string;
}

interface DocumentItem {
  id: string;
  original_name: string;
  file_size: number | string;
  status: string;
  version: number;
  created_at: string;
}

interface ChatSession {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

interface Citation {
  sourceId: string;
  documentId: string;
  documentName: string;
  pageNumber: number;
  chunkId: string;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
  followUpQuestions?: string[];
  created_at: string;
}

async function apiRequest<T>(
  endpoint: string,
  token?: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers);

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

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
      result.message || `Request failed (${response.status})`
    );
  }

  return result as T;
}

const suggestions = [
  {
    icon: BookOpen,
    title: "Summarize this document",
    description: "Get the main ideas and takeaways",
    prompt: "Summarize this document",
  },
  {
    icon: Sparkles,
    title: "Find key points",
    description: "Understand the most important details",
    prompt: "What are the key points in this document?",
  },
  {
    icon: Clock3,
    title: "Important dates & numbers",
    description: "Extract facts, figures, and dates",
    prompt: "Find the important dates and numbers",
  },
  {
    icon: CircleHelp,
    title: "Explain something simply",
    description: "Make complex ideas easier to understand",
    prompt: "Explain the main concepts in simple terms",
  },
];

export default function Home() {
  const [token, setToken] = useState("");
  const [user, setUser] = useState<User | null>(null);

  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  const [activeSessionId, setActiveSessionId] = useState("");
  const [selectedDocumentId, setSelectedDocumentId] = useState("");
  const [question, setQuestion] = useState("");

  const [authLoading, setAuthLoading] = useState(false);
  const [chatLoading, setChatLoading] = useState(false);
  const [regenerationStyle, setRegenerationStyle] = useState<
    "detailed" | "simplified" | "professional"
  >("detailed");
  const [uploadLoading, setUploadLoading] = useState(false);
  const [replacingDocumentId, setReplacingDocumentId] = useState("");
  const [pageLoading, setPageLoading] = useState(true);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [sourcePanel, setSourcePanel] = useState<Citation | null>(null);
  const [pdfPreviewDocument, setPdfPreviewDocument] =
  useState<DocumentItem | null>(null);
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState("");
  const [pdfPreviewPage, setPdfPreviewPage] = useState(1);
  const [pdfPreviewLoading, setPdfPreviewLoading] = useState(false);
  const [pdfSplitRatio, setPdfSplitRatio] = useState(50);
  const [isPdfResizing, setIsPdfResizing] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [copiedMessageId, setCopiedMessageId] = useState("");
  const [documentDropdownOpen, setDocumentDropdownOpen] = useState(false);
  const documentDropdownRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const chatLayoutRef = useRef<HTMLDivElement>(null);

  const loadDocuments = async (authToken: string) => {
    const result = await apiRequest<{
      success: boolean;
      documents: DocumentItem[];
    }>("/api/documents", authToken);

    setDocuments(result.documents || []);
  };

  const loadSessions = async (authToken: string) => {
    const result = await apiRequest<{
      success: boolean;
      sessions: ChatSession[];
    }>("/api/chat/sessions", authToken);

    setSessions(result.sessions || []);
  };

  const loadMessages = async (
    authToken: string,
    sessionId: string
  ) => {
    const result = await apiRequest<{
      success: boolean;
      messages: ChatMessage[];
    }>(
      `/api/chat/sessions/${sessionId}/messages`,
      authToken
    );

    setMessages(result.messages || []);
    setActiveSessionId(sessionId);
    setSourcePanel(null);
    setMobileSidebarOpen(false);
  };

  const loadWorkspace = async (authToken: string) => {
    await Promise.all([
      loadDocuments(authToken),
      loadSessions(authToken),
    ]);
  };

  useEffect(() => {
    const restoreSession = async () => {
      const savedToken = localStorage.getItem("documind_token");

      if (!savedToken) {
        setPageLoading(false);
        return;
      }

      try {
        const profile = await apiRequest<{
          success: boolean;
          user: User;
        }>("/api/auth/profile", savedToken);

        setToken(savedToken);
        setUser(profile.user);
        await loadWorkspace(savedToken);
      } catch {
        localStorage.removeItem("documind_token");
      } finally {
        setPageLoading(false);
      }
    };

    void restoreSession();
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "end",
    });
  }, [messages, chatLoading]);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 180)}px`;
  }, [question]);

  const handleAuth = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setNotice("");
    setAuthLoading(true);

    try {
      const endpoint =
        authMode === "login"
          ? "/api/auth/login"
          : "/api/auth/signup";

      const body =
        authMode === "login"
          ? {
              email: authEmail,
              password: authPassword,
            }
          : {
              name: authName,
              email: authEmail,
              password: authPassword,
            };

      const result = await apiRequest<{
        success: boolean;
        token: string;
        user: User;
      }>(endpoint, undefined, {
        method: "POST",
        body: JSON.stringify(body),
      });

      localStorage.setItem("documind_token", result.token);

      setToken(result.token);
      setUser(result.user);
      setAuthPassword("");

      await loadWorkspace(result.token);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Authentication failed."
      );
    } finally {
      setAuthLoading(false);
    }
  };
    useEffect(() => {
      const handleClickOutside = (event: MouseEvent) => {
        if (
          documentDropdownRef.current &&
          !documentDropdownRef.current.contains(event.target as Node)
        ) {
          setDocumentDropdownOpen(false);
        }
      };

      document.addEventListener("mousedown", handleClickOutside);

      return () => {
        document.removeEventListener("mousedown", handleClickOutside);
      };
    }, []);
  const handleLogout = () => {
    localStorage.removeItem("documind_token");
    setToken("");
    setUser(null);
    setDocuments([]);
    setSessions([]);
    setMessages([]);
    setActiveSessionId("");
    setSelectedDocumentId("");
    setSourcePanel(null);
    closePdfPreview();
    setNotice("");
    setError("");
  };

  const uploadFile = async (file: File) => {
    if (!token) return;

    if (
      file.type !== "application/pdf" &&
      !file.name.toLowerCase().endsWith(".pdf")
    ) {
      setError("Please select a PDF file.");
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setError("The maximum file size is 10 MB.");
      return;
    }

    setError("");
    setNotice("");
    setUploadLoading(true);

    const formData = new FormData();
    formData.append("file", file);

    try {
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
        err instanceof Error ? err.message : "Upload failed."
      );
    } finally {
      setUploadLoading(false);
    }
  };

  const handleUpload = async (
    event: ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (file) {
      await uploadFile(file);
    }
  };

  const handleReplaceUpload = async (
    event: ChangeEvent<HTMLInputElement>,
    documentId: string
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file || !token) return;

    if (
      file.type !== "application/pdf" &&
      !file.name.toLowerCase().endsWith(".pdf")
    ) {
      setError("Please select a PDF file.");
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setError("The maximum file size is 10 MB.");
      return;
    }

    const existingDocument = documents.find(
      (document) => document.id === documentId
    );

    if (!existingDocument) {
      setError("The document could not be found.");
      return;
    }

    if (replacingDocumentId) return;

    const confirmed = window.confirm(
      `Replace "${existingDocument.original_name}" with "${file.name}"?\n\nThe existing document content and its indexed chunks will be replaced.`
    );

    if (!confirmed) return;

    setError("");
    setNotice("");
    setReplacingDocumentId(documentId);

    const formData = new FormData();
    formData.append("file", file);

    try {
      const result = await apiRequest<{
        success: boolean;
        message: string;
      }>(`/api/documents/${documentId}/replace`, token, {
        method: "PUT",
        body: formData,
      });

      await loadDocuments(token);

      setNotice(
        result.message || "Document replaced successfully."
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to replace document."
      );
    } finally {
      setReplacingDocumentId("");
    }
  };

  const handleDrop = async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);

    const file = event.dataTransfer.files?.[0];
    if (file) await uploadFile(file);
  };

  const handleDeleteDocument = async (documentId: string) => {
    const confirmed = window.confirm(
      "Delete this document and its associated chunks?"
    );

    if (!confirmed || !token) return;

    setError("");
    setNotice("");

    try {
      await apiRequest(
        `/api/documents/${documentId}`,
        token,
        { method: "DELETE" }
      );

      setDocuments((current) =>
        current.filter((document) => document.id !== documentId)
      );

      if (selectedDocumentId === documentId) {
        setSelectedDocumentId("");
      }

      setNotice("Document deleted successfully.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to delete document."
      );
    }
  };
    
  const openPdfPreview = async (
    documentId: string,
    pageNumber = 1
  ) => {
    if (!token) return;

    const selectedDocument = documents.find(
      (document) => document.id === documentId
    );

    if (!selectedDocument) {
      setError("The referenced document could not be found.");
      return;
    }

    // Open the preview immediately so its loading state is visible.
    setPdfPreviewDocument(selectedDocument);
    setPdfPreviewPage(Math.max(1, pageNumber));
    setPdfPreviewUrl("");
    setPdfPreviewLoading(true);
    setError("");

    try {
      const response = await fetch(
        `${API_URL}/api/documents/${documentId}/view`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      if (!response.ok) {
        throw new Error(
          response.status === 404
            ? "The PDF file could not be found."
            : "Unable to open this PDF."
        );
      }

      const blob = await response.blob();

      if (blob.type !== "application/pdf") {
        throw new Error("The server did not return a valid PDF.");
      }

      const objectUrl = URL.createObjectURL(blob);
      setPdfPreviewUrl(objectUrl);
    } catch (err) {
      setPdfPreviewDocument(null);
      setError(
        err instanceof Error
          ? err.message
          : "Unable to open PDF."
      );
    } finally {
      setPdfPreviewLoading(false);
    }
  };

  const closePdfPreview = () => {
    setPdfPreviewDocument(null);
    setPdfPreviewUrl("");
    setPdfPreviewPage(1);
  };

  useEffect(() => {
    return () => {
      if (pdfPreviewUrl) {
        URL.revokeObjectURL(pdfPreviewUrl);
      }
    };
  }, [pdfPreviewUrl]);
  const handleNewChat = () => {
    setActiveSessionId("");
    setMessages([]);
    setQuestion("");
    setSourcePanel(null);
    setError("");
    setNotice("");
    setMobileSidebarOpen(false);
  };

  
  const sendMessage = async (messageText: string) => {
    const trimmedQuestion = messageText.trim();

    if (!trimmedQuestion || !token || chatLoading) return;

    if (documents.length === 0) {
      setError("Upload a PDF before asking questions.");
      return;
    }

    setError("");
    setNotice("");
    setChatLoading(true);
    setQuestion("");

    const optimisticMessage: ChatMessage = {
      id: `temporary-${Date.now()}`,
      role: "user",
      content: trimmedQuestion,
      created_at: new Date().toISOString(),
    };

    setMessages((current) => [...current, optimisticMessage]);

    try {
      const body: {
        message: string;
        sessionId?: string;
        documentId?: string;
      } = {
        message: trimmedQuestion,
      };

      if (activeSessionId) {
        body.sessionId = activeSessionId;
      }

      if (selectedDocumentId) {
        body.documentId = selectedDocumentId;
      }

      const result = await apiRequest<{
        success: boolean;
        sessionId: string;
        userMessage: ChatMessage;
        assistantMessage: ChatMessage;
      }>("/api/chat", token, {
        method: "POST",
        body: JSON.stringify(body),
      });

      setActiveSessionId(result.sessionId);

      setMessages((current) => [
        ...current.filter(
          (message) => message.id !== optimisticMessage.id
        ),
        result.userMessage,
        result.assistantMessage,
      ]);

      await loadSessions(token);
    } catch (err) {
      setMessages((current) =>
        current.filter(
          (message) => message.id !== optimisticMessage.id
        )
      );

      setQuestion(trimmedQuestion);

      setError(
        err instanceof Error ? err.message : "Unable to send message."
      );
    } finally {
      setChatLoading(false);
    }
  };

  const handleSendMessage = async (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    await sendMessage(question);
  };

  const handleRegenerate = async (style: "detailed" | "simplified" | "professional") => {
    if (!token || !activeSessionId || chatLoading) return;

    const lastUserMessage = [...messages]
      .reverse()
      .find((message) => message.role === "user");

    const lastAssistantMessage = [...messages]
      .reverse()
      .find((message) => message.role === "assistant");

    if (!lastUserMessage) return;

    setError("");
    setNotice("");
    setChatLoading(true);

    try {
      const result = await apiRequest<{
        success: boolean;
        sessionId: string;
        assistantMessage: ChatMessage;
      }>("/api/chat", token, {
        method: "POST",
        body: JSON.stringify({
          message: lastUserMessage.content,
          sessionId: activeSessionId,
          documentId: selectedDocumentId || undefined,
          regenerate: true,
          regenerationStyle: style,
        }),
      });

      setMessages((current) => {
        if (!lastAssistantMessage) {
          return [...current, result.assistantMessage];
        }

        return current.map((message) =>
          message.id === lastAssistantMessage.id
            ? result.assistantMessage
            : message
        );
      });

      await loadSessions(token);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to regenerate the response."
      );
    } finally {
      setChatLoading(false);
    }
  };


  const handleCopy = async (message: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopiedMessageId(message.id);
      window.setTimeout(() => setCopiedMessageId(""), 1800);
    } catch {
      setError("Unable to copy this message.");
    }
  };

  const formatFileSize = (size: number | string) => {
    const bytes = Number(size);

    if (!Number.isFinite(bytes)) return "Unknown size";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) {
      return `${(bytes / 1024).toFixed(1)} KB`;
    }

    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const formatDate = (date: string) =>
    new Date(date).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });

  if (pageLoading) {
    return (
      <main className="loading-screen">
        <div className="loading-logo">D</div>
        <div className="loading-spinner" />
        <p>Preparing your workspace...</p>
      </main>
    );
  }

  if (!user || !token) {
    return (
      <main className="auth-page">
        <section className="auth-brand-panel">
          <div className="brand-lockup">
            <div className="brand-icon">D</div>
            <span>
              DocuMind<span className="brand-ai"> AI</span>
            </span>
          </div>

          <div className="auth-brand-content">
            <div className="eyebrow">
              <span className="eyebrow-dot" />
              YOUR DOCUMENT INTELLIGENCE WORKSPACE
            </div>

            <h1>
              Read between
              <br />
              <span>every line.</span>
            </h1>

            <p>
              Your PDFs hold the answers. Start a conversation,
              explore the details, and find what matters â€” with
              evidence you can trace back to the page.
            </p>

            <div className="auth-preview">
              <div className="auth-preview-top">
                <div className="auth-preview-dot" />
                <span>DOCUMENT CHAT</span>
                <span className="preview-live">â— LIVE</span>
              </div>
              <div className="preview-question">
                What are the main findings in this report?
              </div>
              <div className="preview-answer">
                <div className="preview-answer-icon">
                  <Sparkles size={15} />
                </div>
                <div>
                  <strong>Here are the key findings.</strong>
                  <p>
                    The report highlights three major themes,
                    supported by the data in the document.
                  </p>
                  <span className="preview-citation">
                    <FileText size={11} /> Source 1 Â· Page 04
                  </span>
                </div>
              </div>
            </div>

            <div className="feature-list">
              <div className="feature-item">
                <span className="feature-check">
                  <Check size={14} />
                </span>
                Understand lengthy documents faster
              </div>
              <div className="feature-item">
                <span className="feature-check">
                  <Check size={14} />
                </span>
                Get answers with page-level citations
              </div>
              <div className="feature-item">
                <span className="feature-check">
                  <Check size={14} />
                </span>
                Keep your document workspace private
              </div>
            </div>
          </div>

          <div className="auth-footer">
            Built for focused reading and better understanding.
          </div>
        </section>

        <section className="auth-form-panel">
          <div className="auth-form-wrap">
            <div className="mobile-brand brand-lockup">
              <div className="brand-icon">D</div>
              <span>
                DocuMind<span className="brand-ai"> AI</span>
              </span>
            </div>

            <div className="auth-heading">
              <span className="section-kicker">
                {authMode === "login" ? "WELCOME BACK" : "GET STARTED"}
              </span>
              <h2>
                {authMode === "login"
                  ? "Welcome back."
                  : "Create your account."}
              </h2>
              <p>
                {authMode === "login"
                  ? "Sign in to continue to your workspace."
                  : "A clearer way to work with your documents starts here."}
              </p>
            </div>

            <form className="auth-form" onSubmit={handleAuth}>
              {authMode === "signup" && (
                <label>
                  Full name
                  <input
                    type="text"
                    placeholder="Your name"
                    value={authName}
                    onChange={(event) => setAuthName(event.target.value)}
                    minLength={2}
                    maxLength={100}
                    autoComplete="name"
                    required
                  />
                </label>
              )}

              <label>
                Email address
                <input
                  type="email"
                  placeholder="you@example.com"
                  value={authEmail}
                  onChange={(event) => setAuthEmail(event.target.value)}
                  autoComplete="email"
                  required
                />
              </label>

              <label>
                Password
                <div className="password-field">
                  <input
                    type={showPassword ? "text" : "password"}
                    placeholder={
                      authMode === "signup"
                        ? "At least 8 characters"
                        : "Enter your password"
                    }
                    value={authPassword}
                    onChange={(event) =>
                      setAuthPassword(event.target.value)
                    }
                    minLength={authMode === "signup" ? 8 : 1}
                    maxLength={72}
                    autoComplete={
                      authMode === "login"
                        ? "current-password"
                        : "new-password"
                    }
                    required
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    aria-label={
                      showPassword ? "Hide password" : "Show password"
                    }
                    onClick={() => setShowPassword((value) => !value)}
                  >
                    {showPassword ? (
                      <EyeOff size={17} />
                    ) : (
                      <Eye size={17} />
                    )}
                  </button>
                </div>
              </label>

              {error && (
                <div className="alert alert-error">
                  <AlertCircle size={16} />
                  {error}
                </div>
              )}

              <button
                className="primary-button auth-submit"
                type="submit"
                disabled={authLoading}
              >
                {authLoading
                  ? "Please wait..."
                  : authMode === "login"
                    ? "Sign in to workspace"
                    : "Create account"}
                <ArrowUpRight size={17} />
              </button>
            </form>

            <div className="auth-switch">
              {authMode === "login"
                ? "New to DocuMind?"
                : "Already have an account?"}
              <button
                type="button"
                onClick={() => {
                  setAuthMode(
                    authMode === "login" ? "signup" : "login"
                  );
                  setError("");
                  setShowPassword(false);
                }}
              >
                {authMode === "login" ? "Create an account" : "Sign in"}
              </button>
            </div>

            <div className="auth-privacy">
              <ShieldCheck size={15} />
              Your documents are accessible only through your account.
            </div>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main
      className={`workspace ${mobileSidebarOpen ? "sidebar-is-open" : ""}`}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes("Files")) {
          event.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) {
          setDragging(false);
        }
      }}
      onDrop={handleDrop}
    >
      {mobileSidebarOpen && (
        <button
          className="mobile-sidebar-backdrop"
          aria-label="Close sidebar"
          onClick={() => setMobileSidebarOpen(false)}
        />
      )}

      <aside className="sidebar">
        <div className="sidebar-top">
          <div className="sidebar-brand brand-lockup">
            <div className="brand-icon">D</div>
            <span>
              DocuMind<span className="brand-ai"> AI</span>
            </span>
          </div>
          <button
            className="sidebar-close mobile-only"
            onClick={() => setMobileSidebarOpen(false)}
            aria-label="Close sidebar"
          >
            <X size={18} />
          </button>
        </div>

        <button
          className="new-chat-button"
          onClick={handleNewChat}
        >
          <Plus size={17} />
          <span>New conversation</span>
          <span className="new-chat-shortcut">âŒ˜ K</span>
        </button>

        <a href="/documents" className="sidebar-nav-link">
          <FileText size={17} />
          <span>Manage documents</span>
          <ArrowUpRight size={14} />
        </a>

        <div className="sidebar-section library-section">
          <div className="sidebar-section-heading">
            <span>YOUR LIBRARY</span>
            <span className="sidebar-count">{documents.length}</span>
          </div>

          <button
            className="sidebar-upload"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploadLoading || !!replacingDocumentId}
          >
            <FileUp size={16} />
            <span>
              {uploadLoading ? "Uploading document..." : "Upload a PDF"}
            </span>
            <Plus size={15} className="upload-plus" />
          </button>

          <input
            ref={fileInputRef}
            id="document-upload"
            type="file"
            accept=".pdf,application/pdf"
            className="sr-only"
            aria-label="Upload a PDF"
            onChange={handleUpload}
          />

          <div className="sidebar-document-list">
            {documents.length === 0 ? (
              <div className="sidebar-empty">
                <FileText size={18} />
                <span>Your PDFs will appear here.</span>
              </div>
            ) : (
              documents.map((document) => (
                <div
                  className={`sidebar-document ${
                    selectedDocumentId === document.id
                      ? "document-selected"
                      : ""
                  }`}
                  key={document.id}
                >
                  <button
                    type="button"
                    className="document-select"
                    onClick={() =>
                      setSelectedDocumentId((current) =>
                        current === document.id ? "" : document.id
                      )
                    }
                    title={`Use ${document.original_name} as the chat scope`}
                    aria-label={`Select ${document.original_name} for chat`}
                  >
                    <span className="pdf-icon">
                      <FileText size={16} />
                    </span>

                    <span className="sidebar-document-info">
                      <span title={document.original_name}>
                        {document.original_name}
                      </span>

                      <small>
                        {formatFileSize(document.file_size)}
                        {document.version > 1
                          ? ` Â· v${document.version}`
                          : ""}
                      </small>
                    </span>
                  </button>

                  <div className="document-actions">
                    <button
                  type="button"
                  className="document-menu-button"
                  title="Preview PDF"
                  aria-label={`Preview ${document.original_name}`}
                  onClick={() => void openPdfPreview(document.id)}
                >
                  <Eye size={15} />
                </button>
                    <label
                      htmlFor={`replace-document-${document.id}`}
                      className="document-menu-button document-replace-button"
                      title="Replace document"
                      aria-label="Replace document"
                      aria-disabled={!!replacingDocumentId}
                      tabIndex={replacingDocumentId ? -1 : 0}
                    >
                      {replacingDocumentId === document.id ? (
                        <span className="loading-spinner" />
                      ) : (
                        <RefreshCw size={15} />
                      )}

                      <input
                        id={`replace-document-${document.id}`}
                        type="file"
                        accept=".pdf,application/pdf"
                        className="sr-only"
                        aria-label="Replace document"
                        disabled={!!replacingDocumentId}
                        onChange={(event) =>
                          void handleReplaceUpload(event, document.id)
                        }
                      />
                    </label>

                    <button
                      type="button"
                      className="document-menu-button"
                      title="Delete document"
                      aria-label={`Delete ${document.original_name}`}
                      onClick={() =>
                        void handleDeleteDocument(document.id)
                      }
                      disabled={!!replacingDocumentId}
                    >
                      <MoreHorizontal size={17} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="sidebar-section history-section">
          <div className="sidebar-section-heading">
            <span>RECENT CONVERSATIONS</span>
            <span className="sidebar-count">{sessions.length}</span>
          </div>

          <div className="session-list">
            {sessions.map((session) => (
              <button
                key={session.id}
                className={`session-button ${
                  activeSessionId === session.id ? "active" : ""
                }`}
                onClick={() => {
                  setError("");
                  setNotice("");
                  void loadMessages(token, session.id).catch((err) =>
                    setError(
                      err instanceof Error
                        ? err.message
                        : "Unable to load chat."
                    )
                  );
                }}
              >
                <MessageSquare size={15} />
                <span className="session-title">{session.title}</span>
                <span className="session-date">
                  {formatDate(session.updated_at || session.created_at)}
                </span>
              </button>
            ))}

            {sessions.length === 0 && (
              <div className="sidebar-empty">
                <History size={17} />
                <span>Your conversations will appear here.</span>
              </div>
            )}
          </div>
        </div>

        <div className="sidebar-bottom">
          <div className="sidebar-security">
            <ShieldCheck size={15} />
            <span>Your workspace is private</span>
          </div>

          <div className="sidebar-user">
            <div className="user-avatar">
              {user.name.charAt(0).toUpperCase()}
            </div>
            <div className="sidebar-user-info">
              <strong title={user.name}>{user.name}</strong>
              <small title={user.email}>{user.email}</small>
            </div>
            <button
              className="logout-button"
              title="Sign out"
              aria-label="Sign out"
              onClick={handleLogout}
            >
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>

      <section className="main-panel">
        <header className="workspace-header">
          <div className="header-left">
            <button
              className="mobile-menu-button"
              aria-label="Open sidebar"
              onClick={() => setMobileSidebarOpen(true)}
            >
              <Menu size={20} />
            </button>

            <div className="header-breadcrumb">
              <span className="header-kicker">WORKSPACE</span>
              <ChevronRight size={14} />
              <span className="header-current">
                {activeSessionId ? "Conversation" : "New conversation"}
              </span>
            </div>
          </div>

          <div className="header-right">
            <div
  className={`header-document-select custom-document-dropdown ${
    documentDropdownOpen ? "dropdown-open" : ""
  }`}
  ref={documentDropdownRef}
>
  <button
    type="button"
    className="document-dropdown-trigger"
    aria-label="Choose a document"
    aria-haspopup="listbox"
    aria-expanded={documentDropdownOpen}
    onClick={() => setDocumentDropdownOpen((open) => !open)}
  >
    <FileText size={15} />

    <span className="document-dropdown-label">
      {selectedDocumentId
        ? documents.find(
            (document) => document.id === selectedDocumentId
          )?.original_name || "All documents"
        : "All documents"}
    </span>

    <ChevronDown
      size={14}
      className="document-dropdown-chevron"
    />
  </button>

  {documentDropdownOpen && (
    <div className="document-dropdown-menu" role="listbox">
      <button
        type="button"
        role="option"
        aria-selected={!selectedDocumentId}
        className={`document-dropdown-option ${
          !selectedDocumentId ? "selected" : ""
        }`}
        onClick={() => {
          setSelectedDocumentId("");
          setDocumentDropdownOpen(false);
        }}
      >
        <span className="dropdown-option-icon">
          <BookOpen size={15} />
        </span>
        <span>All documents</span>
        {!selectedDocumentId && <Check size={15} />}
      </button>

      {documents.map((document) => {
        const selected = selectedDocumentId === document.id;

        return (
          <button
            key={document.id}
            type="button"
            role="option"
            aria-selected={selected}
            className={`document-dropdown-option ${
              selected ? "selected" : ""
            }`}
            title={document.original_name}
            onClick={() => {
              setSelectedDocumentId(document.id);
              setDocumentDropdownOpen(false);
            }}
          >
            <span className="dropdown-option-icon">
              <FileText size={15} />
            </span>
            <span className="dropdown-option-name">
              {document.original_name}
            </span>
            {selected && <Check size={15} />}
          </button>
        );
      })}
    </div>
  )}
</div>

            <div className="header-status">
              <span className="status-dot" />
              <span>Ready</span>
            </div>
          </div>
        </header>

        <div className="workspace-content">
          {error && (
            <div className="alert alert-error workspace-alert">
              <AlertCircle size={16} />
              <span>{error}</span>
              <button
                onClick={() => setError("")}
                aria-label="Dismiss error"
              >
                <X size={16} />
              </button>
            </div>
          )}

          {notice && (
            <div className="alert alert-success workspace-alert">
              <CheckCircle2 size={16} />
              <span>{notice}</span>
              <button
                onClick={() => setNotice("")}
                aria-label="Dismiss notification"
              >
                <X size={16} />
              </button>
            </div>
          )}

          {documents.length === 0 ? (
            <div className="welcome-state">
              <div className="welcome-decoration">
                <div className="welcome-icon">
                  <BookOpen size={27} strokeWidth={1.5} />
                </div>
                <span className="welcome-sparkle sparkle-one">âœ³</span>
                <span className="welcome-sparkle sparkle-two">âœ§</span>
              </div>

              <span className="section-kicker">
                YOUR PERSONAL RESEARCH SPACE
              </span>
              <h2>
                A little more clarity,
                <br />
                <em>one document at a time.</em>
              </h2>
              <p>
                Bring your PDFs into the conversation. Ask questions,
                uncover insights, and get answers grounded in the
                information you trust.
              </p>

              <button
                className="primary-button welcome-upload"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadLoading || !!replacingDocumentId}
              >
                <Upload size={17} />
                {uploadLoading ? "Uploading..." : "Upload your first PDF"}
                <ArrowUpRight size={16} />
              </button>

              <span className="upload-note">
                PDF files only <span>Â·</span> Maximum size 10 MB
              </span>

              <div className="welcome-benefits">
                <div>
                  <ShieldCheck size={16} />
                  Private by design
                </div>
                <div>
                  <FileText size={16} />
                  Page-level sources
                </div>
                <div>
                  <Sparkles size={16} />
                  AI-powered insights
                </div>
              </div>
            </div>
          ) : (
            <div
                ref={chatLayoutRef}
                className={`chat-layout ${pdfPreviewDocument ? "chat-layout-pdf-open" : ""}`}
                style={pdfPreviewDocument ? { display: "grid", gridTemplateColumns: `minmax(0, ${pdfSplitRatio}fr) 8px minmax(0, ${100 - pdfSplitRatio}fr)` } : undefined}
                onPointerMove={(event) => {
                  if (!isPdfResizing || !chatLayoutRef.current) return;
                  const bounds = chatLayoutRef.current.getBoundingClientRect();
                  const ratio = ((event.clientX - bounds.left) / bounds.width) * 100;
                  setPdfSplitRatio(Math.min(70, Math.max(30, ratio)));
                }}
                onPointerUp={() => setIsPdfResizing(false)}
                onPointerCancel={() => setIsPdfResizing(false)}
              >
              <div className="chat-main">
                {messages.length === 0 ? (
                  <div className="chat-empty-state">
                    <div className="chat-empty-symbol">
                      <Sparkles size={22} />
                    </div>
                    <span className="section-kicker">
                      YOUR DOCUMENTS, IN CONTEXT
                    </span>
                    <h2>
                      What would you like
                      <br />
                      <em>to understand?</em>
                    </h2>
                    <p>
                      Ask a question about your uploaded files.
                      Every answer is grounded in retrieved document content.
                    </p>

                    <div className="suggestion-grid">
                      {suggestions.map((suggestion) => {
                        const Icon = suggestion.icon;

                        return (
                          <button
                            key={suggestion.title}
                            className="suggestion-card"
                            onClick={() => {
                              setQuestion(suggestion.prompt);
                              textareaRef.current?.focus();
                            }}
                          >
                            <span className="suggestion-icon">
                              <Icon size={17} />
                            </span>
                            <span className="suggestion-copy">
                              <strong>{suggestion.title}</strong>
                              <small>{suggestion.description}</small>
                            </span>
                            <ArrowUpRight
                              size={15}
                              className="suggestion-arrow"
                            />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="chat-messages">
                    {messages.map((message) => (
                      <div
                        key={message.id}
                        className={`message-row ${
                          message.role === "user"
                            ? "user-row"
                            : "assistant-row"
                        }`}
                      >
                        {message.role === "assistant" && (
                          <div className="assistant-avatar">
                            <Sparkles size={16} />
                          </div>
                        )}

                        <div className="message-content">
                          <div className="message-meta">
                            <span className="message-author">
                              {message.role === "user"
                                ? "You"
                                : "DocuMind"}
                            </span>
                            <span className="message-time">
                              {new Date(
                                message.created_at
                              ).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </span>
                          </div>

                          <div className="message-bubble">
                            {message.role === "assistant" ? (
                              <div className="assistant-markdown">
                                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                                  {message.content}
                                </ReactMarkdown>
                              </div>
                            ) : (
                              message.content
                            )}
                          </div>
                          
                          {message.role === "assistant" &&
                            message.followUpQuestions &&
                            message.followUpQuestions.length > 0 && (
                              <div className="follow-up-section">
                                <div className="follow-up-heading">
                                  <Sparkles size={14} />
                                  <span>CONTINUE EXPLORING</span>
                                </div>

                                <div className="follow-up-list">
                                  {message.followUpQuestions.map(
                                    (followUp, index) => (
                                      <button
                                        key={`${message.id}-followup-${index}`}
                                        className="follow-up-chip"
                                        onClick={() => void sendMessage(followUp)}
                                        disabled={chatLoading}
                                      >
                                        <span>{followUp}</span>
                                        <ArrowUpRight size={14} />
                                      </button>
                                    )
                                  )}
                                </div>
                              </div>
                            )}

                          {message.role === "assistant" &&
                            message.citations &&
                            message.citations.length > 0 && (
                              <div className="citation-list">
                                <div className="citation-heading">
                                  <span>SOURCES</span>
                                  <span>
                                    {message.citations.length}{" "}
                                    {message.citations.length === 1
                                      ? "reference"
                                      : "references"}
                                  </span>
                                </div>

                                <div className="citation-chips">
                                  {message.citations.map(
                                    (citation, index) => (
                                      <button
                                        className="citation-chip"
                                        key={`${citation.chunkId}-${citation.sourceId}`}
                                        onClick={() => {
                                          setSourcePanel(citation);
                                          void openPdfPreview(
                                            citation.documentId,
                                            citation.pageNumber
                                          );
                                        }}
                                        title={`${citation.documentName} Â· Page ${citation.pageNumber}`}
                                      >
                                        <span className="citation-number">
                                          {index + 1}
                                        </span>
                                        <FileText size={13} />
                                        <span className="citation-name">
                                          {citation.documentName}
                                        </span>
                                        <span className="citation-page">
                                          p. {citation.pageNumber}
                                        </span>
                                      </button>
                                    )
                                  )}
                                </div>
                              </div>
                            )}

                          {message.role === "assistant" && (
                            <div className="message-actions">
                              <button
                                onClick={() => void handleCopy(message)}
                                title="Copy response"
                                aria-label="Copy response"
                              >
                                {copiedMessageId === message.id ? (
                                  <Check size={14} />
                                ) : (
                                  <Copy size={14} />
                                )}
                                <span>
                                  {copiedMessageId === message.id
                                    ? "Copied"
                                    : "Copy"}
                                </span>
                              </button>
                              {messages[messages.length - 1]?.id ===
                                message.id && (
                                <>
                                <select
                                  className="regeneration-style-select"
                                  value={regenerationStyle}
                                  onChange={(event) =>
                                    setRegenerationStyle(
                                      event.target.value as
                                        | "detailed"
                                        | "simplified"
                                        | "professional"
                                    )
                                  }
                                  disabled={chatLoading}
                                  aria-label="Response regeneration style"
                                >
                                  <option value="detailed">Detailed</option>
                                  <option value="simplified">Simplified</option>
                                  <option value="professional">Professional</option>
                                </select>
                                <button
                                  onClick={() => void handleRegenerate(regenerationStyle)}
                                  disabled={chatLoading}
                                  title="Regenerate response"
                                  aria-label="Regenerate response"
                                >
                                  <Sparkles size={14} />
                                  <span>Try again</span>
                                </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>

                        {message.role === "user" && (
                          <div className="user-message-avatar">
                            <UserRound size={16} />
                          </div>
                        )}
                      </div>
                    ))}

                    {chatLoading && (
                      <div className="message-row assistant-row">
                        <div className="assistant-avatar">
                          <Sparkles size={16} />
                        </div>
                        <div className="message-content">
                          <div className="message-meta">
                            <span className="message-author">
                              DocuMind
                            </span>
                          </div>
                          <div className="message-bubble typing-bubble">
                            <div className="typing-dots">
                              <span />
                              <span />
                              <span />
                            </div>
                            <span>Thinking through your documents...</span>
                          </div>
                        </div>
                      </div>
                    )}

                    <div ref={messagesEndRef} />
                  </div>
                )}

                <div className="composer-area">
                  <form
                    className="chat-composer"
                    onSubmit={handleSendMessage}
                  >
                    <textarea
                      ref={textareaRef}
                      value={question}
                      onChange={(event) =>
                        setQuestion(event.target.value)
                      }
                      placeholder="Ask anything about your documents..."
                      rows={1}
                      maxLength={4000}
                      disabled={chatLoading}
                      aria-label="Ask a question about your documents"
                      onKeyDown={(event) => {
                        if (
                          event.key === "Enter" &&
                          !event.shiftKey
                        ) {
                          event.preventDefault();
                          event.currentTarget.form?.requestSubmit();
                        }
                      }}
                    />

                    <div className="composer-footer">
                      <div className="composer-context">
                        <ShieldCheck size={14} />
                        <span>
                          {selectedDocumentId
                            ? "Chatting with selected PDF"
                            : "Grounded in your uploaded files"}
                        </span>
                        <span className="composer-separator">Â·</span>
                        <span>Shift + Enter for new line</span>
                      </div>

                      <button
                        className="send-button"
                        type="submit"
                        disabled={!question.trim() || chatLoading}
                        aria-label="Send message"
                      >
                        <span>Send</span>
                        <Send size={15} />
                      </button>
                    </div>
                  </form>
                  <p className="composer-disclaimer">
                    AI can make mistakes. Check important information
                    against the cited pages.
                  </p>
                </div>
              </div>

              {pdfPreviewDocument && (
                <>
                  <div
                    className="pdf-splitter"
                    role="separator"
                    aria-label="Resize chat and PDF panels"
                    aria-orientation="vertical"
                    tabIndex={0}
                    onPointerDown={(event) => {
                      event.preventDefault();
                      setIsPdfResizing(true);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "ArrowLeft") {
                        setPdfSplitRatio((ratio) => Math.max(30, ratio - 5));
                      }
                      if (event.key === "ArrowRight") {
                        setPdfSplitRatio((ratio) => Math.min(70, ratio + 5));
                      }
                    }}
                  />
                  <div className="pdf-split-pane">
                    <div className="pdf-split-pane-topbar">
                      <span>DOCUMENT PREVIEW</span>
                      <button type="button" onClick={closePdfPreview} aria-label="Close PDF preview">
                        <X size={16} />
                        Close
                      </button>
                    </div>
                    {pdfPreviewUrl ? (
                      <PdfViewer
                        fileUrl={pdfPreviewUrl}
                        documentName={pdfPreviewDocument.original_name}
                        page={pdfPreviewPage}
                        onPageChange={setPdfPreviewPage}
                        onAskSelection={(text) => {
                          setQuestion(
                            `Explain this excerpt from "${pdfPreviewDocument.original_name}":\n\n"${text}"`
                          );
                        }}
                      />
                    ) : (
                      <div className="pdf-viewer-message">
                        <span className="loading-spinner" />
                        Loading PDF document...
                      </div>
                    )}
                  </div>
                </>
              )}


              {!pdfPreviewDocument && sourcePanel && (
                <aside className="source-panel">
                  <div className="source-panel-header">
                    <div>
                      <span className="section-kicker">
                        SOURCE REFERENCE
                      </span>
                      <h3>Document details</h3>
                    </div>
                    <button
                      className="source-close"
                      onClick={() => setSourcePanel(null)}
                      aria-label="Close source panel"
                    >
                      <PanelRightClose size={18} />
                    </button>
                  </div>

                  <div className="source-document-icon">
                    <FileText size={22} />
                  </div>
                  <h4>{sourcePanel.documentName}</h4>
                  <p className="source-subtitle">
                    Referenced in the AI response
                  </p>

                  <div className="source-detail-list">
                    <div>
                      <span>Source reference</span>
                      <strong>{sourcePanel.sourceId}</strong>
                    </div>
                    <div>
                      <span>Page number</span>
                      <strong>{sourcePanel.pageNumber}</strong>
                    </div>
                    <div>
                      <span>Document ID</span>
                      <strong className="source-id">
                        {sourcePanel.documentId}
                      </strong>
                    </div>
                  </div>

                  <div className="source-notice">
                    <ShieldCheck size={17} />
                    <p>
                      This reference identifies the document and page
                      used to support the answer. The current API
                      provides citation metadata, not the original
                      page text.
                    </p>
                  </div>
                </aside>
              )}
            </div>
          )}
        </div>

        <footer className="workspace-footer">
          <span>DOCUMIND AI</span>
          <span>Think clearly. Find answers.</span>
        </footer>
      </section>
      {dragging && (
        <div className="drag-overlay">
          <div className="drag-overlay-card">
            <div className="drag-overlay-icon">
              <FileUp size={30} />
            </div>
            <h3>Drop your PDF here</h3>
            <p>We'll add it to your document library.</p>
          </div>
        </div>
      )}
    </main>
  );
}





