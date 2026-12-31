import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { approvalDollars, approvalPriceWords } from "./price.js";

/** Exact digits of a spending ceiling, including fractions of a cent. */
export function approvalCostText(milliunits: number): string {
  return `Up to ${approvalDollars(milliunits)} of Team credit`;
}

/** Hide only the repeated host price, never a warning about money already spent. */
export function approvalSummaryWithoutPrice(
  description: Parameters<typeof approvalPriceWords>[0],
): string | undefined {
  const price = approvalPriceWords(description);
  if (price === undefined) return description.summary;
  const spent = price.indexOf(" Already spent:");
  const warning = spent < 0 ? "" : price.slice(spent + 1);
  const rest = description.summary?.slice(price.length) ?? "";
  return `${warning}${rest}`.trim() || undefined;
}

const creditFormat = {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 5,
  roundingMode: "floor",
} as const;
const creditDollars = new Intl.NumberFormat("en-US", creditFormat);

/** Display a conservative remaining balance; this neither reserves nor charges it. */
export function approvalCreditAfter(
  availableUsd: number,
  priceMilliunits: number,
): string {
  const after = Math.max(0, availableUsd - priceMilliunits / 100_000);
  return `${creditDollars.format(availableUsd)} left, at least ${creditDollars.format(after)} after this`;
}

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

/** A plain key as words; any other keeps its exact quoted name. */
function fieldLabel(key: string): string {
  if (!plainKey.test(key)) return JSON.stringify(key);
  const words = key.replace(/([a-z0-9])([A-Z])/gu, "$1 $2").toLowerCase();
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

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
    return {
      key: JSON.stringify(key),
      label: fieldLabel(key),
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

/** A field that names something only a machine reads: an identity, revision or digest. */
const machineKey =
  /^(?:id|ids|computer|basedOn|revision|digest|sha256|authorityFence)$|[a-z0-9](?:Id|Ids|ID|Sha256|Digest|Revision)$/u;
/** A value that is such a name, whatever its field is called. */
const machineValue =
  /^(?:(?:[a-z]+:)?[a-z]+_(?=[A-Za-z_-]*\d)[A-Za-z0-9_-]{8,}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|(?:sha256:)?[0-9a-f]{32,})$/u;
const isFlag = Schema.is(Schema.Boolean);
const isCount = Schema.is(Schema.Number);
const isList = Schema.is(Schema.Array(Schema.Json));

/** One value as a person reads it, or undefined when only Details can show it. */
function plainValue(value: Schema.Json): string | undefined {
  if (value === null) return "None";
  if (isFlag(value)) return value ? "Yes" : "No";
  if (isCount(value)) return String(value);
  if (isText(value)) {
    if (machineValue.test(value)) return undefined;
    return looksLikeJson.test(value) ? JSON.stringify(value) : value;
  }
  return undefined;
}

/** A list of plain values, one a line; an item with its own lines is quoted. */
function plainList(value: Schema.Json): string | undefined {
  if (!isList(value)) return plainValue(value);
  if (value.length === 0) return "None";
  const lines = value.map((item) => {
    const shown = plainValue(item);
    return shown?.includes("\n") === true ? JSON.stringify(shown) : shown;
  });
  return lines.every((line) => line !== undefined)
    ? lines.join("\n")
    : undefined;
}

/** What of an input reads plainly, and how many of its fields do not. */
export type ApprovalPlainFields = Readonly<{
  /** The fields a person can read, whole. */
  fields: readonly ApprovalInputField[];
  /** How many fields only the complete input shows. */
  more: number;
}>;

const isGroup = Schema.is(Schema.Record(Schema.String, Schema.Json));

/**
 * The input's fields with one level of nesting opened: a group of fields gives
 * its own, each under the path that leads to it. The record's order is kept.
 */
function openedFields(input: Readonly<Record<string, Schema.Json>>) {
  return Object.entries(input).flatMap(([key, value]) =>
    !machineKey.test(key) && isGroup(value) && Object.keys(value).length > 0
      ? Object.entries(value).map(([inner, held]) => ({
          path: [key, inner],
          key: inner,
          value: held,
        }))
      : [{ path: [key], key, value }],
  );
}

/**
 * The input's fields a person can read without knowing the tool: text, numbers,
 * yes or no, and lists of those, at the top or one group down. Identities and
 * anything nested deeper are only counted, in `more`, for the caller to say
 * that the complete input holds them. Nothing shown is shortened. Two fields
 * that would read the same show their exact paths.
 */
export function approvalPlainFields(inputJson: string): ApprovalPlainFields {
  const decoded = Option.getOrUndefined(decodeFields(inputJson));
  if (decoded === undefined) return { fields: [], more: 1 };
  const all = openedFields(decoded);
  const shown = all.flatMap(({ path, key, value }) => {
    const text = machineKey.test(key) ? undefined : plainList(value);
    return text === undefined ? [] : [{ path, label: fieldLabel(key), text }];
  });
  return {
    fields: shown.map(({ path, label, text }) => ({
      label: visibleApprovalText(
        shown.filter((other) => other.label === label).length > 1
          ? path.map((part) => JSON.stringify(part)).join(".")
          : label,
      ),
      value: visibleApprovalLines(text),
    })),
    more: all.length - shown.length,
  };
}
