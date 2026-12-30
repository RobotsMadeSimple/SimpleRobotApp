// G-code tokenizer for the code editor: colouring only, one token at a time. Structurally a
// CodeMirror StreamParser (no import, so this stays dependency free like srsTokens.ts).

type StreamLike = {
  pos: number; string: string;
  sol(): boolean; eatSpace(): boolean; skipToEnd(): void;
};

const WORD = /[A-Za-z]\s*[+-]?[\d.]*/y;

/** CodeMirror tag names per word letter; anything else is an axis or parameter. */
function wordTag(letter: string): string {
  switch (letter) {
    case "G": return "keyword";
    case "M": case "T": return "controlKeyword";
    case "F": case "S": return "number";
    case "N": case "O": return "comment";
    default: return "variableName";
  }
}

export const gcodeStreamParser = {
  name: "gcode",
  startState: () => ({ comment: false }),
  copyState: (s: { comment: boolean }) => ({ ...s }),
  token(stream: StreamLike, state: { comment: boolean }): string | null {
    if (stream.sol()) state.comment = false;
    if (!state.comment && stream.eatSpace()) return null;
    const ch = stream.string[stream.pos];
    if (state.comment || ch === "(") {
      const end = stream.string.indexOf(")", stream.pos);
      stream.pos = end < 0 ? stream.string.length : end + 1;
      state.comment = false; // a comment never runs past its line
      return "comment";
    }
    if (ch === ";" || ch === "%") { stream.skipToEnd(); return "comment"; }
    WORD.lastIndex = stream.pos;
    const m = WORD.exec(stream.string);
    if (m) { stream.pos += m[0].length; return wordTag(m[0][0].toUpperCase()); }
    stream.pos++;
    return "invalid";
  },
  languageData: { commentTokens: { line: ";" } },
};
