// API contract shared by backend and frontend. All routes are under /api.
// Auth: `Authorization: Bearer <token>` on every route except /auth/*.
// Errors: non-2xx with JSON { error: string }.

export type Role = "STUDENT" | "ADMIN";
export type QuestionType = "MCQ" | "MSQ" | "NAT";

/** Palette status, exactly the five TCS iON states. */
export type QStatus =
  | "not_visited"
  | "not_answered"
  | "answered"
  | "marked" // marked for review, no answer saved -> not evaluated
  | "answered_marked"; // answer saved + marked -> evaluated if test.markedAnsweredCounts

/** MCQ: "A"; MSQ: ["A","C"]; NAT: the typed string, e.g. "-12.5". null = no answer. */
export type Answer = string | string[] | null;

export interface Response {
  answer: Answer;
  status: QStatus;
  timeSpent: number; // seconds, accumulated by the client
}
export type Responses = Record<string, Response>; // key: questionId

export interface Option {
  id: string; // "A", "B", ...
  text: string; // markdown
}
export type NatRange = { min: number; max: number };

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
}

// ---------- auth ----------
// GET  /auth/setup -> {needsSetup: boolean}   true until the first admin exists
// POST /auth/setup {name,email,password(min 12)} -> AuthResult   creates the first admin; 409 once one exists
// POST /auth/login {email,password} -> AuthResult
// GET  /auth/me -> User
export interface AuthResult {
  token: string;
  user: User;
}

// ---------- test settings (admin editable) ----------
export interface TestSettings {
  title: string;
  description: string;
  instructions: string; // markdown, shown on instructions page 2
  published: boolean;
  tags: string[];
  durationMin: number;
  sectionTimed: boolean;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  calculator: boolean;
  lockSubmitUntilEnd: boolean;
  markedAnsweredCounts: boolean;
  showResult: boolean;
  showSolutions: boolean;
  maxAttempts: number | null;
  availableFrom: string | null; // ISO
  availableUntil: string | null;
}

/** Full question as the admin sees it (includes answers). */
export interface AdminQuestion {
  id: string;
  order: number;
  type: QuestionType;
  text: string;
  options: Option[];
  correct: string[] | NatRange;
  marks: number;
  negMarks: number;
  partialMarking: boolean;
  solution: string;
  topic: string;
  needsFigure: boolean;
  answerSource: "KEY" | "AI_SOLVED" | "MANUAL";
  sourcePage: number | null;
}
export interface AdminSection {
  id: string;
  name: string;
  order: number;
  durationMin: number | null;
  maxAttempted: number | null;
  questions: AdminQuestion[];
}
export interface AdminTest extends TestSettings {
  id: string;
  createdAt: string;
  updatedAt: string;
  sections: AdminSection[];
}

// ---------- admin routes (role ADMIN) ----------
// GET    /admin/tests -> TestSummary[] (includes unpublished)
// POST   /admin/tests {TestSettings partial} -> AdminTest
// GET    /admin/tests/:id -> AdminTest
// PUT    /admin/tests/:id  body: AdminTest without ids required (full replace of settings + sections + questions;
//        items with an existing id are updated, new ones (no id) created, missing ones deleted) -> AdminTest
// DELETE /admin/tests/:id -> {ok:true}
// POST   /admin/tests/:id/duplicate -> AdminTest
// GET    /admin/attempts?testId= -> AttemptSummary[] (all users)
// GET    /admin/users -> (User & {createdAt:string, attempts:number})[]
// POST   /admin/users {name,email,password} -> User   creates a student (there is no public sign-up)
// PUT    /admin/users/:id/password {password} -> {ok}
// PUT    /admin/users/:id {role} -> User
// POST   /assets (multipart field "file", image/*, max 5MB) -> {id, url:"/api/assets/<id>"}   (ADMIN)
// GET    /assets/:id -> image bytes (public, cacheable)
// GET    /admin/settings -> AiSettings ; PUT /admin/settings AiSettingsUpdate -> AiSettings
// POST   /admin/ai/import (multipart: paper0..paper9 + optional key0..key9, one pdf/png/jpg/webp each up to 20MB, + fields of AiImportParams) -> AiJob
//        keyN is the official answer key for paperN. FULL takes paper0 only.
// POST   /admin/ai/generate AiImportParams (mode WEB, prompt) -> AiJob   (AI writes a paper from web search)
// POST   /admin/ai/models AiModelsRequest -> {models: string[]}   (unsaved key/base URL allowed)
// GET    /admin/ai/jobs -> AiJob[] ; GET /admin/ai/jobs/:id -> AiJob
export type AiProvider = "anthropic" | "openai"; // "openai" = any OpenAI-compatible chat completions API
export interface AiProviderSettings {
  hasKey: boolean;
  keyPreview: string | null; // "••••abcd"; the key itself is never returned
  model: string;
}
export interface AiSettings {
  provider: AiProvider; // the one AI import uses
  encryptionReady: boolean; // false = server has no SECRETS_KEY, keys cannot be saved
  anthropic: AiProviderSettings;
  openai: AiProviderSettings & { baseUrl: string };
}
/** apiKey: "" removes the stored key; omitted = unchanged. */
export interface AiSettingsUpdate {
  provider?: AiProvider;
  anthropic?: { apiKey?: string; model?: string };
  openai?: { apiKey?: string; model?: string; baseUrl?: string };
}
/** Omitted apiKey/baseUrl use the saved ones (the saved key only goes to the saved base URL). */
export interface AiModelsRequest {
  provider: AiProvider;
  apiKey?: string;
  baseUrl?: string;
}
export interface AiImportParams {
  mode: "FULL" | "TOPIC" | "WEB"; // FULL: copy the paper as-is. TOPIC: short test on topics from it. WEB: write a paper from web search, no files
  title?: string;
  topics?: string; // comma separated, TOPIC mode
  questionCount?: number; // TOPIC and WEB modes
  prompt?: string; // WEB mode: what paper to make (exam, subjects, difficulty, question types...)
  durationMin?: number;
  notes?: string; // free-text extra instructions for the AI (marking scheme, answer key location...)
}
/** One uploaded question paper and its optional separate answer key (file names). */
export type AiImportFile = {
  paper: string;
  key?: string;
}; // a type, not an interface, so Prisma accepts it as JSON
export interface AiJob {
  id: string;
  status: "PENDING" | "RUNNING" | "DONE" | "FAILED";
  mode: AiImportParams["mode"];
  params: AiImportParams & { fileNames: string[]; files?: AiImportFile[] }; // fileNames is [] for WEB; files is absent on jobs from before answer keys
  error: string | null;
  progress: string | null; // current step while RUNNING, e.g. "Cropped figure 7"
  testId: string | null;
  createdAt: string;
  updatedAt: string;
}

// ---------- student routes ----------
// GET  /tests -> TestSummary[] (published + inside availability window)
// GET  /tests/:id -> TestDetail
// POST /tests/:id/attempts -> {attemptId}  (resumes the IN_PROGRESS one if it exists; enforces maxAttempts/window)
// GET  /attempts -> AttemptSummary[] (mine)
// GET  /attempts/:id -> AttemptView  (finalizes + scores it first if deadline passed)
// PUT  /attempts/:id/responses/:questionId  body: Response -> {ok:true, serverNow}
//        rejects (409) if submitted/past deadline (+5s grace)/section window closed; (422) if maxAttempted exceeded
// POST /attempts/:id/submit -> {ok:true}  (rejects 409 if lockSubmitUntilEnd and before deadline-5s)
// GET  /attempts/:id/result -> AttemptResult  (403 if !showResult, unless admin)
export interface TestSummary {
  id: string;
  title: string;
  description: string;
  tags: string[];
  durationMin: number; // effective (sum of sections when sectionTimed)
  questionCount: number;
  totalMarks: number;
  published: boolean;
  availableFrom: string | null;
  availableUntil: string | null;
  maxAttempts: number | null;
  myAttempts?: number;
}

export interface TestDetail extends TestSummary {
  instructions: string;
  sectionTimed: boolean;
  calculator: boolean;
  markedAnsweredCounts: boolean;
  sections: { name: string; questionCount: number; durationMin: number | null; maxAttempted: number | null }[];
}

/** Question as sent to a candidate during an attempt. NEVER includes correct/solution. */
export interface ExamQuestion {
  id: string;
  type: QuestionType;
  text: string;
  options: Option[]; // already in the attempt's (possibly shuffled) order
  marks: number;
  negMarks: number;
}
export interface ExamSection {
  id: string;
  name: string;
  durationMin: number | null;
  maxAttempted: number | null;
  questions: ExamQuestion[]; // already in the attempt's order
  /** sectionTimed only: ISO window when this section is open. */
  opensAt: string | null;
  closesAt: string | null;
}
export interface AttemptView {
  id: string;
  status: "IN_PROGRESS" | "SUBMITTED";
  serverNow: string; // ISO, client computes clock skew from it
  startedAt: string;
  deadline: string;
  candidateName: string;
  test: {
    id: string;
    title: string;
    instructions: string;
    sectionTimed: boolean;
    calculator: boolean;
    lockSubmitUntilEnd: boolean;
    markedAnsweredCounts: boolean;
    showResult: boolean;
  };
  sections: ExamSection[];
  responses: Responses;
}

export interface AttemptSummary {
  id: string;
  testId: string;
  testTitle: string;
  userName?: string; // admin listing
  status: "IN_PROGRESS" | "SUBMITTED";
  startedAt: string;
  submittedAt: string | null;
  score: number | null;
  totalMarks: number;
}

// ---------- scoring ----------
export interface QuestionResult {
  questionId: string;
  evaluated: boolean; // false when unanswered / marked-only / beyond maxAttempted
  correct: boolean | null; // null when not evaluated; MSQ partial counts as false
  score: number;
}
export interface SectionResult {
  sectionId: string;
  name: string;
  score: number;
  maxScore: number;
  correct: number;
  wrong: number;
  unattempted: number;
}
export interface ScoreResult {
  score: number;
  maxScore: number;
  correct: number;
  wrong: number;
  unattempted: number;
  sections: SectionResult[];
  questions: Record<string, QuestionResult>;
}

/** GET /attempts/:id/result. questions include answers only if showSolutions (or admin). */
export interface AttemptResult {
  attempt: AttemptSummary;
  result: ScoreResult;
  timeTakenSec: number;
  showSolutions: boolean;
  sections: (Omit<ExamSection, "questions" | "opensAt" | "closesAt"> & {
    questions: (ExamQuestion & {
      correct?: string[] | NatRange;
      solution?: string;
      topic: string;
      response: Response | null;
    })[];
  })[];
}
