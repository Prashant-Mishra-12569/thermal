import { getBase58Decoder } from '@solana/kit'
import { SeekerConnectError, type SeekerConnectErrorCode } from '@solana-mobile/seeker-connect-react-native'
import { describe, expect, it, vi } from 'vitest'
import { createSeekerWallet, toWalletError, type SeekerClient } from './seeker-wallet'

const identity = { name: 'Thermal', uri: 'https://thermal-app.pages.dev' }
const authorization = (chain = 'solana:mainnet') => ({
  accounts: [{ address: 'ADDR', publicKey: new Uint8Array(32) }],
  authToken: 't',
  chain,
  capabilities: { supportedTransactionVersions: [], features: [], supportsSignAndSendTransactions: true },
})

function setup() {
  const client = {
    configure: vi.fn<SeekerClient['configure']>(async () => undefined),
    connect: vi.fn<SeekerClient['connect']>(async () => authorization()),
    disconnect: vi.fn<SeekerClient['disconnect']>(async () => undefined),
    restore: vi.fn<SeekerClient['restore']>(async () => null),
    signIn: vi.fn<SeekerClient['signIn']>(),
    signMessages: vi.fn<SeekerClient['signMessages']>(async (_addresses, [message]) => [message!]),
    signTransactions: vi.fn<SeekerClient['signTransactions']>(async ([transaction]) => [transaction!]),
    signAndSendTransactions: vi.fn<SeekerClient['signAndSendTransactions']>(async () => [new Uint8Array(64).fill(9)]),
    walletAvailability: vi.fn<SeekerClient['walletAvailability']>(async () => 'other'),
  }
  return { client, wallet: createSeekerWallet(client, { identity }) }
}

describe('createSeekerWallet', () => {
  it('connects on mainnet with our identity', async () => {
    const { client, wallet } = setup()
    expect(await wallet.connect()).toEqual({ address: 'ADDR' })
    expect(client.configure).toHaveBeenCalledWith({ chain: 'solana:mainnet', identity })
  })

  it('restores only a connection for the same chain, without opening a wallet', async () => {
    const { client, wallet } = setup()
    expect(await wallet.restore()).toBeNull()
    client.restore.mockResolvedValue(authorization('solana:devnet'))
    expect(await wallet.restore()).toBeNull()
    client.restore.mockResolvedValue(authorization())
    expect(await wallet.restore()).toEqual({ address: 'ADDR' })
    expect(client.connect).not.toHaveBeenCalled()
  })

  it('reports a missing wallet before trying to open one', async () => {
    const { client, wallet } = setup()
    client.walletAvailability.mockResolvedValue('none')
    await expect(wallet.connect()).rejects.toMatchObject({ name: 'WalletError', code: 'no-wallet' })
    expect(client.connect).not.toHaveBeenCalled()
  })

  it('signs one message with the given address', async () => {
    const { client, wallet } = setup()
    const message = new Uint8Array([1, 2])
    expect(await wallet.signMessage('ADDR', message)).toBe(message)
    expect(client.signMessages).toHaveBeenCalledWith(['ADDR'], [message])
  })

  describe('signing a transaction', () => {
    const transaction = new Uint8Array([7])
    const refusal = new SeekerConnectError('authorization-declined', '')

    it('uses the saved connection', async () => {
      const { client, wallet } = setup()
      client.restore.mockResolvedValue(authorization())
      expect(await wallet.signTransaction('ADDR', transaction)).toBe(transaction)
      expect(client.signTransactions).toHaveBeenCalledExactlyOnceWith([transaction])
      expect(client.disconnect).not.toHaveBeenCalled()
    })

    it('reports a refused connection once, then asks to connect from then on', async () => {
      const { client, wallet } = setup()
      client.restore.mockResolvedValue(authorization())
      client.signTransactions.mockRejectedValueOnce(refusal)
      await expect(wallet.signTransaction('ADDR', transaction)).rejects.toMatchObject({ code: 'not-authorized' })
      expect(client.signTransactions).toHaveBeenCalledOnce()
      expect(client.disconnect).toHaveBeenCalledOnce()

      // The wallet gave us a new connection, but it would refuse that one too.
      await wallet.signTransaction('ADDR', transaction)
      expect(client.disconnect).toHaveBeenCalledTimes(2)
      expect(client.disconnect.mock.invocationCallOrder[1]).toBeLessThan(
        client.signTransactions.mock.invocationCallOrder[1]!,
      )
    })

    it('treats a no to a fresh connection as the user changing their mind', async () => {
      const { client, wallet } = setup()
      client.signTransactions.mockRejectedValueOnce(refusal)
      await expect(wallet.signTransaction('ADDR', transaction)).rejects.toMatchObject({ code: 'cancelled' })
    })

    it('never signs with a saved connection for another account', async () => {
      const { client, wallet } = setup()
      client.restore.mockResolvedValueOnce(authorization()).mockResolvedValue(null)
      await wallet.signTransaction('SOMEONE', transaction)
      expect(client.disconnect.mock.invocationCallOrder[0]).toBeLessThan(
        client.signTransactions.mock.invocationCallOrder[0]!,
      )
    })

    it.each([
      ['the wallet signed', undefined],
      ['the wallet could not sign', new SeekerConnectError('request-declined', '')],
    ])('says so when the user picked another account and %s', async (_case, error) => {
      const { client, wallet } = setup()
      // Nothing saved at first, then the account the user picked.
      client.restore.mockResolvedValueOnce(null).mockResolvedValue(authorization())
      if (error) client.signTransactions.mockRejectedValueOnce(error)
      await expect(wallet.signTransaction('SOMEONE', transaction)).rejects.toMatchObject({ code: 'wrong-account' })
      expect(client.disconnect).toHaveBeenCalledOnce()
    })

    it('fails when the wallet returns nothing', async () => {
      const { client, wallet } = setup()
      client.signTransactions.mockResolvedValueOnce([])
      await expect(wallet.signTransaction('ADDR', transaction)).rejects.toMatchObject({ code: 'failed' })
    })
  })

  describe('signing and sending a transaction', () => {
    const transaction = new Uint8Array([7])

    it('lets the wallet send it with the saved connection, and returns the transaction id', async () => {
      const { client, wallet } = setup()
      client.restore.mockResolvedValue(authorization())
      const id = getBase58Decoder().decode(new Uint8Array(64).fill(9))
      expect(await wallet.signAndSendTransaction('ADDR', transaction)).toBe(id)
      expect(client.signAndSendTransactions).toHaveBeenCalledExactlyOnceWith([transaction])
      expect(client.signTransactions).not.toHaveBeenCalled()
      expect(client.disconnect).not.toHaveBeenCalled()
    })

    it('checks the account like signing does', async () => {
      const { client, wallet } = setup()
      client.restore.mockResolvedValueOnce(null).mockResolvedValue(authorization())
      await expect(wallet.signAndSendTransaction('SOMEONE', transaction)).rejects.toMatchObject({
        code: 'wrong-account',
      })
      client.restore.mockResolvedValue(null)
      client.signAndSendTransactions.mockRejectedValueOnce(new SeekerConnectError('authorization-declined', ''))
      await expect(wallet.signAndSendTransaction('ADDR', transaction)).rejects.toMatchObject({ code: 'cancelled' })
    })

    it('fails without a transaction id', async () => {
      const { client, wallet } = setup()
      for (const reply of [[], [new Uint8Array(3)]]) {
        client.signAndSendTransactions.mockResolvedValueOnce(reply)
        await expect(wallet.signAndSendTransaction('ADDR', transaction)).rejects.toMatchObject({ code: 'failed' })
      }
    })
  })
})

describe('toWalletError', () => {
  it.each<[SeekerConnectErrorCode, string, string]>([
    ['cancelled', '', 'cancelled'],
    ['request-declined', 'The wallet declined the request', 'cancelled'],
    ['authorization-declined', '', 'not-authorized'],
    ['no-wallet-found', '', 'no-wallet'],
    ['session-closed', '', 'session-closed'],
    ['association-failed', '', 'no-response'],
    ['wallet-error', 'The wallet reported error -32601: Method not found', 'unsupported'],
    ['wallet-error', 'The wallet returned no sign-in result', 'unsupported'],
    ['wallet-error', 'The wallet reported error -32000: boom', 'failed'],
    ['no-activity', 'No foreground activity', 'failed'],
  ])('%s "%s" becomes %s', (code, message, expected) => {
    expect(toWalletError(new SeekerConnectError(code, message)).code).toBe(expected)
  })

  it('accepts anything thrown', () => {
    for (const value of [null, undefined, 'x', new Error('not supported')]) {
      expect(toWalletError(value).code).toBe('failed')
    }
  })
})
