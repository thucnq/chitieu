import { describe, expect, it } from 'vitest'
import { formatMoney } from './format'

describe('formatMoney', () => {
  it('AC-BAOCAO-15: 1250000 hiển thị 1.250.000 ₫ và -500000 hiển thị -500.000 ₫', () => {
    expect(formatMoney(1250000)).toBe('1.250.000 ₫')
    expect(formatMoney(-500000)).toBe('-500.000 ₫')
  })

  it('AC-BAOCAO-15: số 0, số nhỏ, số lớn và ranh giới nghìn', () => {
    expect(formatMoney(0)).toBe('0 ₫')
    expect(formatMoney(999)).toBe('999 ₫')
    expect(formatMoney(1000)).toBe('1.000 ₫')
    expect(formatMoney(-1000)).toBe('-1.000 ₫')
    expect(formatMoney(30000000)).toBe('30.000.000 ₫')
    expect(formatMoney(1000000000)).toBe('1.000.000.000 ₫')
  })
})
