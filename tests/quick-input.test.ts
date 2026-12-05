import { describe, expect, it } from 'vitest';
import { resolveQuickInput } from '../src/core/quick-input';

describe('quick paste date range', () => {
  it('extracts and removes a yearless Traditional Chinese range header', () => {
    expect(resolveQuickInput('統計範圍：12/21～12/31\n小林：12/21 下午2點到5點有空', '2026-12-05')).toEqual({
      ok: true,
      transcript: '小林：12/21 下午2點到5點有空',
      startDate: '2026-12-21',
      endDate: '2026-12-31'
    });
  });

  it('resolves a yearless range that crosses New Year', () => {
    expect(resolveQuickInput('日期範圍：12/30～1/3\n小林：12/30 有空', '2026-12-05')).toMatchObject({
      ok: true,
      startDate: '2026-12-30',
      endDate: '2027-01-03'
    });
  });

  it('infers the range from explicit dates in participant replies', () => {
    expect(resolveQuickInput('小林：2026/12/21 下午有空\n阿明：2026/12/31 晚上有空', '2026-12-05')).toMatchObject({
      ok: true,
      startDate: '2026-12-21',
      endDate: '2026-12-31'
    });
  });

  it('keeps yearless dates spanning today in the current year', () => {
    expect(resolveQuickInput('小林：11/01 下午有空\n阿明：12/31 晚上有空', '2026-12-05')).toMatchObject({
      ok: true,
      startDate: '2026-11-01',
      endDate: '2026-12-31'
    });
  });

  it('asks for a range instead of guessing when the paste has no explicit date', () => {
    expect(resolveQuickInput('小林：週六下午有空\n阿明：晚上可以', '2026-12-05')).toMatchObject({ ok: false });
  });

  it('rejects an impossible date range', () => {
    expect(resolveQuickInput('統計範圍：2026/02/29～2026/03/02\n小林：有空', '2026-12-05')).toMatchObject({ ok: false });
  });
});
