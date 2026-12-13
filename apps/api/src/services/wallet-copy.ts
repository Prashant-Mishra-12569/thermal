import {
  decompileTransactionMessage,
  getCompiledTransactionMessageDecoder,
  type AddressesByLookupTableAddress,
  type Transaction,
} from '@solana/kit';

/** Sets the price and the size of the network fee. Wallets often raise it so the buy lands. */
export const COMPUTE_BUDGET_PROGRAM = 'ComputeBudget111111111111111111111111111111';
/**
 * Lighthouse checks: Phantom adds them so a buy fails when it would take more than the user saw. They only
 * read, so they can never move funds. https://docs.phantom.com/developer-powertools/lighthouse
 */
export const LIGHTHOUSE_PROGRAM = 'L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95';
/** The most a wallet's own network fee may be: 0.005 SOL. Wallets add far less. */
export const MAX_PRIORITY_LAMPORTS = 5_000_000n;
const SET_COMPUTE_UNIT_LIMIT = 2;
const SET_COMPUTE_UNIT_PRICE = 3;
const DEFAULT_UNITS_PER_INSTRUCTION = 200_000n;
const MAX_UNITS = 1_400_000n;
const WRITABLE = 1;
const SIGNER = 2;

type Decompiled = ReturnType<typeof decompileTransactionMessage>;
type Instruction = Decompiled['instructions'][number];

export type WalletCopy =
  | { ok: true; blockhash: string; sameBlockhash: boolean; added: string[]; priorityLamports: bigint }
  | { ok: false; why: string; added: string[] };

const compiled = (tx: Transaction) => getCompiledTransactionMessageDecoder().decode(tx.messageBytes);

/** The lookup tables a transaction reads its accounts from. */
export function lookupTablesOf(tx: Transaction): string[] {
  const message = compiled(tx) as { addressTableLookups?: readonly { lookupTableAddress: string }[] };
  return (message.addressTableLookups ?? []).map((l) => l.lookupTableAddress);
}

const bytesEqual = (a: Uint8Array | undefined, b: Uint8Array | undefined) =>
  Buffer.from(a ?? new Uint8Array()).equals(Buffer.from(b ?? new Uint8Array()));

/**
 * The same step: same program, same data and the same accounts in the same order. A wallet may mark an
 * account writable when another step writes it, which only locks it; it may not add or drop a signer.
 */
function sameStep(issued: Instruction, copy: Instruction): boolean {
  if (issued.programAddress !== copy.programAddress) return false;
  if (!bytesEqual(issued.data as Uint8Array | undefined, copy.data as Uint8Array | undefined)) return false;
  const a = issued.accounts ?? [];
  const b = copy.accounts ?? [];
  if (a.length !== b.length) return false;
  return a.every((meta, i) => {
    const other = b[i]!;
    if (meta.address !== other.address) return false;
    if ((meta.role & SIGNER) !== (other.role & SIGNER)) return false;
    return (other.role & WRITABLE) >= (meta.role & WRITABLE);
  });
}

const readU = (data: Uint8Array, bytes: number) => {
  let value = 0n;
  for (let i = bytes; i >= 1; i--) value = (value << 8n) + BigInt(data[i] ?? 0);
  return value;
};

/** What the wallet's compute budget steps make the user pay on top of the base fee, in lamports. */
function priorityLamports(steps: readonly Instruction[], otherSteps: number): bigint {
  let price = 0n;
  let units: bigint | null = null;
  for (const step of steps) {
    const data = (step.data ?? new Uint8Array()) as Uint8Array;
    if (data[0] === SET_COMPUTE_UNIT_PRICE && data.length >= 9) price = readU(data, 8);
    if (data[0] === SET_COMPUTE_UNIT_LIMIT && data.length >= 5) units = readU(data, 4);
  }
  const limit = units ?? DEFAULT_UNITS_PER_INSTRUCTION * BigInt(otherSteps);
  const capped = limit > MAX_UNITS ? MAX_UNITS : limit;
  return (price * capped + 999_999n) / 1_000_000n;
}

/**
 * Some wallets, Phantom among them, add their own safety checks and a network fee to a buy before signing it,
 * so it comes back changed. That copy is fine to send only when it is still exactly our buy: the same steps in
 * the same order with the same accounts and data, the same wallet paying, nothing signed by anyone else, and
 * nothing added but Lighthouse checks and a fee within limits. Anything else is refused.
 */
export function checkWalletCopy(
  wallet: string,
  issued: Transaction,
  copy: Transaction,
  tables: AddressesByLookupTableAddress,
): WalletCopy {
  const signers = (tx: Transaction) => Object.keys(tx.signatures);
  const fail = (why: string, added: string[] = []): WalletCopy => ({ ok: false, why, added });
  if (signers(issued).join() !== wallet || signers(copy).join() !== wallet) return fail('other signers');

  let ours: Decompiled;
  let theirs: Decompiled;
  try {
    ours = decompileTransactionMessage(compiled(issued), { addressesByLookupTableAddress: tables });
    theirs = decompileTransactionMessage(compiled(copy), { addressesByLookupTableAddress: tables });
  } catch {
    return fail('unreadable');
  }
  if (ours.feePayer.address !== wallet || theirs.feePayer.address !== wallet) return fail('fee payer');
  const lifetime = theirs.lifetimeConstraint as { blockhash?: string; nonce?: string };
  const ourLifetime = ours.lifetimeConstraint as { blockhash?: string };
  // A durable nonce would let the buy run much later, at another price.
  if (!lifetime.blockhash || lifetime.nonce !== undefined) return fail('no recent blockhash');

  const isBudget = (s: Instruction) => s.programAddress === COMPUTE_BUDGET_PROGRAM;
  const ourSteps = ours.instructions.filter((s) => !isBudget(s));
  const theirSteps = theirs.instructions.filter((s) => !isBudget(s));
  const added: string[] = [];
  let next = 0;
  for (const step of theirSteps) {
    const ourStep = ourSteps[next];
    if (ourStep && sameStep(ourStep, step)) {
      next++;
    } else {
      added.push(step.programAddress);
    }
  }
  if (next !== ourSteps.length) return fail('a step of the buy is missing or changed', added);
  if (added.some((program) => program !== LIGHTHOUSE_PROGRAM)) return fail('an unknown step was added', added);

  const fee = priorityLamports(theirs.instructions.filter(isBudget), theirSteps.length);
  if (fee > MAX_PRIORITY_LAMPORTS) return fail('network fee too high', added);
  return {
    ok: true,
    blockhash: lifetime.blockhash,
    sameBlockhash: lifetime.blockhash === ourLifetime.blockhash,
    added,
    priorityLamports: fee,
  };
}
