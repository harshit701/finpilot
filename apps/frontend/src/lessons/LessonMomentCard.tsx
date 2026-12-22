import { useEffect, useState } from 'react';
import { getMomentLesson, markHelped, type MomentLesson } from '../api/lessons';
import { LESSON_COPY } from './copy';
import { useAuth } from '../auth/AuthContext';
import { useFeatures } from '../features/FeaturesContext';
import { LessonChecks } from '../checks/QuestionList';

const SESSION_PREFIX = 'finpilot.lessonMoment.';

/**
 * Story 12.7 on Home. Asks once per browser session; the server shows at
 * most one lesson per visit and never the same one twice. Shown in the app
 * only. Usually renders nothing, and a failure is silent: Home stands on its own.
 */
export function LessonMomentCard() {
  // Keyed by person, so a second sign-in in the same tab never sees the first person's lesson.
  const { user } = useAuth();
  const { lessonChecks } = useFeatures();
  const SESSION_KEY = `${SESSION_PREFIX}${user?.id ?? 'anon'}`;
  const [lesson, setLesson] = useState<MomentLesson | null>(null);
  const [closed, setClosed] = useState(false);
  const [helped, setHelped] = useState(false);

  useEffect(() => {
    const kept = sessionStorage.getItem(SESSION_KEY);
    if (kept !== null) {
      try {
        setLesson(JSON.parse(kept) as MomentLesson | null);
      } catch {
        setLesson(null);
      }
      return;
    }
    let cancelled = false;
    getMomentLesson()
      .then((res) => {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(res.lesson));
        if (!cancelled) setLesson(res.lesson);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [SESSION_KEY]);

  if (!lesson || closed) return null;

  const close = () => {
    setClosed(true);
    sessionStorage.setItem(SESSION_KEY, 'null');
  };
  const help = async () => {
    setHelped(true);
    try {
      await markHelped(lesson.contentKey, lesson.version);
    } catch {
      // The tap is a small signal; losing one changes nothing for the person.
    }
  };

  return (
    <section className="card" aria-labelledby="lesson-moment-title">
      <p className="muted">{LESSON_COPY.label}</p>
      <h3 id="lesson-moment-title">{lesson.title}</h3>
      {LESSON_COPY.because[lesson.trigger] && <p className="muted">{LESSON_COPY.because[lesson.trigger]}</p>}
      {lesson.paragraphs.map((p, i) => (
        <p key={i}>{p}</p>
      ))}
      {lessonChecks && <LessonChecks lessonKey={lesson.contentKey} />}
      <div className="edit-actions">
        {helped ? (
          <span className="muted" role="status">
            {LESSON_COPY.helpedThanks}
          </span>
        ) : (
          <button type="button" className="link-btn" onClick={() => void help()}>
            {LESSON_COPY.helped}
          </button>
        )}
        <button type="button" className="link-btn" onClick={close}>
          {LESSON_COPY.close}
        </button>
      </div>
    </section>
  );
}
