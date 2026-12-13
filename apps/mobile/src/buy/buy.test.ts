import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/src/api/errors'
import type { ExecuteResult, Order } from '@/src/api/schemas'
import { copy } from '@/src/copy/strings'
import type { UnsureBuy } from '@/src/state/app-store'
import { WalletError, type WalletErrorCode } from '@/src/wallet/types'
import { createBuyer, isExpired, type BuyerDeps, type BuyRequest, type BuyStep } from './buy'
import { MAKER, ME, MINT, order, sign, SIGNATURE, unsignedTransaction } from './fixtures'

const NOW = 1_800_000_000_000
const PICK = { payWith: 'SOL', outputMint: MINT, usd: 10 } as const
const SUCCESS: ExecuteResult = { status: 'success', signature: SIGNATURE, outAmount: '11.87', problem: null }
const apiError = (code: string) => new ApiError(code, { status: code === 'NETWORK' || code === 'TIMEOUT' ? 0 : 400 })

function setup() {
  const log: string[] = []
  const steps: BuyStep[] = []
  const memory = { unsure: null as UnsureBuy | null }
  const signTransaction = vi.fn<BuyerDeps['wallet']['signTransaction']>(async (_address, transaction) => {
    log.push('sign')
    return sign(transaction)
  })
  const execute = vi.fn<BuyerDeps['api']['swap']['execute']>(async () => {
    log.push('send')
    return SUCCESS
  })
  const signAndSendTransaction = vi.fn<BuyerDeps['wallet']['signAndSendTransaction']>(async () => {
    log.push('wallet sends')
    return SIGNATURE
  })
  const sent = vi.fn<BuyerDeps['api']['swap']['sent']>(async () => {
    log.push('ask')
    return { ...SUCCESS, outAmount: null }
  })
  const waitForForeground = vi.fn(async () => {
    log.push('front')
    return true
  })
  const buyer = createBuyer({
    wallet: { signTransaction, signAndSendTransaction },
    api: { swap: { execute, sent } },
    waitForForeground,
    unsure: { get: () => memory.unsure, set: (buy) => void (memory.unsure = buy) },
  })
  const buy = (over: Partial<Order> = {}, request: Partial<BuyRequest> = {}) =>
    buyer.buy({
      quote: { order: order(over), at: Date.now() },
      pick: PICK,
      symbol: 'JTO',
      address: ME,
      onStep: (step) => steps.push(step),
      ...request,
    })
  return { buy, signTransaction, execute, signAndSendTransaction, sent, waitForForeground, memory, steps, log }
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW })
})
afterEach(() => {
  vi.useRealTimers()
})

/** Lets the pauses between resends pass. */
async function finish<T>(promise: Promise<T>): Promise<T> {
  await vi.advanceTimersByTimeAsync(5000)
  return promise
}

describe('a normal buy', () => {
  it('signs the order on screen, waits until we are in front, sends it once and reports the proof', async () => {
    const { buy, signTransaction, execute, steps, log, memory } = setup()
    expect(await buy()).toEqual({ status: 'success', signature: SIGNATURE, outAmount: '11.87' })
    expect(log).toEqual(['sign', 'front', 'send'])
    expect(steps).toEqual(['signing', 'sending'])
    const unsigned = new Uint8Array(Buffer.from(unsignedTransaction(), 'base64'))
    expect(signTransaction).toHaveBeenCalledExactlyOnceWith(ME, unsigned)
    expect(execute).toHaveBeenCalledExactlyOnceWith({
      requestId: 'order-1',
      signedTransaction: Buffer.from(sign(unsigned)).toString('base64'),
    })
    expect(memory.unsure).toBeNull()
  })

  it('is remembered before it is sent, so closing the app cannot hide it', async () => {
    const { buy, execute, memory } = setup()
    execute.mockImplementationOnce(async () => {
      expect(memory.unsure).toEqual({ address: ME, mint: MINT, symbol: 'JTO', usd: 10, signature: SIGNATURE, at: NOW })
      return SUCCESS
    })
    expect((await buy()).status).toBe('success')
    expect(execute).toHaveBeenCalledOnce()
  })

  it('allows the next buy with a new order', async () => {
    const { buy, execute } = setup()
    await buy()
    expect((await buy({ requestId: 'order-2' })).status).toBe('success')
    expect(execute).toHaveBeenCalledTimes(2)
  })
})

describe('never buys twice', () => {
  it('ignores a double tap, also with another order', async () => {
    const { buy, signTransaction, execute } = setup()
    const [first, second, third] = await Promise.all([buy(), buy(), buy({ requestId: 'order-2' })])
    expect(first.status).toBe('success')
    expect(second).toMatchObject({ status: 'stopped', reason: 'busy' })
    expect(third).toMatchObject({ status: 'stopped', reason: 'busy' })
    expect(signTransaction).toHaveBeenCalledOnce()
    expect(execute).toHaveBeenCalledOnce()
  })

  it('never uses the same order again', async () => {
    const { buy, signTransaction } = setup()
    await buy()
    expect(await buy()).toMatchObject({ status: 'stopped', reason: 'expired' })
    expect(signTransaction).toHaveBeenCalledOnce()
  })

  it('refuses a new buy while an old one is not confirmed', async () => {
    const { buy, execute, signTransaction, memory } = setup()
    execute.mockResolvedValueOnce({ status: 'unknown', signature: null, outAmount: null, problem: null })
    expect((await buy()).status).toBe('unknown')
    expect(await buy({ requestId: 'order-2' })).toMatchObject({ status: 'stopped', reason: 'unsure' })
    expect(signTransaction).toHaveBeenCalledOnce()
    memory.unsure = null
    expect((await buy({ requestId: 'order-3' })).status).toBe('success')
  })
})

describe('only the order the user looked at', () => {
  it.each<[string, Partial<Order>]>([
    ['another token', { out: { mint: MAKER, amount: '1' } }],
    ['another way to pay', { in: { mint: MINT, symbol: 'SOL', amount: '1', usd: 10 } }],
    ['another amount', { in: { ...order().in, usd: 100 } }],
  ])('refuses %s', async (_case, over) => {
    const { buy, signTransaction } = setup()
    expect(await buy(over)).toMatchObject({ status: 'stopped', reason: 'mismatch' })
    expect(signTransaction).not.toHaveBeenCalled()
  })

  it('refuses more than the cap', async () => {
    const { buy, signTransaction } = setup()
    const over = { in: { ...order().in, usd: 150 } }
    expect(await buy(over, { pick: { ...PICK, usd: 150 } })).toMatchObject({ status: 'stopped', reason: 'mismatch' })
    expect(signTransaction).not.toHaveBeenCalled()
  })

  it("shows the server's problem and does not open the wallet", async () => {
    const { buy, signTransaction } = setup()
    const problem = { code: 'NOT_ENOUGH_FUNDS', message: 'You need about 0.004 SOL more for this buy.' }
    for (const transaction of [null, unsignedTransaction()]) {
      expect(await buy({ problem, transaction })).toMatchObject({ status: 'stopped', message: problem.message })
    }
    expect(await buy({ transaction: null })).toMatchObject({ status: 'stopped', message: copy.buy.noQuote })
    expect(signTransaction).not.toHaveBeenCalled()
  })
})

describe('an expired quote', () => {
  it('does not open the wallet', async () => {
    const { buy, signTransaction } = setup()
    const result = await buy({}, { quote: { order: order(), at: NOW - 50_000 } })
    expect(result).toMatchObject({ status: 'stopped', reason: 'expired' })
    expect(signTransaction).not.toHaveBeenCalled()
  })

  it('is not sent when it ran out while the wallet was open', async () => {
    const { buy, signTransaction, execute, memory } = setup()
    signTransaction.mockImplementationOnce(async (_address, transaction) => {
      vi.setSystemTime(NOW + 31_000)
      return sign(transaction)
    })
    const result = await buy({ expiresAt: NOW / 1000 + 30 })
    expect(result).toMatchObject({ status: 'stopped', reason: 'expired' })
    expect(execute).not.toHaveBeenCalled()
    expect(memory.unsure).toBeNull()
  })

  it('counts by age, and by the server time unless the phone clock is fast', () => {
    const quote = (expiresAt: number | null) => ({ order: order({ expiresAt }), at: NOW })
    const sec = NOW / 1000
    expect(isExpired(quote(null), NOW + 49_000)).toBe(false)
    expect(isExpired(quote(null), NOW + 50_000)).toBe(true)
    expect(isExpired(quote(sec + 20), NOW + 19_000)).toBe(false)
    expect(isExpired(quote(sec + 20), NOW + 20_000)).toBe(true)
    expect(isExpired(quote(sec - 300), NOW + 1000)).toBe(false)
    expect(isExpired(quote(null), NOW - 1)).toBe(true)
  })
})

describe('when the wallet does not sign', () => {
  it.each<[WalletErrorCode, string, string]>([
    ['cancelled', 'cancelled', copy.buy.cancelled],
    ['not-authorized', 'reconnect', copy.buy.reconnect],
    ['wrong-account', 'wrong-account', copy.buy.wrongAccount],
    ['no-wallet', 'no-wallet', copy.signIn.noWallet],
    ['unsupported', 'wallet', copy.buy.unsupported],
    ['session-closed', 'wallet', copy.buy.nothingSent(copy.buy.sessionClosed)],
    ['no-response', 'wallet', copy.buy.nothingSent(copy.buy.noResponse)],
    ['failed', 'wallet', copy.buy.nothingSent(copy.buy.walletProblem)],
  ])('%s: explains, sends nothing and does not ask again', async (code, reason, message) => {
    const { buy, signTransaction, execute, memory } = setup()
    signTransaction.mockRejectedValueOnce(new WalletError(code))
    expect(await finish(buy())).toEqual({ status: 'stopped', reason, message })
    expect(signTransaction).toHaveBeenCalledOnce()
    expect(execute).not.toHaveBeenCalled()
    expect(memory.unsure).toBeNull()
  })

  it.each<[string, (transaction: Uint8Array) => Uint8Array]>([
    ['without a signature', (transaction) => transaction],
    ['as something unreadable', () => new Uint8Array([1, 2, 3])],
  ])('treats a transaction returned %s as not signed', async (_case, reply) => {
    const { buy, signTransaction, execute } = setup()
    signTransaction.mockImplementationOnce(async (_address, transaction) => reply(transaction))
    expect(await buy()).toMatchObject({ status: 'stopped', reason: 'wallet' })
    expect(execute).not.toHaveBeenCalled()
  })

  it('works again afterwards', async () => {
    const { buy, signTransaction } = setup()
    signTransaction.mockRejectedValueOnce(new WalletError('cancelled'))
    await buy()
    expect((await buy({ requestId: 'order-2' })).status).toBe('success')
  })
})

describe('coming back from the wallet', () => {
  it('sends nothing until our app is in front, because Android blocks the network before that', async () => {
    const { buy, waitForForeground, execute } = setup()
    let comeBack: (inFront: boolean) => void = () => undefined
    waitForForeground.mockReturnValueOnce(new Promise((resolve) => (comeBack = resolve)))
    const result = buy()
    await vi.advanceTimersByTimeAsync(1000)
    expect(execute).not.toHaveBeenCalled()
    comeBack(true)
    expect((await result).status).toBe('success')
  })

  it('says what happened to the signed buy when they did not come back in time', async () => {
    const { buy, waitForForeground, execute, memory } = setup()
    waitForForeground.mockResolvedValueOnce(false)
    expect(await buy()).toEqual({ status: 'stopped', reason: 'away', message: copy.buy.away })
    expect(execute).not.toHaveBeenCalled()
    expect(memory.unsure).toBeNull()
  })
})

describe('after signing', () => {
  it('reports a failed buy, with its transaction', async () => {
    const { buy, execute, memory } = setup()
    const problem = { code: 'SWAP_FAILED', message: "The buy didn't go through." }
    execute.mockResolvedValueOnce({ status: 'failed', signature: SIGNATURE, outAmount: null, problem })
    expect(await buy()).toEqual({ status: 'failed', signature: SIGNATURE, message: problem.message })
    expect(memory.unsure).toBeNull()
  })

  it('never calls it a success without a transaction to show', async () => {
    const { buy, execute, memory } = setup()
    // A market maker signs first here, so we can't know the id either.
    const transaction = unsignedTransaction(MAKER)
    execute.mockResolvedValueOnce({ ...SUCCESS, signature: null })
    expect(await buy({ transaction })).toEqual({ status: 'unknown', signature: null })
    expect(memory.unsure).toMatchObject({ signature: null })
  })

  it.each(['BAD_RESPONSE', 'ORDER_NOT_FOUND', 'CONFLICT', 'NEW_CODE'])(
    '%s is not proof of anything: unknown, not sent again, and remembered with its transaction',
    async (code) => {
      const { buy, execute, memory } = setup()
      execute.mockRejectedValue(apiError(code))
      expect(await finish(buy())).toEqual({ status: 'unknown', signature: SIGNATURE })
      expect(execute).toHaveBeenCalledOnce()
      expect(memory.unsure).toMatchObject({ signature: SIGNATURE, mint: MINT })
    },
  )

  it.each([
    ['UNAUTHORIZED', 'server'],
    ['RATE_LIMITED', 'server'],
    ['TRANSACTION_CHANGED', 'wallet'],
    ['BAD_SIGNATURE', 'server'],
    ['ORDER_EXPIRED', 'expired'],
  ])('%s was turned down before sending, so it is safe to say so', async (code, reason) => {
    const { buy, execute, memory } = setup()
    execute.mockRejectedValue(apiError(code))
    const result = await finish(buy())
    expect(result).toMatchObject({ status: 'stopped', reason, message: expect.stringContaining('Nothing was sent.') })
    expect(execute).toHaveBeenCalledOnce()
    expect(memory.unsure).toBeNull()
  })
})

describe('when the network fails after signing', () => {
  it('sends the very same order again, without another signature', async () => {
    const { buy, execute, signTransaction, memory } = setup()
    execute.mockRejectedValueOnce(apiError('NETWORK')).mockRejectedValueOnce(apiError('NETWORK'))
    const result = buy()
    await vi.advanceTimersByTimeAsync(499)
    expect(execute).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(execute).toHaveBeenCalledTimes(2)
    expect(await finish(result)).toEqual({ status: 'success', signature: SIGNATURE, outAmount: '11.87' })
    const bodies = execute.mock.calls.map(([body]) => body)
    expect(bodies).toEqual([bodies[0], bodies[0], bodies[0]])
    expect(signTransaction).toHaveBeenCalledOnce()
    expect(memory.unsure).toBeNull()
  })

  it('is unknown when the network stays away, and blocks a new buy', async () => {
    const { buy, execute, signTransaction, memory } = setup()
    execute.mockRejectedValue(apiError('NETWORK'))
    expect(await finish(buy())).toEqual({ status: 'unknown', signature: SIGNATURE })
    expect(execute).toHaveBeenCalledTimes(3)
    expect(signTransaction).toHaveBeenCalledOnce()
    // The wait before a new buy starts after the last try.
    expect(memory.unsure).toMatchObject({ signature: SIGNATURE, at: NOW + 2000 })
    expect(await buy({ requestId: 'order-2' })).toMatchObject({ reason: 'unsure' })
  })

  it('asks again after a timeout or a server that is down, but not for longer than a minute', async () => {
    const { buy, execute } = setup()
    execute.mockRejectedValueOnce(new ApiError('SERVICE_UNAVAILABLE', { status: 503 }))
    expect((await finish(buy())).status).toBe('success')
    expect(execute).toHaveBeenCalledTimes(2)

    execute.mockClear()
    execute.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 45_000))
      throw apiError('TIMEOUT')
    })
    const result = buy({ requestId: 'order-2' })
    await vi.advanceTimersByTimeAsync(200_000)
    expect((await result).status).toBe('unknown')
    expect(execute).toHaveBeenCalledTimes(2)
  })

  it('believes the server when it says the order was never sent', async () => {
    const { buy, execute, memory } = setup()
    execute.mockRejectedValueOnce(apiError('NETWORK')).mockRejectedValue(apiError('ORDER_EXPIRED'))
    expect(await finish(buy())).toMatchObject({ status: 'stopped', reason: 'expired' })
    expect(memory.unsure).toBeNull()
  })

  it.each(['CONFLICT', 'UNAUTHORIZED', 'RATE_LIMITED', 'ORDER_NOT_FOUND'])(
    '%s on a resend is unknown, because the first try may have arrived',
    async (code) => {
      const { buy, execute, memory } = setup()
      execute.mockRejectedValueOnce(apiError('NETWORK')).mockRejectedValue(apiError(code))
      expect(await finish(buy())).toEqual({ status: 'unknown', signature: SIGNATURE })
      expect(execute).toHaveBeenCalledTimes(2)
      expect(memory.unsure).not.toBeNull()
    },
  )

  it('believes the stored result of the first try', async () => {
    const { buy, execute } = setup()
    execute
      .mockRejectedValueOnce(apiError('NETWORK'))
      .mockResolvedValueOnce({ status: 'failed', signature: null, outAmount: null, problem: null })
    expect(await finish(buy())).toEqual({ status: 'failed', signature: SIGNATURE, message: copy.buy.failed })
  })

  it('does not send again while the user is in another app', async () => {
    const { buy, execute, waitForForeground } = setup()
    execute.mockRejectedValue(apiError('NETWORK'))
    waitForForeground.mockResolvedValueOnce(true).mockResolvedValue(false)
    expect(await finish(buy())).toEqual({ status: 'unknown', signature: SIGNATURE })
    expect(execute).toHaveBeenCalledOnce()
  })
})

describe('when the wallet sends the buy itself', () => {
  const walletOrder = { send: 'wallet' } as const

  it('lets the wallet sign and send it, then asks the server how it went', async () => {
    const { buy, signTransaction, execute, signAndSendTransaction, sent, steps, log, memory } = setup()
    expect(await buy(walletOrder)).toEqual({ status: 'success', signature: SIGNATURE, outAmount: null })
    expect(log).toEqual(['wallet sends', 'front', 'ask'])
    expect(steps).toEqual(['signing', 'sending'])
    const unsigned = new Uint8Array(Buffer.from(unsignedTransaction(), 'base64'))
    expect(signAndSendTransaction).toHaveBeenCalledExactlyOnceWith(ME, unsigned)
    expect(sent).toHaveBeenCalledExactlyOnceWith({ requestId: 'order-1', signature: SIGNATURE })
    expect(signTransaction).not.toHaveBeenCalled()
    expect(execute).not.toHaveBeenCalled()
    expect(memory.unsure).toBeNull()
  })

  it('is remembered before the wallet opens, because the wallet may send it right away', async () => {
    const { buy, signAndSendTransaction, memory } = setup()
    signAndSendTransaction.mockImplementationOnce(async () => {
      expect(memory.unsure).toMatchObject({ address: ME, mint: MINT, usd: 10, signature: null })
      return SIGNATURE
    })
    await buy(walletOrder)
    expect(signAndSendTransaction).toHaveBeenCalledOnce()
  })

  it('says nothing was sent only when the wallet surely sent nothing', async () => {
    const { buy, signAndSendTransaction, memory } = setup()
    signAndSendTransaction.mockRejectedValueOnce(new WalletError('cancelled'))
    expect(await buy(walletOrder)).toMatchObject({ status: 'stopped', reason: 'cancelled' })
    expect(memory.unsure).toBeNull()

    for (const code of ['session-closed', 'failed'] as const) {
      signAndSendTransaction.mockRejectedValueOnce(new WalletError(code))
      expect(await buy({ ...walletOrder, requestId: `order-${code}` })).toEqual({ status: 'unknown', signature: null })
      expect(memory.unsure).toMatchObject({ signature: null })
      memory.unsure = null
    }
  })

  it('reports a failed buy and keeps asking while it is pending, a few times', async () => {
    const { buy, sent, memory } = setup()
    const failed: ExecuteResult = {
      status: 'failed',
      signature: SIGNATURE,
      outAmount: null,
      problem: { code: 'SWAP_FAILED', message: 'Nope.' },
    }
    sent.mockResolvedValueOnce(failed)
    expect(await buy(walletOrder)).toEqual({ status: 'failed', signature: SIGNATURE, message: 'Nope.' })
    expect(memory.unsure).toBeNull()

    sent.mockReset()
    sent.mockResolvedValue({ status: 'unknown', signature: SIGNATURE, outAmount: null, problem: null })
    expect(await buy({ ...walletOrder, requestId: 'order-2' })).toEqual({ status: 'unknown', signature: SIGNATURE })
    expect(sent).toHaveBeenCalledTimes(3)
    expect(memory.unsure).toMatchObject({ signature: SIGNATURE })
  })

  it('never says nothing was sent once the wallet sent it', async () => {
    const { buy, sent, waitForForeground, memory } = setup()
    sent.mockRejectedValueOnce(apiError('ORDER_NOT_FOUND'))
    expect(await buy(walletOrder)).toEqual({ status: 'unknown', signature: SIGNATURE })
    expect(memory.unsure).toMatchObject({ signature: SIGNATURE })

    memory.unsure = null
    waitForForeground.mockResolvedValueOnce(false)
    expect(await buy({ ...walletOrder, requestId: 'order-2' })).toEqual({ status: 'unknown', signature: SIGNATURE })
    expect(memory.unsure).toMatchObject({ signature: SIGNATURE })
  })

  it('asks again when the connection drops', async () => {
    const { buy, sent } = setup()
    sent.mockRejectedValueOnce(apiError('NETWORK'))
    expect(await finish(buy(walletOrder))).toMatchObject({ status: 'success' })
    expect(sent).toHaveBeenCalledTimes(2)
  })
})
