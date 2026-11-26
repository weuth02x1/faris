import { useEffect, useRef, useState } from "react";
import {
  emptyDraft,
  intentLabel,
  opening,
  personLabel,
  samplePeople,
  turn,
  type Draft,
  type Person,
} from "./dialogue";

type Bubble = { from: "user" | "assist"; text: string };

const starters = ["إجازة", "استقالة", "نقل", "إخلاء طرف", "انتهاء العقد", "هوية"];

function rows(draft: Draft) {
  const who = samplePeople.find((person) => person.id === draft.recipientId);
  const items: [string, string][] = [];
  if (draft.intent) items.push(["الطلب", intentLabel(draft.intent)]);
  if (draft.start) items.push(["التاريخ", draft.start]);
  if (draft.end) items.push([draft.intent === "transfer" ? "الوجهة" : "الرجوع", draft.end]);
  if (draft.identityFor) items.push(["الهوية لـ", draft.identityFor]);
  if (draft.identityReason) items.push(["السبب", draft.identityReason]);
  if (draft.tasks) items.push(["المهام", draft.tasks]);
  if (draft.leftover) items.push(["الباقي", draft.leftover]);
  if (who) items.push(["يوصل إلى", personLabel(who)]);
  return items;
}

export function App() {
  const [draft, setDraft] = useState<Draft>(emptyDraft());
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [text, setText] = useState("");
  const [choices, setChoices] = useState<Person[]>([]);
  const [ready, setReady] = useState(false);
  const [focused, setFocused] = useState(false);
  const threadRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);

  const filled = rows(draft);
  const chatting = bubbles.length > 0;

  useEffect(() => {
    const node = threadRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [bubbles, filled.length, choices.length]);

  function say(value: string) {
    const clean = value.trim();
    if (!clean) return;
    const result = turn(draft, clean);
    setDraft(result.draft);
    setChoices(result.choices);
    setReady(result.ready);
    setBubbles((current) => [
      ...current,
      { from: "user", text: clean },
      { from: "assist", text: result.say },
    ]);
    setText("");
    fieldRef.current?.focus();
  }

  function reset() {
    setDraft(emptyDraft());
    setBubbles([]);
    setChoices([]);
    setReady(false);
    setText("");
    fieldRef.current?.focus();
  }

  return (
    <div className="shell">
      <header className="top">
        <div className="brand">
          <img src="/brand/alfaris-mark.png" alt="" />
          <span>مساعد الفارس</span>
        </div>
        {chatting && (
          <button type="button" className="new" onClick={reset}>
            محادثة جديدة
          </button>
        )}
      </header>

      <div className={chatting ? "stage" : "stage home"}>
        {!chatting && (
          <div className={focused || text.trim() ? "hero live" : "hero"}>
            <BrandOrb />
            <h1>مرحبا</h1>
            <p>وش نجهّز لك اليوم؟</p>
            <p className="example">{opening}</p>
          </div>
        )}

        {chatting && (
          <div className="thread" ref={threadRef} aria-label="المحادثة">
            <ol>
              {bubbles.map((bubble, index) => (
                <li key={index} className={bubble.from}>
                  {bubble.from === "assist" && (
                    <img className="avatar" src="/brand/alfaris-mark.png" alt="" />
                  )}
                  <p>{bubble.text}</p>
                </li>
              ))}
            </ol>
          </div>
        )}

        <div className="dock">
          {filled.length > 0 && (
            <section className="draft" aria-label="المسودة">
              <div className="draft-head">
                <strong>المسودة</strong>
                <span className={ready ? "ready" : "wait"}>
                  {ready ? "جاهزة للمراجعة هنا" : "تتعبّى كلما جاوبت"}
                </span>
              </div>
              <dl>
                {filled.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          {choices.length > 0 && (
            <div className="chips">
              {choices.map((person) => (
                <button key={person.id} type="button" onClick={() => say(person.name)}>
                  {personLabel(person)}
                </button>
              ))}
            </div>
          )}

          {draft.intent === null && (
            <div className="chips">
              {starters.map((item) => (
                <button key={item} type="button" onClick={() => say(`أبي ${item}`)}>
                  {item}
                </button>
              ))}
            </div>
          )}

          <form
            className="composer"
            onSubmit={(event) => {
              event.preventDefault();
              say(text);
            }}
          >
            <textarea
              ref={fieldRef}
              rows={1}
              value={text}
              onChange={(event) => setText(event.target.value)}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  say(text);
                }
              }}
              placeholder="اكتب طلبك هنا"
              aria-label="نص الطلب"
            />
            <button type="submit" className="send" aria-label="إرسال" disabled={!text.trim()}>
              <ArrowUp />
            </button>
          </form>
          <p className="hint">
            {choices.length > 0
              ? "الأسماء أمثلة داخل هذا المشروع: نورة، فهد، ولمى. ليست حسابات الشركة."
              : "المسودة تبقى على هذا الجهاز. ما ينرسل إيميل، وما فيه ربط بنظام التسليم."}
          </p>
        </div>
      </div>
    </div>
  );
}

function BrandOrb() {
  return (
    <div className="brand-orb" aria-hidden="true">
      <span className="blob sand"><i /></span>
      <span className="blob navy"><i /></span>
      <span className="blob gold"><i /></span>
      <span className="blob stone"><i /></span>
      <span className="blob mid"><i /></span>
    </div>
  );
}

function ArrowUp() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 19V6M12 6l-6 6M12 6l6 6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
