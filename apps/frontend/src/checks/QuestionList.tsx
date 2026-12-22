import { useEffect, useState } from 'react';
import { answerCheck, checksForLesson, dueChecks, type CheckQuestion, type CheckResult } from '../api/checks';
import { CHECK_COPY } from './copy';

function Question({ q, onDone }: { q: CheckQuestion; onDone: () => void }) {
  const [choice, setChoice] = useState<string | null>(null);
  const [result, setResult] = useState<CheckResult | null>(null);
  const [error, setError] = useState(false);
  const name = `check-${q.questionKey}`;

  const submit = async () => {
    if (!choice) return;
    setError(false);
    try {
      setResult(await answerCheck(q.questionKey, choice));
    } catch {
      setError(true);
    }
  };

  return (
    <fieldset className="check-q">
      <legend>{q.text}</legend>
      {q.options.map((o) => (
        <label key={o.id} className="check-option">
          <input
            type="radio"
            name={name}
            value={o.id}
            disabled={result !== null}
            checked={choice === o.id}
            onChange={() => setChoice(o.id)}
          />{' '}
          {o.text}
        </label>
      ))}
      {result ? (
        <div role="status">
          <p>{result.correct ? CHECK_COPY.right(result.answer.text) : CHECK_COPY.other(result.answer.text)}</p>
          <p className="muted">{CHECK_COPY.comesBack}</p>
          <button type="button" className="link-btn" onClick={onDone}>
            OK
          </button>
        </div>
      ) : (
        <div className="edit-actions">
          <button type="button" className="link-btn" onClick={onDone}>
            {CHECK_COPY.skip}
          </button>
          <button type="button" className="edit-save" disabled={!choice} onClick={() => void submit()}>
            {CHECK_COPY.submit}
          </button>
        </div>
      )}
      {error && (
        <p className="form-error" role="alert">
          {CHECK_COPY.unavailable}
        </p>
      )}
    </fieldset>
  );
}

/** Optional questions, one at a time. Nothing is ever totalled or scored. */
function QuestionList({ heading, questions }: { heading: string; questions: CheckQuestion[] }) {
  const [index, setIndex] = useState(0);
  const q = questions[index];
  if (!q) return null;
  return (
    <div className="checks">
      <p className="muted">{heading}</p>
      <Question key={q.questionKey} q={q} onDone={() => setIndex((i) => i + 1)} />
    </div>
  );
}

/** After a lesson: up to two first-time questions. Silent when there are none. */
export function LessonChecks({ lessonKey }: { lessonKey: string }) {
  const [questions, setQuestions] = useState<CheckQuestion[]>([]);
  useEffect(() => {
    let live = true;
    checksForLesson(lessonKey)
      .then((r) => {
        if (live) setQuestions(r.questions);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [lessonKey]);
  return <QuestionList heading={CHECK_COPY.lessonHeading} questions={questions} />;
}

/** On Home: questions whose review date has come. Silent when there are none. */
export function DueChecksCard() {
  const [questions, setQuestions] = useState<CheckQuestion[]>([]);
  useEffect(() => {
    let live = true;
    dueChecks()
      .then((r) => {
        if (live) setQuestions(r.questions);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  if (questions.length === 0) return null;
  return (
    <section className="card" aria-label={CHECK_COPY.dueHeading}>
      <QuestionList heading={CHECK_COPY.dueHeading} questions={questions} />
    </section>
  );
}
