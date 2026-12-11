import type { ReactNode } from "react";
import type { ExamQuestion, QStatus, Responses } from "@tm/shared";

export const STATUSES: QStatus[] = ["answered", "not_answered", "not_visited", "marked", "answered_marked"];

export const LABEL: Record<QStatus, string> = {
  answered: "Answered",
  not_answered: "Not Answered",
  not_visited: "Not Visited",
  marked: "Marked for Review",
  answered_marked: "Answered & Marked for Review",
};

export const statusOf = (r: Responses, qid: string): QStatus => r[qid]?.status ?? "not_visited";

export function countStatuses(questions: ExamQuestion[], r: Responses): Record<QStatus, number> {
  const c = { answered: 0, not_answered: 0, not_visited: 0, marked: 0, answered_marked: 0 };
  for (const q of questions) c[statusOf(r, q.id)]++;
  return c;
}

/** Palette shape (house / inverted house / circle / rounded box), recreated in CSS. */
export function Shape({ status, children, small }: { status: QStatus; children?: ReactNode; small?: boolean }) {
  return (
    <span className={`tcs-shape tcs-${status}${small ? " tcs-sm" : ""}`}>
      {children}
      {status === "answered_marked" && <span className="tcs-badge">✓</span>}
    </span>
  );
}

/** "Answered" legend grid in the palette column (counts for the current section). */
export function Legend({ counts, markedCounts }: { counts: Record<QStatus, number>; markedCounts: boolean }) {
  const item = (s: QStatus, label = LABEL[s], wide = false) => (
    <div className={`tcs-legend-item${wide ? " tcs-wide" : ""}`}>
      <Shape status={s} small>{counts[s]}</Shape>
      <span>{label}</span>
    </div>
  );
  return (
    <div className="tcs-legend">
      {item("answered")}
      {item("not_answered")}
      {item("not_visited")}
      {item("marked")}
      {item("answered_marked", `Answered & Marked for Review (will ${markedCounts ? "also" : "NOT"} be evaluated)`, true)}
    </div>
  );
}

/** Hover popover for an "i" icon: title + the 5 counts. */
export function InfoPop({ title, counts }: { title: string; counts: Record<QStatus, number> }) {
  return (
    <span className="tcs-info">
      i
      <span className="tcs-pop">
        <span className="tcs-pop-title">{title}</span>
        {STATUSES.map((s) => (
          <span key={s} className="tcs-pop-row">
            <Shape status={s} small>{counts[s]}</Shape>
            {LABEL[s]}
          </span>
        ))}
      </span>
    </span>
  );
}

export const Silhouette = () => (
  <svg className="tcs-photo" viewBox="0 0 89 99" aria-label="Candidate">
    <rect width="89" height="99" fill="#e8edf2" />
    <circle cx="44.5" cy="38" r="19" fill="#9aa7b4" />
    <path d="M8 99c2-24 18-36 36.5-36S79 75 81 99z" fill="#9aa7b4" />
  </svg>
);
