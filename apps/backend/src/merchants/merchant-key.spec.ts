import { merchantKey } from './merchant-key';

describe('merchantKey (Story 12.1)', () => {
  it('reduces the example UPI narration to swiggy', () => {
    expect(
      merchantKey('UPI/DR/412345678901/SWIGGY/YESB/swiggy.order@yespay'),
    ).toBe('swiggy');
  });

  it.each([
    ['UPI/CR/512345678901/ZOMATO LTD/HDFC/zomato@hdfcbank', 'zomato'],
    ['UPI-AMAZON PAY-amazonpay@apl-UTIB0000100-412345678901', 'amazon pay'],
    ['POS 4567XXXXXXXX1234 BIG BAZAAR', 'big bazaar'],
    ['NEFT/N123456789012/ACME TECHNOLOGIES PVT LTD', 'acme technologies'],
    ['ACH DR/123456789/HDFC LIFE INSURANCE', 'hdfc life insurance'],
    ['Swiggy', 'swiggy'],
    ['  swiggy  ', 'swiggy'],
    ['Netflix.com', 'netflix'],
  ])('%s -> %s', (text, key) => {
    expect(merchantKey(text)).toBe(key);
  });

  it('gives the same key to narrations that differ only in references', () => {
    const a = merchantKey(
      'UPI/DR/412345678901/SWIGGY/YESB/swiggy.order@yespay',
    );
    const b = merchantKey('UPI/DR/499999999999/Swiggy/YESB/swiggy@ybl');
    expect(a).toBe(b);
  });

  it.each([
    'UPI/DR/412345678901/RAHUL SHARMA/SBIN/9876543210@ybl',
    'UPI/P2P/412345678901/rahul@okaxis',
    'UPI/DR/412345678901/PRIYA PATEL/HDFC/priya.p@okhdfcbank',
    'IMPS/P2A/412345678901/AMIT KUMAR',
    'NEFT/N123456789012/SUNITA DEVI',
    'UPI/CR/412345678901/RAMESH/ICIC/9123456789@paytm',
  ])('gives person-to-person narration %s no key', (text) => {
    expect(merchantKey(text)).toBeNull();
  });

  it.each([null, undefined, '', '   ', '412345678901', 'UPI/DR/412345678901'])(
    'gives %p no key',
    (text) => {
      expect(merchantKey(text)).toBeNull();
    },
  );

  it('never puts a UPI ID, reference or bank code in a key', () => {
    const key = merchantKey(
      'UPI/DR/412345678901/SWIGGY/YESB/swiggy.order@yespay',
    )!;
    expect(key).not.toMatch(/@|\d{6,}|yesb/);
  });
});
