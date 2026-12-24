import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

/** Characters that can hide text, reorder it or introduce an unmarked line. */
const hiddenCharacters =
  /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]/gu;

/** A no-break, thin or other unusual space, which reads as an ordinary one. */
const unusualSpaces = /\p{Zs}/gu;

/**
 * An operation id as words a person reads: `notes.deletePage` is
 * `Notes delete page`. For an operation whose owner gave it no name.
 */
export function approvalOperationName(operation: string): string {
  const words = operation
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2")
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, "$1 $2")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== "")
    .map((word) => (/^\p{Lu}{2,}$/u.test(word) ? word : word.toLowerCase()))
    .join(" ");
  return words === ""
    ? operation
    : `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

/** A public approval label stays visible and on one line. */
export function approvalDisplayText(text: string): string {
  return text.replace(hiddenCharacters, " ").replace(unusualSpaces, " ");
}

/** Make hidden characters visible inside an already JSON-quoted value or prefix. */
export function escapeApprovalQuote(quoted: string): string {
  return quoted
    .replace(unusualSpaces, " ")
    .replace(hiddenCharacters, (character) =>
      Array.from(
        { length: character.length },
        (_, index) =>
          `\\u${character.charCodeAt(index).toString(16).padStart(4, "0")}`,
      ).join(""),
    );
}

/** Plain card text shows each hidden character explicitly, without changing its input. */
export function visibleApprovalText(text: string): string {
  return text
    .replace(unusualSpaces, " ")
    .replace(
      hiddenCharacters,
      (character) => `\\u{${String(character.codePointAt(0)?.toString(16))}}`,
    );
}

/** The same for text of several lines: its line breaks stay line breaks. */
export function visibleApprovalLines(text: string): string {
  return text.split("\n").map(visibleApprovalText).join("\n");
}

/** Text of several lines as one: a line break reads as a space. */
export function oneApprovalLine(text: string): string {
  return text.replace(/\r?\n/gu, " ");
}

/** What a card says when it can draw only the beginning of a request. */
export function approvalTooLong(inputBytes: number): string {
  const [size, unit] =
    inputBytes < 1000
      ? [inputBytes, "bytes"]
      : inputBytes < 999_500
        ? [Math.round(inputBytes / 1000), "KB"]
        : [Math.round(inputBytes / 100_000) / 10, "MB"];
  return `This request is too long to show here in full (${size.toLocaleString("en")} ${unit}). This is the beginning.`;
}

const decodeFields = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json)),
);
const isText = Schema.is(Schema.String);
const plainKey = /^[A-Za-z][A-Za-z0-9]*$/u;
/** A bare word that reads as another JSON value is quoted, so it cannot pose as one. */
const looksLikeJson =
  /^(?:|none|null|true|false|[-+.\d][-+.\deE]*|["{[].*)$/isu;

/** One top-level field of an input, as a person reads it. */
export type ApprovalInputField = Readonly<{
  /** Its name; empty when the input has no fields of its own. */
  label: string;
  /** Its whole value. */
  value: string;
}>;

/**
 * Every top-level field of the exact input under its own label. Text keeps its
 * spaces and lines, everything else is JSON, and a hidden character is spelled
 * out. Two keys that would read the same keep their exact names. Nothing is
 * shortened.
 */
export function approvalInputFields(
  inputJson: string,
): readonly ApprovalInputField[] {
  const decoded = Option.getOrUndefined(decodeFields(inputJson));
  const fields = decoded === undefined ? [] : Object.entries(decoded);
  if (fields.length === 0)
    return [{ label: "", value: visibleApprovalLines(inputJson) }];
  const named = fields.map(([key, value]) => {
    const words = key.replace(/([a-z0-9])([A-Z])/gu, "$1 $2").toLowerCase();
    return {
      key: JSON.stringify(key),
      label: plainKey.test(key)
        ? `${words.charAt(0).toUpperCase()}${words.slice(1)}`
        : JSON.stringify(key),
      value:
        isText(value) && !looksLikeJson.test(value)
          ? value
          : JSON.stringify(value, null, 2),
    };
  });
  return named.map(({ key, label, value }) => ({
    label: visibleApprovalText(
      named.filter((field) => field.label === label).length > 1 ? key : label,
    ),
    value: visibleApprovalLines(value),
  }));
}
