# ☁️ Skyward Bouncer (AI Document Agent)

[![Next.js](https://img.shields.io/badge/Framework-Next.js_14-black?style=for-the-badge&logo=next.js)](https://nextjs.org/)
[![Firebase](https://img.shields.io/badge/Backend-Firebase-ffca28?style=for-the-badge&logo=firebase)](https://firebase.google.com/)
[![Gemini AI](https://img.shields.io/badge/AI-Google_Gemini-blue?style=for-the-badge&logo=google-cloud)](https://ai.google.dev/)

A sophisticated AI-powered document analysis and intelligent "bouncer" system. Leveraging **Google Gemini Pro**, Skyward Bouncer automates the classification, extraction, and validation of uploaded documents with human-like reasoning.

## 🏗️ Technical Workflow

The application implements a secure serverless pipeline for high-speed document processing.

```mermaid
graph LR
    User([User]) --> Upload[Next.js Client]
    Upload --> Storage[Firebase Storage - Secure]
    Storage --> Logic[Cloud Functions / API]
    
    subgraph "AI Analysis"
        Logic --> Gemini[Gemini Pro Vision/Text]
        Gemini --> Classify[Document Classification]
        Gemini --> Extract[Entity Extraction]
    end
    
    Extract --> DB[(Firestore)]
    DB --> UI[Real-time Feedback Dashboard]
```

## 🛠️ Core Capabilities
- **OCR-Free Extraction**: Uses Gemini's native vision capabilities to "read" handwritten or complex layouts without traditional OCR errors.
- **Intelligent Validation**: Checks extracted data against business rules (e.g., expiry dates, signature presence).
- **Infinite Scalability**: Built on a pure serverless architecture (Vercel + Firebase), handling from 1 to 100,000 documents without infrastructure management.

## 🚀 Deployment

1. Set up a **Firebase Project** and enable Firestore and Storage.
2. Add your `GOOGLE_GENERATIVE_AI_API_KEY` to the environment variables.
3. Run `npm install` and `npm run dev`.

---
**Developed by Zeca** | *Engineering Intelligent Cloud Systems*
**Project Skyward © 2026**
