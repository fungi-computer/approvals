import { expect, it } from "vitest";
import { approvalCreditAfter } from "../src/text.js";

it.each([
  [20, 54_000, "$20.00 left, at least $19.46 after this"],
  [20, 60_001, "$20.00 left, at least $19.39999 after this"],
  [0.005, 1, "$0.005 left, at least $0.00499 after this"],
  [1, 200_000, "$1.00 left, at least $0.00 after this"],
  [20, 0, "$20.00 left, at least $20.00 after this"],
  [20.000009, 54_000, "$20.00 left, at least $19.46 after this"],
])(
  "states the conservative balance after this ceiling (%s, %s)",
  (balance, cost, text) => {
    expect(approvalCreditAfter(balance, cost)).toBe(text);
  },
);
