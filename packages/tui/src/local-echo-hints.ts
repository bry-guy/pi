/**
 * Local Echo Hints (OSC 7600): a program tells the terminal where typing goes and what keys do there.
 * The terminal can then draw typing at once over a slow link instead of after a round trip.
 *
 * Spec: https://github.com/bry-guy/ghossh/blob/main/spec/local-echo-hints.md
 */

/** Support query. A supporting terminal replies on the program's input. */
export const LOCAL_ECHO_HINT_QUERY = "\x1b]7600;?\x1b\\";

/** Ends hints: there is no caret to predict at. */
export const LOCAL_ECHO_HINT_OFF = "\x1b]7600;-\x1b\\";

/** The reply to {@link LOCAL_ECHO_HINT_QUERY}. Later spec revisions may add pairs after the version. */
export function isLocalEchoHintReply(sequence: string): boolean {
	return /^\x1b\]7600;v=\d+[^\x07\x1b]*(?:\x07|\x1b\\)$/.test(sequence);
}

/**
 * The caret's row in a focused text field, in cells, as the field reports it for the frame it rendered.
 * A key is in `ops` only if it does exactly what the spec says and nothing the user would see as wrong,
 * and `before` and `after` end where that stops being true.
 */
export interface LocalEchoCaretRow {
	/** Text cells before the caret that backspace and the cursor keys may erase or move over. */
	before: number;
	/** Text cells from the caret to the end of the text on the row. */
	after: number;
	/** Cells from the caret to the end of the field on the row, counting the caret's cell. */
	room: number;
	/** Allowed ops: `i` insert, `b` backspace, `d` delete, `m` left and right, `e` home and end. */
	ops: string;
	/** Characters that `i` does not hold for. */
	excluded?: string;
}

/** A caret row plus how the caret is drawn, which the renderer knows. */
export interface LocalEchoHint extends LocalEchoCaretRow {
	/** `terminal`: the hardware cursor. `program`: a reverse-video cell the program draws. */
	caret: "terminal" | "program";
}

/**
 * Encode a hint. The spec's optional `n`, how much input the frame shows, is left out: the terminal then
 * works that out from the text.
 */
export function formatLocalEchoHint(hint: LocalEchoHint): string {
	const caret = hint.caret === "terminal" ? "t" : "r";
	const excluded = hint.excluded ? `:x=${Buffer.from(hint.excluded).toString("base64")}` : "";
	return `\x1b]7600;b=${hint.before}:a=${hint.after}:w=${hint.room}:o=${hint.ops}:c=${caret}${excluded}\x1b\\`;
}
