// What a verify press achieved, decided from what the widget shows afterwards.
//
// Pure on purpose: it takes evidence a round already reads and returns a
// classification, so the round loop, the records and the tests share one
// definition of the widget's answers.
//
// Limits:
//   - "solved" only means the challenge frame is gone; whether a token was
//     issued is decided by the caller
//   - a continuation is claimed only when the target text and the payload
//     image are both unchanged, which is what separates "same challenge, more
//     images" from "new challenge, same category"
//   - the classification reads the visible error nodes only; a hidden node is
//     not an answer

export type PressOutcome =
  | 'solved'
  | 'continuation'
  | 'rejection'
  | 'sequence-advance'
  | 'unknown'
  // The widget answered with its rate-limit message. classifyPress never
  // returns it: only the solve loop sees the frame body that carries it.
  | 'blocked';

export interface PressEvidence {
  /** False once the challenge frame is gone. */
  framePresent: boolean;
  /** Visible error texts after the press. */
  errors: string[];
  targetBefore: string;
  targetAfter: string | null;
  imageHashBefore: string | null;
  imageHashAfter: string | null;
}

export interface PressRecord {
  /** Diagnostic: the widget as it looked when a press went unanswered. */
  snapshot?: unknown;
  press: number;
  /** The button label that was pressed: VERIFY, NEXT or SKIP. */
  label: string | null;
  /** Tiles selected at the moment of the press. */
  selectedBefore: number;
  /** Tiles clicked since the previous press. */
  clickedSinceLastPress: number;
  outcome: PressOutcome;
  /**
   * What made a press a solved one: the anchor showing solved, or the frame
   * disappearing. Null for every other outcome, and null when nothing at all
   * came back.
   */
  signal: 'anchor' | 'gone' | null;
  /** How the press reached the widget: a mouse click or a click in the DOM. */
  pressMethod: 'mouse' | 'dom' | null;
  errors: string[];
  targetAfter: string | null;
  imageHashBefore: string | null;
  imageHashAfter: string | null;
  /** The widget's userverify verdict (1 accepted, 0 rejected); null when none was read. */
  serverVerdict: 0 | 1 | null;
  /** 'server' when serverVerdict decided the outcome, 'dom' for the text/DOM classification. */
  verdictSource: 'server' | 'dom';
}

// The widget's own wordings. "Please try again." carries a full stop so the
// blocked message "Please try again later." is not read as a rejection.
const REJECTIONS = [/please try again\s*\./i, /select all matching images/i, /select around the object/i];
const MORE_IMAGES = /also check the new images/i;

/** True when the visible errors reject the challenge. Used for a press the
 * widget refused on the page without asking the server. */
export function localRejection(errors: string[]): boolean {
  return errors.some((error) => REJECTIONS.some((pattern) => pattern.test(error)));
}

/** True when the widget refused a press until the new images have been seen. */
export function waitForNewImages(errors: string[]): boolean {
  return errors.some((error) => MORE_IMAGES.test(error));
}

function sameText(before: string, after: string | null): boolean {
  if (after === null) return false;
  const normalise = (value: string): string => value.replace(/\s+/g, ' ').trim();
  return normalise(before) === normalise(after);
}

export function classifyPress(evidence: PressEvidence): PressOutcome {
  if (!evidence.framePresent) return 'solved';

  if (evidence.errors.some((error) => REJECTIONS.some((pattern) => pattern.test(error)))) {
    return 'rejection';
  }

  if (evidence.errors.some((error) => MORE_IMAGES.test(error))) {
    const sameChallenge =
      sameText(evidence.targetBefore, evidence.targetAfter) &&
      evidence.imageHashBefore !== null &&
      evidence.imageHashBefore === evidence.imageHashAfter;
    return sameChallenge ? 'continuation' : 'rejection';
  }

  if (evidence.errors.length === 0) {
    const imageChanged =
      evidence.imageHashBefore !== null &&
      evidence.imageHashAfter !== null &&
      evidence.imageHashBefore !== evidence.imageHashAfter;
    // A 4x4 sequence advances to its next image with no error at all.
    return imageChanged ? 'sequence-advance' : 'unknown';
  }

  return 'unknown';
}
