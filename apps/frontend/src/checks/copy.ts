/** Story 12.8 interface copy. No score, mark or streak anywhere (R7, tone lint). */
export const CHECK_COPY = {
  lessonHeading: 'A couple of quick questions, if you like',
  dueHeading: 'A question from earlier',
  submit: 'Answer',
  skip: 'Skip',
  right: (answer: string) => `Yes: ${answer}.`,
  other: (answer: string) => `The answer is: ${answer}.`,
  comesBack: 'This question comes back in a while, to help it stick.',
  unavailable: 'That answer did not go through. Nothing is lost.',
} as const;
