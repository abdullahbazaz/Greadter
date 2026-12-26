# Greadter brand sheet

How Greadter looks, moves and sounds, so anything made outside the website (videos, slides, posters, social posts) matches it. Every value here is taken from the live stylesheet, [css/style.css](css/style.css). If the two ever disagree, the stylesheet wins; update this sheet.

## The idea: a marked exercise book

Greadter looks like a student's exercise book that a teacher has marked: cream ruled paper, black ink, a double red margin line down the left, and the teacher's red pen. Everything else stays quiet so the red marks carry the meaning.

## Colours

| Name | Hex | Use it for |
|---|---|---|
| Paper | `#F3ECD8` | The background. Almost everything sits on this cream. |
| Paper, lighter | `#FAF6EA` | Cards, input fields, a sheet laid on the page. |
| Ink | `#000000` | All text, buttons, heavy rules. True black, not dark grey. |
| Pencil | `#5A5345` | Secondary text: captions, dates, hints. |
| Ruled line | `#C9CFD3` | The faint blue-grey lines of ruled paper and thin dividers. |
| Marking red | `#B3212B` | **Only** the margin line, teacher's marks (grades, underlines, circled numbers) and "delete/danger". Never decoration. |
| Highlighter yellow | `#F4D35E` | Flags (late, possibly AI-written) and keyboard focus halos. |
| Highlighter pink | `#F5B8C4` | Flags for text matching another student. |
| Tick green | `#2E6B3B` | Published / approved / done. |

Contrast on Paper: Ink 17:1, Pencil 7.0:1, Red 5.9:1, Green 6.0:1. Keep text in these colours; don't put Pencil text on a highlighter background.

**Rules**
- Red means "the teacher marked this". If red appears, it should be a mark, a grade or the margin line.
- No gradients, no glows, no drop shadows (one exception: the issue dropdown has a hard 4px offset shadow, like a card laid on paper).
- Highlighters are translucent swipes over text, never solid boxes behind headings.

## Typefaces

| Typeface | Role | Weights | Where to get it |
|---|---|---|---|
| **Atkinson Hyperlegible** | Everything: headings, body, buttons, labels | Regular 400, Bold 700, Italic 400 | Google Fonts (free, SIL Open Font License) |
| **Kalam** | Handwriting only: grades, step numbers in the margin, issue numbers | Bold 700 (Regular 400 for longer handwritten notes) | Google Fonts (free, SIL Open Font License) |

Atkinson Hyperlegible was designed by the Braille Institute for readability, which suits an education product. Kalam (the name means "pen") is the teacher's hand. Never use Kalam for headings or body text.

**Type scale (website sizes)**

| Use | Size | Weight | Notes |
|---|---|---|---|
| Hero headline | 49px | Bold | line-height 1.08, letter-spacing -0.02em, max ~14 characters per line |
| Page title | 39px | Bold | letter-spacing -0.02em |
| Section title | 25px | Bold | |
| Sub-heading | 20px | Bold | |
| Intro text | 18–20px | Regular | in Pencil |
| Body | 16px | Regular | line-height 1.5 |
| Small / captions | 14px | Regular | in Pencil |
| Hand-written grade | 44–56px | Kalam Bold | in Red, rotated -4° to -7° |
| Circled issue number | 15px | Kalam Bold | white on a red circle |

Headings are sentence case ("Hand in your work. Get it marked."), never ALL CAPS, never one highlighted word.

**For video:** scale the web sizes about 2× for 1920×1080 (hero headline ~100px, body ~32px). On a phone-shaped 1080×1920 frame, about 2.5×.

## Signature elements

1. **Ruled paper.** Faint `#C9CFD3` horizontal lines, 1px thick, every 32px (about 64px at 1080p), across the whole background. On the website this is for public pages (home, login, sign-up); the working screens (admin, teacher, student, review, marked work) use plain paper so lists stay easy to read.
2. **The double red margin line.** Two 1px red lines, 2px apart (4px total), at 75% opacity, running top to bottom, 64px from the left edge on desktop (about 128px at 1080p). Content starts 28px to its right.
3. **Handwritten grades.** Red Kalam, slightly rotated, with a small handwritten comment underneath, e.g. **18/20** *clear and well argued*.
4. **Red-pen marks on text.** A wavy red underline (about 1.5px), or a light red wash (16% opacity) with a solid red underline, plus a circled red number at the start.
5. **Margin numbers.** Red Kalam numerals in the margin, left of the red line, like question numbers. Only for real sequences (steps 1, 2, 3), never as decoration.
6. **Today's date** in Atkinson Hyperlegible Next Light (300), upright and the same size as the wordmark, before it, separated by a short black rule.

## Logo

The wordmark is the word **Greadter** in Atkinson Hyperlegible Bold, letter-spacing -0.01em, in Ink. On the website it sits in the top bar: the date (Atkinson Hyperlegible Next Light), a 2px black divider, then the wordmark. There is no separate symbol. Don't stretch, outline, recolour or add effects to it.

## Buttons and shapes

- **Primary button:** solid black, cream text, Bold, 3px corner radius, 2px border. Turns red on hover.
- **Secondary button:** transparent with a 2px black outline.
- **Approve:** green outline; **Delete:** red outline.
- Corners are nearly square (2–3px). Cards are flat sheets with a 1px ruled-line border, no shadow.
- Text links are underlined in red, 2px thick.

## Motion

Motion is rare and always looks like a pen or a highlighter. One thing moves at a time.

| Move | How | Timing |
|---|---|---|
| **Write in** | Reveal left to right (a clip/wipe), as if being written | 900 ms, easing `cubic-bezier(.6, 0, .3, 1)` |
| **Wipe off** | Erase left to right, speeding up | 550 ms, easing `cubic-bezier(.5, 0, .75, 0)` |
| **Hold** | Leave it readable before the next change | about 3.6 s |
| **Highlighter swipe** | A translucent bar grows left to right behind the words | about 400–600 ms |
| **Underline** | The red wavy line draws left to right under the words | about 400 ms |
| **Ring** | A red circle drawn around a final mark, after the number is written | about 600 ms |
| **Page turn** | A sheet turns on its left edge. On the home page it bends: the right edge lifts first and trails at the end. Between public pages the whole page turns flat | 950 ms bending, 520 ms flat |

On the home page a pile of three sample pages plays in a loop: each page is marked one stroke at a time (underline, number, tick, grade, ring, note), held for about 2.6 seconds, then turned, and the pile gets thinner. After the third page it turns back to the first. Anything that plays by itself for more than 5 seconds needs a way to stop it; here, clicking a mark stops the pile (there are no page buttons). In the app, motion only confirms something the person did or shows a mark. Everything is still for people who ask their device for less motion. Avoid: fades with slide-up, bounces, spins, zooms, particle effects, and anything moving in the background behind text.

## Voice

Plain, calm and specific. Short sentences, sentence case, active verbs. Say exactly what happens.

| Do | Don't |
|---|---|
| "Hand in your work. Get it marked." | "Revolutionize your grading workflow!" |
| "Run AI check" / "Publish to student" | "Submit" / "Go" |
| "Your mark for Linked lists is ready." | "Exciting news! 🎉" |
| "Detectors often flag genuine writing. Treat this as a reason to look closer." | "Catch cheaters instantly!" |

No exclamation marks, no emoji, no hype words (seamless, effortless, powerful, revolutionary). The AI is a helper for the teacher, never the judge: say "the AI suggests", "your teacher decides".

**Real lines from the site you can reuse:**
- "Hand in your work. Get it marked."
- "Students upload assignments for their section. An AI check does the first read, and teachers decide every mark before anyone sees it."
- "When your teacher publishes the mark, you get it back with each mistake marked in red on your PDF and explained."
- Sample grades: **18/20** clear and well argued · **9/10** neat working · **A−** strong conclusion · **27/30** good use of sources · **B+** well structured · **15/20** check your references

## A frame that looks like Greadter

```
┌──────────────────────────────────────────────────────────────┐
│ Thu, 12 Nov 2026 | Greadter                            Home  │  ← top bar, 2px black rule under it
├──────────────────────────────────────────────────────────────┤
│      ‖                                                       │  ← faint ruled lines across the whole frame
│      ‖  Hand in your work.                      18/20        │  ← black Bold headline; red Kalam grade, rotated
│      ‖  Get it marked.                   clear and well argued│
│      ‖                                                       │
│   1  ‖  Hand in                                              │  ← red Kalam margin number, left of the red line
│   2  ‖  Get marked                                           │
│   3  ‖  See your grade                                       │
└──────────────────────────────────────────────────────────────┘
       ↑ double red margin line
```

Left-aligned, like writing on a page. Generous space; never centre a whole frame of body text.

## Don'ts

- Don't use red for anything that isn't a mark, a grade, the margin line or a warning.
- Don't use dark mode or a black background: Greadter is always cream paper.
- Don't use a terracotta/orange accent, a serif headline font, or other "generic AI website" looks.
- Don't use stock photos of laptops or smiling students; show the product (a marked page, a grade, the review screen).
- Don't animate several things at once.
