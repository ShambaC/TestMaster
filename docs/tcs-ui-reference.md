# TCS iON exam UI reference

Captured on 2026-12-12 from the live GATE 2026 mock (digialm, version 17.07.00) at a 1366x768 viewport.
Values are computed styles read from the page. Shapes are recreated in CSS: we do not copy TCS sprites, logos or banners.

## Page layout (1366x768)

The page stacks these rows from top to bottom:

| y (px) | height | Element | Details |
|---|---|---|---|
| 0 | 50 | Banner | White, with the exam logo or title centered. Ours shows the test title in purple caps (`#6a2c91`) plus a green subtitle line. |
| 50 | 30 | Dark bar | `#363636` background. Left: test name, 12px Arial, yellow `#f7f64e`. Right: "Instructions" and "Question Paper" text buttons with small round icons, white 12px bold. |
| 80 | 45 | Group strip | `#eeeeee` background, up to the palette column at x = 1116. It holds one tab per *group* (we have one, named after the test), styled `#147eb3`, white text, border 1px `#147eb3`, radius 3px, height 29, 12px, with an "i" info icon. A calculator icon sits on the right of this strip when the calculator is enabled. |
| 125 | 30 | Sections row | Left: "Sections" (bold, 11.9px, `#49525b`). Right: "Time Left : 179:55" (bold 14.4px, `#333`). |
| 155 | 40 | Section tabs | Active tab: filled `#147eb3`, white bold 12px. Inactive tab: white, blue `#147eb3` text, light border. Each tab has a blue "i" circle icon. |
| 195 | 30 | Question-type bar | Border 1px `#c3c3c1` top and bottom. Left: "Question Type: MCQ" (bold 13px). Right: "Marks for correct answer: **2** \| Negative Marks: **2/3**", 11px. The marks value is green and the negative marks value is red. Negative marks are shown as a fraction: 1/3, 2/3. |
| 228 | 28 | "Question No. 1" | 15px, weight 900, black, left padded 5px. A 1px grey line sits under it. |
| 256 | to 690 | Question body | Scrolls. The question text is a serif font, about 16-17px ("Times New Roman"). Options come after it: radio (MCQ) or checkbox (MSQ) on the left, with option text indented. Options have no A/B/C/D letters. |
| 690 | 56 | Button bar | Under the question column. Left: "Mark for Review & Next" (white, border 1px `#c8c8c8`, color `#252525`, 14.4px, radius 2, height 39, padding about 0 12px) and "Clear Response" (same style). Right: "Previous" (same white style; only shown when not on the first question) and "Save & Next" (bg `#147eb3`, white, border 1px `#333`). |
| 746 | 22 | Footer | `#617b8c` background, white 11px, centered text "Version : 17.07.00". We show the app name there. |

The **right column** is fixed at 250px wide (x 1116 to 1366), with a 1px border on its left. It holds, from top to bottom:

- **Profile.** Background `#f8fbff`. A candidate image, 89x99, with a border 1px `#c3c3c1`. Use a generic silhouette SVG. To its right is the candidate name: 17px bold `#2c363f`.
- **Legend.** White background, about 144px tall, 2 columns:
  - "Answered" and "Not Answered".
  - "Not Visited" and "Marked for Review".
  - "Answered & Marked for Review (will also be evaluated)", spanning the full width.
  - Each icon holds the *count* for the current section. Labels are 12px `#262626`.
- **Section name header.** Bg `#147eb3`, white, 16px weight 900, height 31, padding-left 14. The name is truncated with an ellipsis.
- **"Choose a Question".** Bg `#e5f6fd`, bold 12px, height 26.
- **Question number grid.** Bg `#e5f6fd`, scrolls, 4 columns. Each button is about 49x43 with a number at 15.6px. Numbers are white on colored shapes and `#474747` on Not Visited. The current question has no special ring in the mock.
- **Submit button.** Under the grid, centered in a white area: bg `#147eb3`, white, 87x39, radius 2. While disabled it is semi-transparent (opacity about 0.5) and its tooltip reads "'Submit' button will be enabled after MM:SS".

A **collapse handle** sits on the left edge of the right column, vertically centered: a small black tab, 17x48, with a white ">" chevron. Clicking it hides the right column and the question area expands. A "<" handle then sits at the right edge to reopen it.

A **scroll-to-top / scroll-to-bottom** round blue button (about 22px) sits at the bottom-right of the question body.

## Palette shapes (recreate with CSS clip-path plus a gradient)

| State | Shape | Color |
|---|---|---|
| Not Visited | Rounded rectangle, radius 3 | Light grey gradient `#f4f4f4` to `#dcdcdc`, border 1px `#b5b5b5`, dark text `#474747`. |
| Not Answered | Flat top, bottom corners cut at 45° (an inverted "house") | Orange-red gradient `#f05a28` to `#c4300e`. |
| Answered | Flat bottom, top corners cut at 45° (a "house") | Green gradient `#7ac943` to `#3f9b13`. |
| Marked for Review | Circle or ellipse | Purple gradient `#8a5aa8` to `#5d2e82`. |
| Answered & Marked | The purple circle, plus a small green circle (about 12px) at the bottom-right holding a white check mark | Purple, with a green badge. |

The legend icons are smaller versions of the same shapes, about 29x26.

## Section tab info popup

Hovering the "i" on a section tab shows a light-blue popover. Its title bar holds the section name, and below it are 5 rows: the legend icon with its count, then the label (Answered, Not Answered, Not Visited, Marked for Review, Answered & Marked for Review). The palette button hover tooltip shows the status text, e.g. "Not Answered", in black with white text.

## NAT (numerical) answer

There is no option list. Under the question sits a text box, about 150px wide and read-only to the physical keyboard. Below it is a keypad panel with a light grey background, laid out as:

```
[   Backspace   ]
[7] [8] [9]
[4] [5] [6]
[1] [2] [3]
[0] [.] [-]
[←] [→]
[  Clear All  ]
```

Keys are small grey bordered buttons, about 30x28. The arrow keys move the caret.

## Virtual scientific calculator (GATE)

It opens from a calculator icon on the right of the group strip. It is a draggable window, about 500x310:

- **Title bar.** Bg `#4a90d9` (a blue gradient) with the title "Scientific Calculator". A white "Help" button and the minimize "_" and close "X" controls are on the right.
- **Displays.** Two: the expression line on top, and the result below, right-aligned, defaulting to "0".
- **Rows.** The left block holds the scientific functions; the right block holds the number pad. Rows, left to right:
  1. `mod` (Deg)(Rad) radio buttons, then `MC MR MS M+ M-`.
  2. `sinh cosh tanh Exp ( )`, then `←`, `C`, `+/-` (these three are red buttons), then `sqrt`.
  3. `sinh⁻¹ cosh⁻¹ tanh⁻¹ log₂x ln log`, then `7 8 9 / %`.
  4. `π e n! logᵧx eˣ 10ˣ`, then `4 5 6 * 1/x`.
  5. `sin cos tan xʸ x³ x²`, then `1 2 3 -`, plus a tall green `=` spanning 2 rows.
  6. `sin⁻¹ cos⁻¹ tan⁻¹ ʸ√x ∛ |x|`, then `0 . +`.
- **Keyboard.** Disabled, so input is by mouse clicks only.

## Question Paper modal

A large overlay that covers most of the screen:

- **Title bar.** Blue, with "Question Paper" on the left and "Close ×" on the right.
- **Notice.** Big blue text: "Note that the timer is ticking while you read this question paper. Close this page to return to answering the questions."
- **Body.** Section headers (blue, larger) followed by every question, each labelled Q.1), Q.2), .... Under each question is "Question Type: **MCQ** ; Marks for correct answer: **1** ; Negative Marks: **1/3**" in small italics.

## Instructions screens (before start)

Both pages share one layout. The left side is the content with a blue header bar, "Instructions" or "Other Important Instructions" (bg `#c9e9f7`-ish light blue, 16px bold dark text). On the right is a 250px profile column: a large candidate image, then the candidate name in blue bold.

- **Page 1: "General Instructions".** The centered title is "General Instructions", followed by "Please read the following carefully." Then a numbered list:
  1. Exam duration. The clock is set on the server. The countdown timer is at the top right, and the exam ends automatically when it reaches zero.
  2. The screen is divided into two panels.
  3. The Question Palette shows the status of each question using one of these symbols (a table of the 5 shapes):
     - Not Visited: "You have NOT visited the question yet."
     - Not Answered: "You have NOT answered the question."
     - Answered: "You have answered the question. **This will be evaluated.**"
     - Marked for Review: "You have NOT answered the question but marked it for review."
     - Answered & Marked: "You have answered the question and marked it for review. **This will also be evaluated.**"
  4. Then navigation, answering, and section instructions in the same style.

  At the bottom right is a "Next >" button with a white outline.
- **Page 2: "Other Important Instructions".** Paper-specific instructions (the test's markdown). Below them:
  - A declaration checkbox: "I have read and understood the instructions. All computer hardware allotted to me are in proper working condition. I declare that I am not in possession of / not wearing / not carrying any prohibited gadget like mobile phone, bluetooth devices etc. /any prohibited material with me into the Examination Hall. I agree that in case of not adhering to the instructions, I shall be liable to be debarred from this Test and/or to disciplinary action, which may include ban from future Tests / Examinations".
  - "< Previous" (white).
  - "I am ready to begin": blue `#147eb3`, disabled (pale) until the box is ticked.

## Behaviour verified on the mock

- Opening a question turns Not Visited into Not Answered.
- An option you select but do not save is **discarded** when you jump to another question by the palette or Previous. On return, nothing is selected.
- Clear Response on an Answered question makes it Not Answered immediately.
- Save & Next on the last question of a section moves to question 1 of the next section. On the last question of the last section, it wraps to the first section.
- Navigating between sections and questions is free (when the test is not section-timed).
- The timer reads "Time Left : MMM:SS" (minutes can exceed 99, e.g. 179:55).
- When `lockSubmitUntilEnd` is on, Submit stays disabled until time is over. The exam then auto-submits at 0.
- The submit confirmation is an "Exam Summary" table with these columns: Section Name, No. of Questions, Answered, Not Answered, Marked for Review, Answered & Marked for Review (will also be evaluated), Not Visited. It asks "Are you sure you want to submit for final marking? No changes will be allowed after submission." and has Yes and No buttons. Neither the table nor this text was observed directly, because Submit was locked in the mock. Both come from secondary sources.
