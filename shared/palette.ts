import type { Answer, QStatus } from "./types.ts";
import { isEmptyAnswer } from "./scoring.ts";

/**
 * TCS iON palette transitions (verified against the live GATE 2026 digialm mock):
 * - opening a question: not_visited -> not_answered
 * - a selection is only kept when saved; jumping away via palette/Previous discards it
 * - Save & Next: answered (or not_answered if nothing selected)
 * - Mark for Review & Next / Save & Mark for Review: answered_marked (or marked if nothing selected)
 * - Clear Response: drops the saved answer; answered -> not_answered (verified),
 *   answered_marked -> marked (assumed: the mock run was inconclusive for this case)
 */
export type PaletteAction = "visit" | "save" | "mark" | "clear";

export function nextStatus(status: QStatus, action: PaletteAction, answer: Answer): { status: QStatus; answer: Answer } {
  const empty = isEmptyAnswer(answer);
  switch (action) {
    case "visit":
      return { status: status === "not_visited" ? "not_answered" : status, answer };
    case "save":
      return empty ? { status: "not_answered", answer: null } : { status: "answered", answer };
    case "mark":
      return empty ? { status: "marked", answer: null } : { status: "answered_marked", answer };
    case "clear":
      return {
        status: status === "answered" ? "not_answered" : status === "answered_marked" ? "marked" : status === "not_visited" ? "not_answered" : status,
        answer: null,
      };
  }
}
