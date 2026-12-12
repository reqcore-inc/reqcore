import { describe, expect, it } from 'vitest'
import {
  addMonthsIso, awardPeriodMonths, defaultInstalmentSpacingMonths, instalmentDueDates, instalmentsAfterEnd,
  AWARD_STATUSES,
  canTransitionAward,
  canTransitionPayment,
  cleanReportAnswers,
  closeoutReadiness,
  csvCell,
  currencyDigits,
  daysUntil,
  DEFAULT_AGREEMENT_TEMPLATE,
  defaultReportQuestions,
  dueReminderStep,
  formatMoney,
  minorToInput,
  normalizeAgreementBody,
  parseMoneyToMinor,
  renderAgreementTemplate,
  reportAnswerProblems,
  reportDueState,
  signatureProblems,
  splitIntoInstalments,
  summarizePayments,
  toCsv,
  unresolvedPlaceholders,
  type AwardReportQuestion,
  type CloseoutInput,
} from '../../shared/awards'

describe('money', () => {
  it('knows how many decimals a currency has', () => {
    expect(currencyDigits('NOK')).toBe(2)
    expect(currencyDigits('JPY')).toBe(0)
    expect(currencyDigits('KWD')).toBe(3)
  })

  it('parses the ways people type amounts, without floating point', () => {
    expect(parseMoneyToMinor('150000', 'NOK')).toBe(15_000_000)
    expect(parseMoneyToMinor('150 000', 'NOK')).toBe(15_000_000)
    expect(parseMoneyToMinor('150000,5', 'NOK')).toBe(15_000_050)
    expect(parseMoneyToMinor('150000.55', 'NOK')).toBe(15_000_055)
    // 0.1 + 0.2 territory: a float multiply would give 29.999…
    expect(parseMoneyToMinor('0.29', 'USD')).toBe(29)
    expect(parseMoneyToMinor(1234, 'JPY')).toBe(1234)
  })

  it('refuses ambiguous or invalid amounts instead of guessing', () => {
    expect(parseMoneyToMinor('1,000.00', 'USD')).toBeNull()
    expect(parseMoneyToMinor('1.005', 'USD')).toBeNull()
    expect(parseMoneyToMinor('12.5', 'JPY')).toBeNull()
    expect(parseMoneyToMinor('-5', 'USD')).toBeNull()
    expect(parseMoneyToMinor('', 'USD')).toBeNull()
    expect(parseMoneyToMinor('abc', 'USD')).toBeNull()
    expect(parseMoneyToMinor('9'.repeat(20), 'USD')).toBeNull()
  })

  it('round-trips minor units through the input format', () => {
    expect(minorToInput(15_000_050, 'NOK')).toBe('150000.50')
    expect(minorToInput(5, 'USD')).toBe('0.05')
    expect(minorToInput(1234, 'JPY')).toBe('1234')
    expect(parseMoneyToMinor(minorToInput(98_765_43, 'EUR'), 'EUR')).toBe(98_765_43)
  })

  it('formats for display', () => {
    expect(formatMoney(15_000_050, 'USD', 'en-US')).toBe('$150,000.50')
  })
})

describe('status transitions', () => {
  it('only closes an award through closeout', () => {
    for (const from of AWARD_STATUSES) expect(canTransitionAward(from, 'closed')).toBe(false)
  })

  it('lets a closed award reopen and a cancelled one return to draft', () => {
    expect(canTransitionAward('closed', 'active')).toBe(true)
    expect(canTransitionAward('cancelled', 'draft')).toBe(true)
    expect(canTransitionAward('cancelled', 'active')).toBe(false)
  })

  it('allows correcting a payment marked paid by mistake, nothing else from paid', () => {
    expect(canTransitionPayment('paid', 'approved')).toBe(true)
    expect(canTransitionPayment('paid', 'cancelled')).toBe(false)
    expect(canTransitionPayment('paid', 'scheduled')).toBe(false)
    expect(canTransitionPayment('scheduled', 'paid')).toBe(true)
    expect(canTransitionPayment('cancelled', 'paid')).toBe(false)
  })
})

describe('payment summary', () => {
  it('ignores cancelled payments and flags over-allocation', () => {
    const summary = summarizePayments(100_00, [
      { amountMinor: 60_00, status: 'paid' },
      { amountMinor: 60_00, status: 'scheduled' },
      { amountMinor: 999_00, status: 'cancelled' },
    ])
    expect(summary).toEqual({
      scheduledMinor: 120_00,
      paidMinor: 60_00,
      outstandingMinor: 40_00,
      unallocatedMinor: -20_00,
      overAllocated: true,
    })
  })

  it('splits instalments that add up to the cent', () => {
    const parts = splitIntoInstalments(100_00, 3)
    expect(parts).toEqual([33_34, 33_33, 33_33])
    expect(parts.reduce((a, b) => a + b, 0)).toBe(100_00)
    expect(splitIntoInstalments(100, 0)).toEqual([])
  })
})

describe('agreement templates', () => {
  it('fills known fields and leaves typos visible', () => {
    const out = renderAgreementTemplate('Hi {{ recipient_name }}, {{amount}} {{amuont}} {{end_date}}', {
      recipient_name: 'Kari',
      amount: 'NOK 10',
    })
    expect(out).toBe('Hi Kari, NOK 10 {{amuont}} —')
    expect(unresolvedPlaceholders(out)).toEqual(['amuont'])
  })

  it('the default template uses only known fields', () => {
    const rendered = renderAgreementTemplate(DEFAULT_AGREEMENT_TEMPLATE, {})
    expect(unresolvedPlaceholders(rendered)).toEqual([])
  })

  it('normalises line endings so the signed hash is stable', () => {
    expect(normalizeAgreementBody('a\r\nb\rc\n\n')).toBe('a\nb\nc')
  })
})

describe('signature', () => {
  it('needs a name and an explicit consent', () => {
    expect(signatureProblems({ signerName: 'Kari Nordmann', consent: true })).toEqual([])
    expect(signatureProblems({ signerName: ' ', consent: false })).toEqual(['name_required', 'consent_required'])
    expect(signatureProblems({ signerName: 'x'.repeat(201), consent: true })).toEqual(['name_too_long'])
  })
})

describe('report answers', () => {
  const questions: AwardReportQuestion[] = [
    { id: 'a', label: 'Narrative', type: 'long_text', required: true },
    { id: 'b', label: 'People reached', type: 'number', required: false },
    { id: 'c', label: 'Title', type: 'short_text', required: true },
  ]

  it('lets a draft be saved half finished', () => {
    expect(reportAnswerProblems(questions, { b: 12 }, 'draft')).toEqual({})
  })

  it('requires required answers on submit', () => {
    expect(reportAnswerProblems(questions, { a: '  ', b: 3 }, 'submit')).toEqual({ a: 'required', c: 'required' })
  })

  it('checks types and lengths in both modes', () => {
    expect(reportAnswerProblems(questions, { b: 'many', c: 'x'.repeat(501) }, 'draft'))
      .toEqual({ b: 'not_a_number', c: 'too_long' })
    expect(reportAnswerProblems(questions, { b: Number.NaN }, 'draft')).toEqual({ b: 'not_a_number' })
    expect(reportAnswerProblems(questions, { a: 5 }, 'draft')).toEqual({ a: 'wrong_type' })
  })

  it('drops answers to questions that do not exist', () => {
    expect(cleanReportAnswers(questions, { a: ' hi ', zzz: 'x' })).toEqual({ a: 'hi' })
  })

  it('gives final reports a forward-looking question', () => {
    let n = 0
    const id = () => `q${n++}`
    expect(defaultReportQuestions('final', id).length).toBe(defaultReportQuestions('interim', id).length + 1)
  })
})

describe('reminders', () => {
  const now = new Date('2026-03-01T10:00:00Z')

  it('counts whole UTC days', () => {
    expect(daysUntil('2026-03-01', now)).toBe(0)
    expect(daysUntil('2026-03-15', now)).toBe(14)
    expect(daysUntil('2026-02-22', now)).toBe(-7)
  })

  it('sends nothing more than two weeks out', () => {
    expect(dueReminderStep('2026-03-20', 0, now)).toBeNull()
  })

  it('sends each step once', () => {
    expect(dueReminderStep('2026-03-15', 0, now)).toBe(0)
    expect(dueReminderStep('2026-03-15', 1, now)).toBeNull()
    expect(dueReminderStep('2026-03-04', 1, now)).toBe(1)
    expect(dueReminderStep('2026-03-01', 2, now)).toBe(2)
  })

  it('jumps to the current step for a report created late, instead of sending every missed one', () => {
    expect(dueReminderStep('2026-02-20', 0, now)).toBe(3)
    expect(dueReminderStep('2026-02-20', 4, now)).toBeNull()
  })

  it('stops after the last overdue step', () => {
    expect(dueReminderStep('2025-12-01', 5, now)).toBeNull()
  })

  it('badges only open reports', () => {
    expect(reportDueState('2026-02-01', 'upcoming', now)).toBe('overdue')
    expect(reportDueState('2026-02-01', 'approved', now)).toBe('none')
    expect(reportDueState('2026-03-01', 'changes_requested', now)).toBe('due_today')
    expect(reportDueState('2026-03-10', 'upcoming', now)).toBe('due_soon')
  })
})

describe('closeout', () => {
  const ready: CloseoutInput = {
    status: 'active',
    amountMinor: 100,
    agreements: [{ status: 'signed' }, { status: 'void' }],
    payments: [{ amountMinor: 100, status: 'paid' }, { amountMinor: 50, status: 'cancelled' }],
    reports: [{ status: 'approved', kind: 'final' }, { status: 'waived', kind: 'interim' }],
    checklist: [{ id: '1', label: 'x', done: true }],
  }

  it('has nothing in the way when everything is settled', () => {
    expect(closeoutReadiness(ready)).toEqual({ blockers: [], warnings: [] })
  })

  it('blocks on open work', () => {
    const { blockers } = closeoutReadiness({
      ...ready,
      status: 'draft',
      agreements: [{ status: 'sent' }],
      payments: [{ amountMinor: 100, status: 'approved' }],
      reports: [{ status: 'submitted', kind: 'final' }],
      checklist: [{ id: '1', label: 'x', done: false }],
    })
    expect(blockers).toEqual([
      'award_not_active', 'agreement_unsigned', 'reports_outstanding', 'payments_open', 'checklist_incomplete',
    ])
  })

  it('warns, without blocking, about a missing agreement, final report or unpaid balance', () => {
    const { blockers, warnings } = closeoutReadiness({
      ...ready,
      agreements: [],
      reports: [],
      payments: [{ amountMinor: 40, status: 'paid' }],
    })
    expect(blockers).toEqual([])
    expect(warnings).toEqual(['no_signed_agreement', 'no_final_report', 'unpaid_balance'])
  })
})

describe('csv', () => {
  it('quotes and neutralises formulas', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`)
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell(-5)).toBe('-5')
    expect(csvCell(null)).toBe('')
    expect(toCsv(['a', 'b'], [[1, 'x\ny']])).toBe('a,b\r\n1,"x\ny"\r\n')
  })
})

describe('instalment dates', () => {
  it('counts the award period with the end date included', () => {
    expect(awardPeriodMonths('2026-01-01', '2026-12-31')).toBe(12)
    expect(awardPeriodMonths('2026-01-01', '2026-06-30')).toBe(6)
    expect(awardPeriodMonths('2026-03-15', '2027-03-14')).toBe(12)
    expect(awardPeriodMonths('2026-01-01', null)).toBeNull()
    expect(awardPeriodMonths('2026-12-31', '2026-01-01')).toBeNull()
  })

  it('spreads 3 instalments across a Jan–Dec award, all inside the period', () => {
    const every = defaultInstalmentSpacingMonths(3, '2026-01-01', '2026-12-31')
    expect(every).toBe(4)
    const dates = instalmentDueDates('2026-01-01', 3, every)
    expect(dates).toEqual(['2026-01-01', '2026-05-01', '2026-09-01'])
    expect(instalmentsAfterEnd(dates, '2026-12-31')).toEqual([])
  })

  it('fits more instalments than months by putting several on one date rather than past the end', () => {
    const every = defaultInstalmentSpacingMonths(4, '2026-01-01', '2026-02-28')
    expect(every).toBe(0)
    expect(instalmentsAfterEnd(instalmentDueDates('2026-01-01', 4, every), '2026-02-28')).toEqual([])
  })

  it('keeps the old yearly spacing when there is no full period to fit', () => {
    expect(defaultInstalmentSpacingMonths(3, '2026-01-01', null)).toBe(12)
    expect(defaultInstalmentSpacingMonths(3, null, null)).toBe(12)
  })

  it('flags the instalments that land after the award ends, without dropping them', () => {
    // The bug the grantmaker hit: 12 months apart on a one-year award.
    const dates = instalmentDueDates('2026-01-01', 3, 12)
    expect(dates).toEqual(['2026-01-01', '2027-01-01', '2028-01-01'])
    expect(instalmentsAfterEnd(dates, '2026-12-31')).toEqual([2, 3])
    expect(instalmentsAfterEnd(dates, null)).toEqual([])
  })

  it('clamps to the end of shorter months', () => {
    expect(addMonthsIso('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonthsIso('2028-01-31', 1)).toBe('2028-02-29')
    expect(instalmentDueDates(null, 3, 4)).toEqual([])
  })
})
