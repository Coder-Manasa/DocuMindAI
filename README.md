# DocuMind AI — Chat With Your Documents

DocuMind AI is a document question-answering application that allows users to upload PDF documents and ask questions about their contents using Retrieval-Augmented Generation (RAG).

The application extracts document content, divides it into smaller chunks, generates vector embeddings, and retrieves relevant passages to provide context-aware answers with page-level citations.

## Screenshots

<!-- Add your actual application screenshots to docs/screenshots/ using these filenames. -->

### Main workspace
![DocuMind AI Dashboard](docs/screenshots/dashboard.png)

### Document management
![Document Management](docs/screenshots/documents.png)

### PDF viewer
![PDF Viewer](docs/screenshots/pdf-viewer.png)

### AI document chat
![AI Chat](docs/screenshots/chat.png)

### Source citations
![Source Citations](docs/screenshots/citations.png)

## Features

### Authentication and user privacy
- User registration and login.
- Password hashing using bcrypt.
- JWT-based authentication.
- User-specific document and chat access.
- Database relationships enforce ownership between users, documents, and chat sessions.

### Document management
- Upload PDF documents.
- Extract PDF text and available table content.
- Split extracted content into smaller chunks.
- Generate embeddings for document chunks.
- Store document metadata and embeddings in PostgreSQL with pgvector.
- Replace existing document versions.
- Delete documents and their associated records.
- Maintain document ownership and version information.

### AI-powered document chat
- Ask questions about uploaded documents.
- Retrieve relevant document chunks using vector similarity.
- Generate responses using Google's Gemini API.
- Display page-level citations alongside answers.
- Navigate to cited pages in the PDF viewer.
- Maintain separate chat sessions and message history.
- Support Markdown-formatted responses.
- Regenerate responses using different response styles.

### Interface
- Next.js and Tailwind CSS frontend.
- Document selection and management.
- Chat history and document-based conversations.
- PDF preview and page navigation.
- Source panel and citation navigation.
- Responsive workspace layout.

## Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | Next.js 16, React 19, TypeScript |
| Styling | Tailwind CSS 4 |
| Backend | Node.js, Express 5, TypeScript |
| Database | PostgreSQL 16, pgvector |
| AI | Google Gemini API |
| Embeddings | Gemini embedding model, 768 dimensions |
| Authentication | JWT, bcrypt |
| PDF processing | pdf-parse |
| Validation | Zod |
| Icons | Lucide React |
| Infrastructure | Docker Compose |

## Architecture

The application has three main components:

1. **Frontend (`apps/web`)** — Provides authentication, document upload and management, chat, PDF viewing, and citation display.
2. **Backend (`api`)** — Handles authentication, PDF processing, document management, retrieval, and AI-generated responses.
3. **Database** — Stores users, documents, document chunks, vector embeddings, chat sessions, and messages.

### RAG workflow

1. A user uploads a PDF.
2. The backend extracts its available text and table content.
3. The extracted content is divided into smaller chunks.
4. Each chunk is converted into a vector embedding.
5. Document metadata, chunks, and embeddings are stored in PostgreSQL.
6. When a user asks a question, the backend generates an embedding for the query.
7. Relevant chunks are retrieved using vector similarity search, scoped to the authenticated user's documents.
8. Retrieved content is provided as context to Gemini.
9. The generated response is returned with available page-level citations.
10. The conversation is stored in the user's chat session.

## Project Structure

```text
DocuMindAI/
├── api/
│   ├── src/
│   │   ├── config/
│   │   ├── controllers/
│   │   ├── database/
│   │   ├── middleware/
│   │   ├── routes/
│   │   ├── services/
│   │   └── server.ts
│   ├── uploads/
│   ├── package.json
│   └── tsconfig.json
│
├── apps/
│   └── web/
│       ├── public/
│       ├── src/
│       │   ├── app/
│       │   └── components/
│       ├── package.json
│       └── next.config.ts
│
├── docs/
│   └── screenshots/
│
├── docker-compose.yml
└── README.md
```

## Getting Started

### Prerequisites

- Node.js and npm.
- Docker Desktop.
- A Google Gemini API key.

### 1. Clone the repository

```bash
git clone https://github.com/Coder-Manasa/DocuMindAI.git
cd DocuMindAI
```

### 2. Start PostgreSQL with pgvector

```bash
docker compose up -d db
```

The database is configured with:

- Database: `documind`
- Username: `documind`
- Host port: `55432`
- Container port: `5432`

The Docker Compose configuration uses a persistent volume for database storage.

### 3. Initialize the database schema

From the project root, run:

```powershell
Get-Content -Raw .\api\src\database\schema.sql | docker compose exec -T db psql -U documind -d documind
```

This creates the required tables, relationships, indexes, and vector extension.

### 4. Configure the backend

Create `api/.env`:

```env
PORT=5000
NODE_ENV=development
DATABASE_URL=postgresql://documind:YOUR_DATABASE_PASSWORD@localhost:55432/documind
JWT_SECRET=YOUR_LONG_RANDOM_SECRET
GEMINI_API_KEY=YOUR_GEMINI_API_KEY
UPLOAD_DIR=uploads
MAX_FILE_SIZE_MB=10
```

Replace the placeholder values with your own configuration. The database password must match the password configured in `docker-compose.yml`.

### 5. Install and start the backend

Open a terminal:

```bash
cd api
npm install
npm run dev
```

The backend runs at:

`http://localhost:5000`

Health check:

`http://localhost:5000/health`

### 6. Configure the frontend

Create `apps/web/.env.local`:

```env
NEXT_PUBLIC_API_URL=http://localhost:5000
```

### 7. Install and start the frontend

Open another terminal:

```bash
cd apps/web
npm install
npm run dev
```

Open:

`http://localhost:3000`

Both the database and backend must be running before using the frontend.

## Database Design

The database uses the following primary tables:

| Table | Purpose |
|---|---|
| `users` | User accounts and password hashes |
| `documents` | Uploaded document metadata, ownership, and version information |
| `document_chunks` | Extracted document chunks and vector embeddings |
| `chat_sessions` | User-specific conversation sessions |
| `chat_messages` | Conversation messages and citation data |

The `document_chunks` table stores 768-dimensional vector embeddings. An HNSW index with cosine distance supports similarity search.

Foreign keys and cascading deletes help maintain relationships between users, documents, chunks, and conversations.

## Engineering Decisions

### PostgreSQL with pgvector

Using PostgreSQL with pgvector keeps application data and vector embeddings in one database. This reduces infrastructure complexity and supports relational ownership constraints alongside semantic retrieval.

### Chunk-based retrieval

Documents are divided into smaller chunks rather than being sent to the language model in their entirety. This helps retrieve relevant context and reduces unnecessary prompt content.

### Page-level citations

Page information is retained during document processing so retrieved content can be associated with its source page. Users can navigate to cited pages and verify answers against the original document.

### User-scoped retrieval

Document retrieval is restricted to the authenticated user's data. Database relationships also enforce ownership between documents and their chunks, and between users and their chat sessions.

### Version replacement

Document replacement is handled as a separate operation so updated content can be processed and associated with the document's version information.

## Trade-offs and Limitations

- PDF extraction quality depends on the structure and readability of the source PDF.
- Scanned PDFs may require OCR support, which is not currently included.
- Complex layouts, tables, and multi-column documents may not always extract perfectly.
- Retrieval quality depends on chunking, embedding quality, and similarity thresholds.
- AI-generated responses can still be incomplete or incorrect. Citations should be checked against the original document.
- The application depends on an external Gemini API and requires a valid API key.
- Production deployment would require additional monitoring, rate limiting, hardened CORS configuration, and operational safeguards.
- Automated evaluation of retrieval quality and answer faithfulness is a future improvement.

## Security Considerations

- Passwords are hashed before storage.
- Protected API routes require authentication.
- User ownership is checked during document and chat operations.
- Uploaded documents are stored separately from public frontend assets.
- Environment variables are used for secrets and service configuration.
- Database relationships use foreign keys and cascading deletes.

The development configuration is intended for local use. Production deployment should additionally include stricter CORS rules, rate limiting, upload validation, secure secret management, and a review of file-storage permissions.

## AI Development Setup

This project was developed with AI-assisted coding tools.

**Tool used:** [Replace with the AI tool(s) you actually used.]

**Main prompts and instructions:** Add the actual prompts or project-specific AI instructions used during development. Include them in this repository using a `CLAUDE.md`, `.cursor/rules/`, or `docs/ai-development.md` file as appropriate.

### Example of an AI mistake caught during development

[Document one real example of an incorrect AI-generated suggestion, how you tested or reviewed it, and how you corrected it. Do not include an invented example.]

## Running Production Builds

Backend:

```bash
cd api
npm install
npm run build
npm start
```

Frontend:

```bash
cd apps/web
npm install
npm run build
npm start
```

## Project Status

DocuMind AI was developed as a take-home assignment focused on building a document-based RAG application with authentication, PDF processing, semantic retrieval, citations, and document management.

Further improvements can include OCR, more advanced table extraction, automated RAG evaluation, streaming responses, and production deployment hardening.

## Repository

[https://github.com/Coder-Manasa/DocuMindAI](https://github.com/Coder-Manasa/DocuMindAI)
