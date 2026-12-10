import { describe, expect, it } from 'vitest'

import { isRevAddress, revAddressOfEthAddress } from './rev'

const ETH = '041e1eec23d118f0c4ffc814d4f415ac3ef3dcff'
const REV = '11112VYAt8rUGNRRZX3eJdgagaAhtWTK8Js7F7X5iqddMVqyDTtYau'

describe('REV address mapping', () => {
  // @access:TP-REV-MAP

  it('revAddressOfEthAddress matches the CLI address and rejects a mutated checksum', () => {
    expect(revAddressOfEthAddress(`0x${ETH}`)).toBe(REV)
    expect(revAddressOfEthAddress(ETH.toUpperCase())).toBe(REV)
    expect(isRevAddress(REV)).toBe(true)

    const mutated = `${REV.slice(0, -1)}${REV.endsWith('a') ? 'b' : 'a'}`
    expect(isRevAddress(mutated)).toBe(false)
    expect(() => revAddressOfEthAddress('0x1234')).toThrow(/20-byte Ethereum address/)
  })
})
