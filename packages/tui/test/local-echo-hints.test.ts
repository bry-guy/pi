import assert from "node:assert";
import { describe, it } from "node:test";
import { Editor } from "../src/components/editor.ts";
import { Input } from "../src/components/input.ts";
import { formatLocalEchoHint, isLocalEchoHintReply, type LocalEchoHint } from "../src/local-echo-hints.ts";
import type { Component, TUI } from "../src/tui.ts";
import { TuiMainScreen } from "../src/tui-main-screen.ts";
import { defaultEditorTheme } from "./test-themes.ts";
import { VirtualTerminal } from "./virtual-terminal.ts";

function createEditor(width = 20, text = ""): Editor {
	const editor = new Editor(new TuiMainScreen(new VirtualTerminal(width, 24)), defaultEditorTheme);
	editor.focused = true;
	editor.setText(text);
	return editor;
}

describe("isLocalEchoHintReply", () => {
	it("accepts the version reply with either terminator and future pairs", () => {
		assert.equal(isLocalEchoHintReply("\x1b]7600;v=1\x1b\\"), true);
		assert.equal(isLocalEchoHintReply("\x1b]7600;v=1\x07"), true);
		assert.equal(isLocalEchoHintReply("\x1b]7600;v=2:limit=4096\x1b\\"), true);
		assert.equal(isLocalEchoHintReply("\x1b]7600;?\x1b\\"), false);
		assert.equal(isLocalEchoHintReply("\x1b]7600;n=1:b=0:a=0:w=10\x1b\\"), false);
		assert.equal(isLocalEchoHintReply("\x1b]7501;?\x1b\\"), false);
	});
});

describe("formatLocalEchoHint", () => {
	it("encodes the caret row, the ops and how the caret is drawn", () => {
		const hint: LocalEchoHint = { before: 2, after: 3, room: 18, ops: "ibdme", caret: "terminal" };
		assert.equal(formatLocalEchoHint(hint), "\x1b]7600;b=2:a=3:w=18:o=ibdme:c=t\x1b\\");
		assert.equal(formatLocalEchoHint({ ...hint, caret: "program" }), "\x1b]7600;b=2:a=3:w=18:o=ibdme:c=r\x1b\\");
	});
});

describe("Editor.getLocalEchoCaretRow", () => {
	it("reports the cells around the caret and every op on a line of its own", () => {
		const editor = createEditor(20, "hi");
		editor.render(20);
		// Without padding the editor wraps at width - 1 and the caret uses the last column.
		assert.deepEqual(editor.getLocalEchoCaretRow(), { before: 2, after: 0, room: 18, ops: "ibdme" });
	});

	it("counts the text after the caret", () => {
		const editor = createEditor(20, "hi");
		editor.handleInput("\x1b[D");
		editor.render(20);
		assert.deepEqual(editor.getLocalEchoCaretRow(), { before: 1, after: 1, room: 19, ops: "ibdme" });
	});

	it("counts double-width characters as the cells they take", () => {
		const editor = createEditor(20, "世界");
		editor.render(20);
		assert.deepEqual(editor.getLocalEchoCaretRow(), { before: 4, after: 0, room: 16, ops: "ibdme" });
	});

	it("drops the ops that shorten a row whose line continues on the next row", () => {
		const editor = createEditor(10, "aaaaaaaaaaaabbb");
		editor.handleInput("\x1b[H");
		editor.render(10);
		// Row 1 of a wrapped line: Backspace and Delete would pull text up from row 2.
		assert.deepEqual(editor.getLocalEchoCaretRow(), { before: 0, after: 9, room: 10, ops: "im" });
	});

	it("leaves out what would move words between the rows of a wrapped line", () => {
		const editor = createEditor(12, "aaaa bbbb cccc dd");
		editor.render(12);
		// Row "cccc dd": past its first word, which would fit above if it were shorter.
		assert.deepEqual(editor.getLocalEchoCaretRow()?.before, 3);
		assert.equal(editor.getLocalEchoCaretRow()?.ops, "ibdm");
		for (let i = 0; i < 4; i++) editor.handleInput("\x1b[D");
		editor.render(12);
		// Inside that word: a space would split it, and send the first half up.
		assert.equal(editor.getLocalEchoCaretRow()?.ops, "im");
		assert.equal(editor.getLocalEchoCaretRow()?.excluded, " ");
	});

	it("ends the erasable cells after a paste marker, which Backspace deletes as one unit", () => {
		const editor = createEditor(40, "");
		editor.handleInput(`\x1b[200~${"x".repeat(1001)}\x1b[201~`);
		editor.handleInput("o");
		editor.handleInput("k");
		editor.render(40);
		assert.equal(editor.getText(), "[paste #1 1001 chars]ok");
		// Only "ok" may be erased, and Home and End would move over the marker, so they are left out.
		assert.deepEqual(editor.getLocalEchoCaretRow(), { before: 2, after: 0, room: 17, ops: "ibdm" });
	});

	it("reports nothing without focus, and nothing in jump mode, where a character jumps", () => {
		const editor = createEditor(20, "hi");
		editor.focused = false;
		editor.render(20);
		assert.equal(editor.getLocalEchoCaretRow(), undefined);

		editor.focused = true;
		editor.handleInput("\x1d"); // ctrl+]: the next character typed jumps to its next occurrence
		editor.render(20);
		assert.equal(editor.getLocalEchoCaretRow(), undefined);
	});
});

describe("Input.getLocalEchoCaretRow", () => {
	it("reports the field after the prompt, and a placeholder as an empty field", () => {
		const input = new Input({ prompt: "> ", placeholder: "type here" });
		input.focused = true;
		input.render(20);
		assert.deepEqual(input.getLocalEchoCaretRow(), { before: 0, after: 0, room: 18, ops: "ibdme" });

		input.handleInput("h");
		input.handleInput("i");
		input.handleInput("\x1b[D");
		input.render(20);
		assert.deepEqual(input.getLocalEchoCaretRow(), { before: 1, after: 1, room: 17, ops: "ibdme" });
	});

	it("reports nothing while the field scrolls horizontally, which no op describes", () => {
		const input = new Input({ prompt: "> " });
		input.focused = true;
		for (const char of "x".repeat(17)) input.handleInput(char);
		input.render(20);
		assert.deepEqual(input.getLocalEchoCaretRow(), { before: 17, after: 0, room: 1, ops: "ibdme" });

		input.handleInput("x");
		input.render(20);
		assert.equal(input.getLocalEchoCaretRow(), undefined);
	});

	it("reports nothing without focus", () => {
		const input = new Input({ prompt: "> " });
		input.handleInput("h");
		input.render(20);
		assert.equal(input.getLocalEchoCaretRow(), undefined);
	});
});

class HintRecordingTerminal extends VirtualTerminal {
	readonly events: string[] = [];

	override write(data: string): void {
		if (data.includes("\x1b[")) this.events.push("write");
		super.write(data);
	}

	setLocalEchoHint(hint: LocalEchoHint | undefined): void {
		this.events.push(hint ? formatLocalEchoHint(hint, 0) : "off");
	}
}

describe("TUI local echo hints", () => {
	function render(configure: (tui: TUI, editor: Editor) => void): string[] {
		const terminal = new HintRecordingTerminal(20, 24);
		const tui = new TuiMainScreen(terminal);
		const editor = new Editor(tui, defaultEditorTheme);
		editor.setText("hi");
		tui.addChild(editor);
		tui.setFocus(editor);
		tui.start();
		tui.renderNow();
		terminal.events.length = 0;
		configure(tui, editor);
		tui.renderNow();
		const events = [...terminal.events];
		tui.stop();
		return events;
	}

	it("sends the focused editor's hint last in the frame, after the caret is placed", () => {
		const events = render(() => {});
		assert.equal(events.at(-1), "\x1b]7600;b=2:a=0:w=18:o=ibdme:c=r\x1b\\");
		assert.equal(events.at(-2), "write");
	});

	it("sends off when the focus leaves the text field", () => {
		const blank: Component = { render: () => ["no field here"], invalidate: () => {} };
		const events = render((tui) => {
			tui.addChild(blank);
			tui.setFocus(blank);
		});
		assert.equal(events.at(-1), "off");
	});

	it("sends off while an overlay is visible, which may cover the field", () => {
		const overlay: Component = { render: () => ["overlay"], invalidate: () => {} };
		const events = render((tui) => tui.showOverlay(overlay));
		assert.equal(events.at(-1), "off");
	});
});
