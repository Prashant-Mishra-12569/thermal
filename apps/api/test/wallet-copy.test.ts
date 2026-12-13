import {
  address,
  appendTransactionMessageInstructions,
  blockhash,
  compileTransaction,
  compressTransactionMessageUsingAddressLookupTables,
  createTransactionMessage,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  setTransactionMessageLifetimeUsingDurableNonce,
  type Address,
  type Transaction,
} from '@solana/kit';
import { describe, expect, it } from 'vitest';
import { checkWalletCopy, lookupTablesOf, MAX_PRIORITY_LAMPORTS } from '../src/services/wallet-copy.js';
import { budgetSteps, LIGHTHOUSE } from './helpers/jupiter.js';
import { createWallet } from './helpers/wallet.js';

const user = createWallet();
const me = address(user.address);
const ROUTER = address('JUP6LkbZbjS1jN9MHDJLaDTvVfa6ZzfF3EDoLbTjnK3');
const POOL = address(createWallet().address);
const VAULT = address(createWallet().address);
const MINT = address(createWallet().address);
const TABLE = address(createWallet().address);
const HASH = 'GfVcyD4kkTrj4bKc7WA9sZCin9JDbdT4Zkd3EittNR1W';
const tables = { [TABLE]: [POOL, VAULT, MINT] };
const READ = 0;
const WRITE = 1;
const SIGN_WRITE = 3;

type Step = { programAddress: Address; accounts?: { address: Address; role: number }[]; data?: Uint8Array };
const swap = (data = [7, 7, 7]): Step => ({
  programAddress: ROUTER,
  accounts: [
    { address: me, role: SIGN_WRITE },
    { address: POOL, role: WRITE },
    { address: VAULT, role: WRITE },
    { address: MINT, role: READ },
  ],
  data: new Uint8Array(data),
});
const check: Step = { programAddress: LIGHTHOUSE, accounts: [{ address: VAULT, role: READ }], data: new Uint8Array([1]) };

function build(steps: Step[], { useTables = true, payer = me, hash = HASH }: { useTables?: boolean; payer?: Address; hash?: string } = {}) {
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash({ blockhash: blockhash(hash), lastValidBlockHeight: 10n }, m),
    (m) => appendTransactionMessageInstructions(steps as any, m),
    (m) => (useTables ? compressTransactionMessageUsingAddressLookupTables(m, tables as any) : m),
  );
  return compileTransaction(message as any) as Transaction;
}

const issued = build([...budgetSteps(300_000, 500n), swap()]);
const verdict = (copy: Transaction) => checkWalletCopy(user.address, issued, copy, tables as any);

describe('checkWalletCopy', () => {
  it('reads the lookup tables of a buy', () => {
    expect(lookupTablesOf(issued)).toEqual([TABLE]);
  });

  it('accepts our buy with a Lighthouse check and a new fee, with or without the lookup tables', () => {
    for (const useTables of [true, false]) {
      const copy = build([...budgetSteps(400_000, 1_000n), swap(), check], { useTables });
      expect(verdict(copy)).toEqual({ ok: true, blockhash: HASH, sameBlockhash: true, added: [LIGHTHOUSE], priorityLamports: 400n });
    }
    // Checks before the buy, and no fee steps at all.
    expect(verdict(build([check, swap()])).ok).toBe(true);
  });

  it('accepts a newer blockhash and says so', () => {
    const copy = build([swap(), check], { hash: '4sGjMW1sUnHzSxGspuhpqLDx6wiyjNtZAMdL4VZHirAn' });
    expect(verdict(copy)).toMatchObject({ ok: true, sameBlockhash: false });
  });

  it('accepts an account marked writable by another step, but no new signer', () => {
    const writes: Step = { programAddress: LIGHTHOUSE, accounts: [{ address: MINT, role: WRITE }] };
    expect(verdict(build([swap(), writes])).ok).toBe(true);
    const other = address(createWallet().address);
    const signer = { ...swap(), accounts: [...swap().accounts!.slice(0, 3), { address: other, role: 2 }] };
    expect(verdict(build([signer]))).toMatchObject({ ok: false, why: 'other signers' });
  });

  it('refuses a changed, missing or extra step', () => {
    const other = address(createWallet().address);
    const cases: [Step[], string][] = [
      [[swap([1, 2, 3])], 'a step of the buy is missing or changed'],
      [[check], 'a step of the buy is missing or changed'],
      [[{ ...swap(), accounts: swap().accounts!.map((a, i) => (i === 2 ? { ...a, address: other } : a)) }], 'a step of the buy is missing or changed'],
      [[{ ...swap(), accounts: swap().accounts!.map((a, i) => (i === 1 ? { ...a, role: READ } : a)) }], 'a step of the buy is missing or changed'],
      [[swap(), swap()], 'an unknown step was added'],
      [[swap(), { programAddress: address('11111111111111111111111111111111'), accounts: [{ address: me, role: SIGN_WRITE }, { address: other, role: WRITE }], data: new Uint8Array([2, 0, 0, 0, 9]) }], 'an unknown step was added'],
    ];
    for (const [steps, why] of cases) expect(verdict(build(steps))).toMatchObject({ ok: false, why });
  });

  it('refuses a fee over the limit', () => {
    // 1,400,000 units at 4,000,000 micro-lamports is 5.6 million lamports.
    expect(verdict(build([...budgetSteps(1_400_000, 4_000_000n), swap()]))).toMatchObject({ ok: false, why: 'network fee too high' });
    const atLimit = (MAX_PRIORITY_LAMPORTS * 1_000_000n) / 1_000_000n;
    expect(verdict(build([...budgetSteps(1_000_000, atLimit), swap()])).ok).toBe(true);
  });

  it('refuses another fee payer, other signers and a durable nonce', () => {
    const payer = address(createWallet().address);
    expect(verdict(build([swap()], { payer }))).toMatchObject({ ok: false, why: 'other signers' });
    const nonce = pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayer(me, m),
      (m) =>
        setTransactionMessageLifetimeUsingDurableNonce(
          { nonce: HASH as any, nonceAccountAddress: address(createWallet().address), nonceAuthorityAddress: me },
          m,
        ),
      (m) => appendTransactionMessageInstructions([swap()] as any, m),
    );
    expect(verdict(compileTransaction(nonce as any) as Transaction)).toMatchObject({ ok: false, why: 'no recent blockhash' });
  });

  it('refuses a copy it cannot read the tables of', () => {
    const copy = build([swap(), check]);
    expect(checkWalletCopy(user.address, issued, copy, {})).toMatchObject({ ok: false, why: 'unreadable' });
  });
});
