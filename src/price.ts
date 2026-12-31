/** What a paid card says when nothing could quote it. */
export const APPROVAL_PRICE_UNKNOWN =
  "Price unknown. Approving charges the actual cost to Team credit.";

/** The stored milliunits, in dollars without losing a fractional cent. */
export function approvalDollars(milliunits: number): string {
  const amount = BigInt(milliunits);
  const fraction = String(amount % 100_000n)
    .padStart(5, "0")
    .replace(/0+$/u, "")
    .padEnd(2, "0");
  return `$${String(amount / 100_000n)}.${fraction}`;
}

/** Retained durable sentence formatting; these bytes are fingerprinted. */
function money(price: number): string {
  if (price > 0 && price < 100) return "under $0.001";
  const thousandths = Math.ceil(price / 100);
  return `$${(thousandths / 1_000).toFixed(thousandths % 10 === 0 ? 2 : 3)}`;
}

/** The sentence a card says a price in, in Team credit. */
export function priceLine(
  price: number,
  before?: number,
  spent?: number,
): string {
  if (before === undefined) return `Price: ${money(price)} of Team credit.`;
  const now = `The price is now ${money(price)} of Team credit (it was ${money(before)}).`;
  return spent === undefined || spent === 0
    ? now
    : `${now} Already spent: ${money(spent)}, kept even if you deny.`;
}

/** The price first, so a long App description never cuts it off. */
export function withPrice(line: string, rest: string): string {
  const cut = `${line} ${rest.trim()}`.trim().slice(0, 512);
  // Never half of a surrogate pair.
  return /[\uD800-\uDBFF]$/u.test(cut) ? cut.slice(0, -1) : cut;
}

const amount = String.raw`(?:under \$0\.001|\$\d+\.\d{2,5})`;
const priceWords = new RegExp(
  [
    String.raw`^Price: ${amount} of Team credit\.`,
    String.raw`^The price is now ${amount} of Team credit \(it was ${amount}\)\.(?: Already spent: ${amount}, kept even if you deny\.)?`,
    `^${APPROVAL_PRICE_UNKNOWN.replaceAll(".", String.raw`\.`)}`,
  ].join("|"),
  "u",
);

/**
 * The host's own price sentence at the start of an App write's summary, for a
 * surface that shows none of the rest. An App's words open by naming it, so
 * they never match.
 */
export function approvalPriceWords(
  description: Readonly<{
    summary?: string;
    subject?: Readonly<{ origin?: "host" | "app" }>;
  }>,
): string | undefined {
  return description.subject?.origin === "app"
    ? priceWords.exec(description.summary ?? "")?.[0]
    : undefined;
}
