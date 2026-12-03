import type { Collection } from '@/types';

/* ---------- Receipt pads (the administrator gives each agent a pad of receipts, e.g. 50) ---------- */

export type ReceiptPad = {
  id: string;
  agentId: string;
  /** Number of receipts in the pad (normally 50). */
  count: number;
  /** First receipt number of the pad (e.g. 10451). null when the administrator did not write it. */
  startNumber: number | null;
  /** YYYY-MM-DD the pad was given. */
  issuedDate: string;
  notes: string;
  createdAt: string;
};

export type NewReceiptPadInput = {
  agentId: string;
  count: number;
  startNumber: number | null;
  issuedDate: string;
  notes: string;
};

export type ReceiptPadRow = {
  id: string;
  agent_id: string;
  pad_count: number | string;
  start_number: number | string | null;
  issued_date: string;
  notes: string | null;
  created_at: string | null;
};

export const PAD_COLUMNS = 'id, agent_id, pad_count, start_number, issued_date, notes, created_at';

export const DEFAULT_PAD_SIZE = 50;

export function rowToPad(row: ReceiptPadRow): ReceiptPad {
  const start = row.start_number === null || row.start_number === undefined ? null : Number(row.start_number);
  return {
    id: String(row.id),
    agentId: String(row.agent_id).trim(),
    count: Number(row.pad_count) || 0,
    startNumber: start !== null && Number.isFinite(start) ? start : null,
    issuedDate: String(row.issued_date ?? '').split('T')[0],
    notes: row.notes ?? '',
    createdAt: row.created_at ?? '',
  };
}

/** "978601-978650" -> { first: 978601, last: 978650, count: 50 }. Returns null when the text is not a valid range. */
export function parseRange(text: string): { first: number; last: number; count: number } | null {
  const match = String(text ?? '').match(/^\s*(\d+)\s*[-\u2013\u2014]\s*(\d+)\s*$/);
  if (!match) return null;
  const first = Number(match[1]);
  const last = Number(match[2]);
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || last < first) return null;
  return { first, last, count: last - first + 1 };
}

/**
 * What the administrator typed for a pad:
 *   "978601"         -> a normal pad of 50 receipts: 978601-978650
 *   "978601-978650"  -> exactly that range
 */
export function parsePad(text: string): { first: number; last: number; count: number } | null {
  const single = String(text ?? '').match(/^\s*(\d+)\s*$/);
  if (single) {
    const first = Number(single[1]);
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(first + DEFAULT_PAD_SIZE)) return null;
    return { first, last: first + DEFAULT_PAD_SIZE - 1, count: DEFAULT_PAD_SIZE };
  }
  return parseRange(text);
}

/**
 * One entry can hold several pads separated by "/" (also "," ";" or a new line):
 *   "978601-978650"                      -> 1 pad
 *   "978601-978650/978701-978750"        -> 2 pads
 * Returns null when any part is not valid.
 */
export function parsePads(text: string): { first: number; last: number; count: number }[] | null {
  const pieces = String(text ?? '').split(/[\/,;\n]+/).map((piece) => piece.trim()).filter(Boolean);
  if (pieces.length === 0) return null;
  const result: { first: number; last: number; count: number }[] = [];
  for (const piece of pieces) {
    const one = parsePad(piece);
    if (!one) return null;
    result.push(one);
  }
  return result;
}

/** Most receipts one entry may cover (= 100 pads of 50). Protects against a typing mistake such as 1-99999999. */
export const MAX_RECEIPTS_PER_ENTRY = 5000;

/**
 * One long range is cut into pads of 50 receipts (the last pad may be smaller):
 *   978601-979100 (500 receipts) -> 10 pads: 978601-978650, 978651-978700, ... 979051-979100
 */
export function splitIntoPads(range: { first: number; last: number; count: number }): { first: number; last: number; count: number }[] {
  if (range.count <= DEFAULT_PAD_SIZE) return [range];
  const pads: { first: number; last: number; count: number }[] = [];
  for (let first = range.first; first <= range.last; first += DEFAULT_PAD_SIZE) {
    const last = Math.min(first + DEFAULT_PAD_SIZE - 1, range.last);
    pads.push({ first, last, count: last - first + 1 });
  }
  return pads;
}

/** The pad (of any agent) whose receipt range overlaps the given range, or null. */
export function overlappingPad(pads: ReceiptPad[], first: number, last: number): ReceiptPad | null {
  return pads.find((pad) => pad.startNumber !== null && pad.startNumber <= last && pad.startNumber + pad.count - 1 >= first) ?? null;
}

/** Largest range one collection may cover (protects against a typing mistake such as 1-99999999). */
const MAX_RANGE = 1000;

/**
 * All receipt numbers an agent wrote in the receipt field of ONE collection.
 *   "243505"                    -> [243505]
 *   "CR-243505"                 -> [243505]
 *   "243501-243535"             -> 243501 ... 243535 (35 receipts)
 *   "243501/243535"             -> 243501 ... 243535 (35 receipts)
 *   "243501 to 243535" / "243501 እስከ 243535" -> the same range
 *   "243501, 243507, 243510-243512" -> 243501, 243507, 243510, 243511, 243512
 * A text with one number group but extra digits ("456705/2") uses the longest group (456705).
 */
export function receiptNumbersOf(text: string): number[] {
  const found = new Set<number>();
  for (const part of String(text ?? '').split(/[,;\n]+/)) {
    const range = part.match(/(\d+)\s*(?:[-\u2013\u2014/]|to|እስከ)\s*(\d+)/i);
    if (range) {
      const a = Number(range[1]);
      const b = Number(range[2]);
      if (Number.isSafeInteger(a) && Number.isSafeInteger(b) && b >= a && b - a < MAX_RANGE) {
        for (let n = a; n <= b; n++) found.add(n);
        continue;
      }
    }
    const groups = part.match(/\d+/g);
    if (!groups) continue;
    let best = groups[0];
    for (const group of groups) if (group.length >= best.length) best = group;
    const value = Number(best);
    if (Number.isSafeInteger(value)) found.add(value);
  }
  return Array.from(found).sort((x, y) => x - y);
}

/** The first receipt number of a text, or null (kept for older code). */
export function receiptNumberOf(text: string): number | null {
  return receiptNumbersOf(text)[0] ?? null;
}

/** [243536, 243537, 243538, 243560] -> "243536-243538, 243560" */
export function compactNumbers(numbers: number[]): string {
  const sorted = [...numbers].sort((a, b) => a - b);
  const parts: string[] = [];
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    parts.push(j > i ? `${sorted[i]}-${sorted[j]}` : String(sorted[i]));
    i = j + 1;
  }
  return parts.join(', ');
}

/** One collection of the agent and how many of his pad receipts it covers. */
export type UsedReceipt = {
  /** The text the agent wrote, e.g. "243501/243535". */
  receipt: string;
  /** First receipt number (of the pad) it covers. */
  number: number | null;
  /** How many receipt numbers this collection covers (35 for 243501/243535). */
  count: number;
  date: string;
  amount: number;
  /** true = one of its numbers was also entered in another collection (should not happen with a real pad). */
  duplicate: boolean;
};

export type PadStatus = {
  pad: ReceiptPad;
  given: number;
  used: number;
  remaining: number;
  /** The collections of the agent that use receipts of this pad (oldest first). */
  usedReceipts: UsedReceipt[];
  /** true = counted by receipt numbers inside the pad's range; false = counted by the agent's records since the pad was given. */
  byNumber: boolean;
  /** All receipt numbers of the pad that were not used (only when the first number is known). */
  unusedNumbers: number[];
  /** Unused numbers BEFORE the highest used number: the agent jumped over them (not used in order). */
  skippedNumbers: number[];
  /** Unused numbers AFTER the highest used number: simply not used yet. */
  pendingNumbers: number[];
};

/**
 * How many receipts of one pad were used.
 * A receipt is "used" when the agent saved a collection whose receipt text contains its number
 * (a range such as 243501/243535 uses all 35 receipts from 243501 to 243535).
 */
export function padStatus(pad: ReceiptPad, agentCollections: Collection[]): PadStatus {
  if (pad.startNumber !== null) {
    const first = pad.startNumber;
    const last = pad.startNumber + pad.count - 1;
    const counts = new Map<number, number>();
    const rows: { item: Collection; inside: number[] }[] = [];
    for (const item of agentCollections) {
      const inside = receiptNumbersOf(item.receipt).filter((n) => n >= first && n <= last);
      if (inside.length === 0) continue;
      rows.push({ item, inside });
      for (const n of inside) counts.set(n, (counts.get(n) ?? 0) + 1);
    }
    rows.sort((a, b) => a.item.date.localeCompare(b.item.date) || a.inside[0] - b.inside[0]);
    const usedReceipts: UsedReceipt[] = rows.map(({ item, inside }) => ({
      receipt: item.receipt,
      number: inside[0],
      count: inside.length,
      date: item.date,
      amount: item.amount,
      duplicate: inside.some((n) => (counts.get(n) ?? 0) > 1),
    }));
    const unused: number[] = [];
    for (let n = first; n <= last; n++) if (!counts.has(n)) unused.push(n);
    const highestUsed = counts.size > 0 ? Math.max(...Array.from(counts.keys())) : first - 1;
    const skipped = unused.filter((n) => n < highestUsed);
    const pending = unused.filter((n) => n > highestUsed);
    return {
      pad, given: pad.count, used: counts.size, remaining: pad.count - counts.size, usedReceipts, byNumber: true,
      unusedNumbers: unused, skippedNumbers: skipped, pendingNumbers: pending,
    };
  }

  const since = agentCollections
    .filter((item) => item.date >= pad.issuedDate && item.receipt.trim())
    .sort((a, b) => a.date.localeCompare(b.date));
  const counts = new Map<string, number>();
  for (const item of since) {
    const key = item.receipt.trim().toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const usedReceipts: UsedReceipt[] = since.map((item) => ({
    receipt: item.receipt,
    number: receiptNumberOf(item.receipt),
    count: 1,
    date: item.date,
    amount: item.amount,
    duplicate: (counts.get(item.receipt.trim().toLowerCase()) ?? 0) > 1,
  }));
  const used = Math.min(pad.count, counts.size);
  return { pad, given: pad.count, used, remaining: pad.count - used, usedReceipts, byNumber: false, unusedNumbers: [], skippedNumbers: [], pendingNumbers: [] };
}

export type AgentPadSummary = {
  agentId: string;
  given: number;
  used: number;
  remaining: number;
  pads: PadStatus[];
  /** Total number of skipped receipts over all his pads (see PadStatus.skippedNumbers). */
  skipped: number;
  /** Pads that still have at least one unused receipt (a pad in use counts as left; a finished pad does not). */
  padsLeft: number;
  /** Collections (since his first pad) with receipt numbers that are NOT inside any of his pads. */
  outside: UsedReceipt[];
};

/** Total per agent over all of his pads (newest pad first). */
export function summarizeAgent(agentId: string, pads: ReceiptPad[], collections: Collection[]): AgentPadSummary {
  const mine = collections.filter((item) => item.agentId === agentId);
  const statuses = pads
    .filter((pad) => pad.agentId === agentId)
    .sort((a, b) => b.issuedDate.localeCompare(a.issuedDate) || b.createdAt.localeCompare(a.createdAt))
    .map((pad) => padStatus(pad, mine));

  // Only pads with a known first number can tell which numbers do not belong to the agent.
  const numbered = statuses.filter((s) => s.byNumber);
  const firstIssued = statuses.map((s) => s.pad.issuedDate).sort()[0] ?? '';
  const inAnyPad = (n: number) => numbered.some((s) => n >= (s.pad.startNumber as number) && n <= (s.pad.startNumber as number) + s.pad.count - 1);
  const outside: UsedReceipt[] = [];
  if (numbered.length > 0 && numbered.length === statuses.length) {
    for (const item of mine) {
      if (item.date < firstIssued || !item.receipt.trim()) continue;
      const nums = receiptNumbersOf(item.receipt).filter((n) => !inAnyPad(n));
      if (nums.length > 0) outside.push({ receipt: item.receipt, number: nums[0], count: nums.length, date: item.date, amount: item.amount, duplicate: false });
    }
  }

  return {
    agentId,
    outside,
    skipped: statuses.reduce((sum, s) => sum + s.skippedNumbers.length, 0),
    padsLeft: statuses.filter((s) => s.remaining > 0).length,
    given: statuses.reduce((sum, s) => sum + s.given, 0),
    used: statuses.reduce((sum, s) => sum + s.used, 0),
    remaining: statuses.reduce((sum, s) => sum + s.remaining, 0),
    pads: statuses,
  };
}
