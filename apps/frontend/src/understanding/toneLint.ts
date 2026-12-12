// Mirror of apps/backend/src/understanding/content/tone-lint.ts. Keep the two in step.
/**
 * Automated half of the tone review (Story 7.6). It cannot judge whether copy
 * is kind, so it does not replace the human checklist; it makes the
 * mechanical failures impossible to ship: directive phrasing, evaluative
 * phrasing about the person, named products, stage or progress language, and
 * leftover placeholders. The test suite runs it over every piece of
 * user-facing copy, and the content seeder refuses to mark a row as reviewed
 * when it fails.
 */

export interface ToneRule {
  id: string;
  /** Which review question this guards. */
  question: string;
  pattern: RegExp;
}

const FIN_VERBS =
  'Put|Set aside|Save|Buy|Invest|Cut|Reduce|Increase|Spend|Stop|Start|Try|Avoid|Consider|Pay|Borrow|Sell|Switch|Aim|Budget|Limit|Track|Build|Diversify|Open|Take out|Top up|Move';

export const TONE_RULES: ToneRule[] = [
  {
    id: 'directive',
    question: 'Does it tell the person what to do? (principle 1)',
    pattern:
      /\b(you|we) (should|must|need to|ought to|have to|had better)\b|\b(should|must|ought to|have to|needs? to|make sure|be sure to|remember to|don'?t forget|best to|better to|it is important to|it'?s important to|worth (doing|considering)|we recommend|recommended|recommend|advise|advice|urge|encourage)\b/i,
  },
  {
    id: 'imperative-start',
    question: 'Does it tell the person what to do? (principle 1)',
    pattern: new RegExp(`(^|[.!?]\\s+|\\n)(${FIN_VERBS})\\b`),
  },
  {
    id: 'directive-target',
    question: 'Does it set a target the person is meant to meet? (principle 1)',
    pattern:
      /\b(ideal|ideally|aim for|target of|goal of|at least|no more than|at most|rule of thumb|golden rule|benchmark)\b/i,
  },
  {
    id: 'evaluative',
    question: 'Does it pass a judgement on the person? (principles 2, 3)',
    pattern:
      /\b(good|bad|great|poor|healthy|unhealthy|excessive|overspen\w*|overspend\w*|wasteful|waste|wasting|reckless|irresponsible|careless|lazy|fail\w*|behind|late|overdue|off track|on track|worrying|concerning|alarming|danger\w*|risky|risk of|too much|too little|too high|too low|too many|too few to|normal|abnormal|unusual|fine|wrong|mistake|problem|trouble|struggl\w*|unfortunately|sadly|warning|alert|congratulations|well done|nice|impressive|keep it up|doing well|doing badly|you'?re doing|obvious\w*|simply|just need|already know|should have|ought to have)\b/i,
  },
  {
    id: 'shame-second-person',
    question:
      'Would someone in a bad financial position feel ashamed? (principle 2)',
    pattern:
      /\byou (spent|spend|have spent) (too|more than you)\b|\byour (spending|habits?) (is|are) (high|low|out of)\b/i,
  },
  {
    id: 'product',
    question:
      'Does it name a product, fund, insurer or instrument? (principle 5)',
    pattern:
      /\b(SIP|ELSS|PPF|NPS|EPF|ULIP|ETF|REIT|InvIT|FD|RD|mutual funds?|index funds?|fixed deposits?|recurring deposits?|bitcoin|crypto\w*|stocks?|shares of|bonds?|sovereign gold|gold ETF|debt funds?|liquid funds?|savings account|credit card|LIC|HDFC|ICICI|SBI|Axis|Kotak|Star Health|Niva|Care Health|Bajaj|Tata AIA|Max Life|Zerodha|Groww|Upstox|Paytm|PhonePe|Google Pay|Gpay|Mint|Money ?control|Nifty|Sensex|Vanguard|Fidelity)\b/i,
  },
  {
    id: 'stage-language',
    question: 'Does it imply stages, order, scores or progress? (principle 3)',
    pattern:
      /\b(stage|stages|ladder|step \d|steps?|first, then|next up|score|scored|grade|rank(ed|ing)?|checklist|milestone|progress|completion|complete[ds]?|level \d|tier|priority|prioriti[sz]e)\b/i,
  },
  {
    id: 'visual-approval',
    question: 'Does it use arrows or marks that imply approval? (story 6.4)',
    pattern: /[↑↓▲▼⬆⬇✓✔✗✘❌✅]/,
  },
  {
    id: 'placeholder',
    question: 'Is a raw placeholder or identifier visible?',
    pattern: /\{\{|\}\}|undefined|NaN|\bnull\b|\[object/,
  },
];

export interface ToneViolation {
  rule: string;
  question: string;
  match: string;
}

/** Returns every violation in the text; an empty array means it passes. */
export function lintTone(text: string): ToneViolation[] {
  const out: ToneViolation[] = [];
  for (const rule of TONE_RULES) {
    const m = rule.pattern.exec(text);
    if (m) out.push({ rule: rule.id, question: rule.question, match: m[0] });
  }
  return out;
}
