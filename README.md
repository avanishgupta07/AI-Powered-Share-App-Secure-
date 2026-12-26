
# QuickSend AI — Intelligent Document Sharing

An AI-powered document processing and file-sharing platform that helps users analyze, summarize, query, and share documents through a simple web interface.

Built with a focus on asynchronous processing, data privacy, API reliability, and cloud storage.

[Live Demo](https://quicksend-ai.onrender.com/)

## Features

- Document upload and validation
- Rules-based suspicious file screening
- AI-powered document summarization
- Document-based question answering
- Asynchronous document processing
- Expiring file-sharing links
- Session-based workspace isolation
- PostgreSQL database persistence
- Supabase cloud object storage
- API rate limiting
- Automated testing

## System Architecture

```mermaid
flowchart TD
    A[Web Client] --> B[Node.js API]
    B --> C[Upload Validation]
    C --> D[Supabase Storage]
    C --> E[PostgreSQL]
    E --> F[Background Worker]
    F --> G[File Screening]
    G --> H[Document Text Extraction]
    H --> I[Groq LLM API]
    I --> J[AI Summary and Analysis]
    J --> E
    E --> B
    B --> A
    B --> K[Expiring Share Links]
```

## Engineering Highlights

| Component | Implementation |
|---|---|
| API Layer | Node.js REST APIs |
| Background Processing | Asynchronous worker |
| Database | PostgreSQL |
| Object Storage | Supabase Storage |
| AI Integration | Groq API |
| File Validation | File type, size and content checks |
| Access Control | Workspace isolation and share tokens |
| Rate Limiting | In-memory request rate limiting |
| Testing | Automated tests |
| Deployment | Render |

## Document Processing Workflow

1. User uploads a supported document.
2. The server validates the uploaded file.
3. File content is stored in Supabase Storage.
4. Document metadata is persisted in PostgreSQL.
5. A background worker processes the document.
6. Text is extracted from supported document types.
7. The Groq API generates document insights and summaries.
8. Users can ask questions about the document.
9. Users can generate expiring links for document sharing.

## AI Capabilities

### Document Summarization

Generates concise summaries and useful insights from supported document content.

### Document Question Answering

Allows users to ask natural-language questions based on extracted document text.

### File Screening

Applies validation and rules-based checks to identify suspicious uploads.

**Note:** The hosted demo uses rules-based screening, not a full antivirus scanning engine. Files marked as not scanned should not be considered malware-free.

## Tech Stack

| Category | Technology |
|---|---|
| Frontend | JavaScript, HTML, CSS |
| Backend | Node.js |
| Database | PostgreSQL |
| Storage | Supabase Storage |
| Generative AI | Groq API |
| Hosting | Render |
| Version Control | Git, GitHub |

## Supported File Formats

- TXT
- Markdown
- CSV
- JSON
- PDF
- DOCX
- PNG
- JPG / JPEG

Maximum upload size in the hosted demo: 5 MB.

AI analysis depends on the text extraction support available for each format.

## Getting Started

### Prerequisites

- Node.js 22.13 or newer
- npm
- PostgreSQL database
- Supabase project and storage bucket
- Groq API key for AI features

### Clone the repository

```bash
git clone https://github.com/avanishgupta07/AI-Powered-Share-App-Secure-.git
cd AI-Powered-Share-App-Secure-
```

### Install dependencies

```bash
npm install
```

### Environment Configuration

Create a `.env` file and configure your PostgreSQL connection, Supabase credentials, storage bucket, and AI provider settings according to the project's environment configuration.

For Groq integration:

```env
AI_API_KEY=your_groq_api_key
AI_BASE_URL=https://api.groq.com/openai/v1
AI_MODEL=your_supported_model_id
```

Never commit API keys, database credentials, or service-role keys to GitHub.

### Database Setup

Initialize the PostgreSQL database using the project's migration schema.

Verify the database connection:

```bash
node --env-file=.env scripts/check-db.mjs
```

### Start Application

```bash
npm start
```

Open:

```text
http://localhost:3000
```

## Observability

The application exposes endpoints for inspecting service health and runtime configuration.

| Endpoint | Purpose |
|---|---|
| GET /health | Service, database and storage status |
| GET /api/config | Application configuration and capabilities |

## Security Considerations

- Upload size restrictions
- File type and content validation
- Request rate limiting
- Workspace isolation
- Expiring share links
- Hashed share tokens
- Environment-based secret management

### Privacy

QuickSend AI is designed to isolate user workspaces.

Refreshing the browser resets the visible workspace. This does not imply immediate deletion of files from persistent storage.

Document content may be transmitted to the configured AI provider for analysis. Avoid uploading sensitive documents to the public demo.

## Architectural Decisions

### Asynchronous Processing

Document processing is handled by a background worker rather than blocking the upload request.

### PostgreSQL

Provides persistent storage for document metadata, processing state, and sharing information.

### Object Storage

Separates file content from application metadata and avoids dependence on temporary deployment storage.

### Single-Service Deployment

The API and worker run within a simple deployment architecture suitable for a portfolio project.

### Rate Limiting

In-memory rate limiting keeps the architecture simple for a single-instance deployment. Distributed rate limiting could be introduced if horizontal scaling becomes necessary.

## Deployment

| Component | Platform |
|---|---|
| Web Application and Backend | Render |
| PostgreSQL | Supabase |
| File Storage | Supabase Storage |
| AI Inference | Groq |

Live application:
https://quicksend-ai.onrender.com/

The free hosting instance may experience cold-start delays.

## Future Improvements

- Full antivirus scanning using ClamAV
- Automatic document retention and cleanup policies
- Advanced document retrieval using pgvector
- Distributed job processing for horizontal scaling
- Enhanced monitoring and structured metrics

## Author

**Avanish Kumar Gupta**

Software Development Engineer | Backend Engineering | C++ | Competitive Programming
- [LinkedIn](https://www.linkedin.com/in/avanish-kumar-gupta-332947409)
- [LeetCode](https://leetcode.com/u/avanishguptaaza/)

## Contribution Workflow

1. Fork or clone the repository.
2. Create a dedicated feature branch.
3. Make focused changes and test them locally.
4. Update documentation when necessary.
5. Submit a pull request with a clear description.
6. Address feedback from reviewers.
