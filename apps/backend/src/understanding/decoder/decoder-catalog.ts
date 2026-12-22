import type { CatalogEntry } from '../content/catalog';

/**
 * Story 12.3: what the codes on a bank statement mean. Each is a content-store
 * entry like any Learn page: versioned, read-state tracked and tone reviewed
 * (Story 7.6). No entry names a bank product, gives an amount to act on, or
 * says a charge could have been avoided. Codes map to these entries through
 * the table in codes.ts, never through a model.
 */
export const DECODER_CATALOG: CatalogEntry[] = [
  {
    key: 'decoder.auto_debit',
    version: 1,
    title: 'Automatic debit (NACH, ACH, ECS)',
    summary: 'A payment the account holder agreed could be collected',
    group: 'decoder',
    sortOrder: 10,
    template: `NACH, ACH and ECS are systems a company uses to collect money from an account on dates agreed in advance. The agreement is called a mandate, and it is set up once, often when a loan, an insurance policy or a subscription starts.

DR on the line means money went out; CR means money came in. The name after the code is usually the company that collects the payment.

A mandate can be looked up, and stopped, through the bank or the company that set it up.`,
  },
  {
    key: 'decoder.neft',
    version: 1,
    title: 'NEFT',
    summary: 'A bank transfer settled in batches',
    group: 'decoder',
    sortOrder: 20,
    template: `NEFT, National Electronic Funds Transfer, moves money between bank accounts in India. Transfers are settled in batches through the day, so the money can take a little while to arrive.

The long number on the line is a reference for that one transfer. The name after it is usually the person or company on the other side.`,
  },
  {
    key: 'decoder.rtgs',
    version: 1,
    title: 'RTGS',
    summary: 'A large bank transfer settled one at a time',
    group: 'decoder',
    sortOrder: 30,
    template: `RTGS, Real Time Gross Settlement, moves money between bank accounts one transfer at a time, as it happens. It is used for larger amounts: the smallest RTGS transfer is ₹2 lakh.

The reference on the line identifies that one transfer.`,
  },
  {
    key: 'decoder.imps',
    version: 1,
    title: 'IMPS',
    summary: 'An instant bank transfer',
    group: 'decoder',
    sortOrder: 40,
    template: `IMPS, Immediate Payment Service, moves money between bank accounts straight away, at any hour. It is often used through mobile banking.

P2A on the line means a transfer to an account number; P2P means a transfer using a mobile number. The long number is a reference for that one transfer.`,
  },
  {
    key: 'decoder.upi',
    version: 1,
    title: 'UPI',
    summary: 'A payment through a UPI app',
    group: 'decoder',
    sortOrder: 50,
    template: `UPI, Unified Payments Interface, moves money between bank accounts instantly using an address such as name@bank, a QR code or a phone number.

On a statement, DR means money went out and CR means money came in. The long number is the payment's reference, and the part with an @ is the UPI ID of the other side.`,
  },
  {
    key: 'decoder.pos',
    version: 1,
    title: 'POS',
    summary: 'A card payment at a shop',
    group: 'decoder',
    sortOrder: 60,
    template: `POS stands for point of sale: a card was used at a shop's card machine, or online. The digits with Xs in them are part of the card number, hidden for safety. The name after them is usually the shop.`,
  },
  {
    key: 'decoder.atm',
    version: 1,
    title: 'ATM withdrawal (ATW, NWD)',
    summary: 'Cash taken out at a cash machine',
    group: 'decoder',
    sortOrder: 70,
    template: `ATW and NWD mark cash taken out at a cash machine. The code that follows is usually the machine's own identifier, and sometimes its location.

Cash is recorded once, when it leaves the account. What the cash is later spent on does not appear on the statement.`,
  },
  {
    key: 'decoder.interest',
    version: 1,
    title: 'Interest paid (INT.PD)',
    summary: 'Interest the bank added to the account',
    group: 'decoder',
    sortOrder: 80,
    template: `INT.PD, or INT CR, marks interest the bank paid into the account. Banks usually work it out on the balance each day and pay it in every quarter.

It counts as money in, and as income for tax.`,
  },
  {
    key: 'decoder.tds',
    version: 1,
    title: 'TDS',
    summary: 'Tax taken out before money was paid',
    group: 'decoder',
    sortOrder: 90,
    template: `TDS, tax deducted at source, is income tax taken out before a payment reaches the account, for example from interest. The amount is sent to the government in the account holder's name.

It shows up in the yearly tax statement called Form 26AS, and counts towards the tax for that year.`,
  },
  {
    key: 'decoder.bank_charge',
    version: 1,
    title: 'Bank charges',
    summary: 'Fees the bank took from the account',
    group: 'decoder',
    sortOrder: 100,
    template: `Lines such as SMS CHGS, AMC, CHRG or MIN BAL CHG are fees the bank took from the account. SMS charges pay for transaction messages. AMC is a yearly fee, often for a debit card. MIN BAL CHG is the fee some accounts carry when the balance is under a set amount for the period.

Each bank lists its fees in a schedule of charges.`,
  },
  {
    key: 'decoder.gst',
    version: 1,
    title: 'GST on a charge',
    summary: 'Tax added to a bank fee',
    group: 'decoder',
    sortOrder: 110,
    template: `GST, IGST or CGST with SGST on a statement is goods and services tax added to a fee. Bank fees carry 18% GST, so a ₹100 fee appears with ₹18 of tax, sometimes on a separate line.`,
  },
  {
    key: 'decoder.cheque',
    version: 1,
    title: 'Cheque (CHQ, CLG)',
    summary: 'A cheque paid in or paid out',
    group: 'decoder',
    sortOrder: 120,
    template: `CHQ, CLG or INWARD CLG marks a cheque. CLG stands for clearing, the process that moves the money between banks, which usually takes a day. The number on the line is the cheque number.`,
  },
];
