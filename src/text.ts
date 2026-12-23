/** Characters that can hide text, reorder it or introduce an unmarked line. */
const hiddenCharacters =
  /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]/gu;

/** A public approval label stays visible and on one line. */
export function approvalDisplayText(text: string): string {
  return text.replace(hiddenCharacters, " ");
}

/** Make hidden characters visible inside an already JSON-quoted value or prefix. */
export function escapeApprovalQuote(quoted: string): string {
  return quoted.replace(hiddenCharacters, (character) =>
    Array.from(
      { length: character.length },
      (_, index) =>
        `\\u${character.charCodeAt(index).toString(16).padStart(4, "0")}`,
    ).join(""),
  );
}

/** Plain card text shows each hidden character explicitly, without changing its input. */
export function visibleApprovalText(text: string): string {
  return text.replace(
    hiddenCharacters,
    (character) => `\\u{${String(character.codePointAt(0)?.toString(16))}}`,
  );
}
