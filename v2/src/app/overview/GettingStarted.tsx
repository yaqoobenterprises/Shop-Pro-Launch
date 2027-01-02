import { Check } from "lucide-react";
import type { Book } from "../../engine/book";
import { Link } from "../navigation";

/** Shown instead of the figures until the first real entry. */
export function GettingStarted({ book }: { book: Book }) {
  const steps = [
    {
      done: book.people.size > 0,
      title: "Add customers and suppliers",
      text: "With what they owe you or you owe them today.",
      href: "/people",
      cta: "Add people",
    },
    {
      done: book.items.size > 0,
      title: "Add your items",
      text: "With the stock you have now. Skip this if you do not track stock.",
      href: "/items",
      cta: "Add items",
    },
    {
      done: false,
      title: "Record today's first sale",
      text: "Cash, bank or on credit. It takes a few seconds.",
      href: "/entry",
      cta: "Record a sale",
    },
  ];
  return (
    <section className="card getting-started reveal" aria-labelledby="start-title">
      <h2 id="start-title">Your books are ready</h2>
      <p className="meta">Three steps and Shop Pro shows your daily numbers here.</p>
      <ol className="start-steps">
        {steps.map((step, n) => (
          <li key={step.title} className={step.done ? "done" : ""}>
            <span className="step-mark" aria-hidden="true">
              {step.done ? <Check /> : n + 1}
            </span>
            <span className="step-text">
              <strong>{step.title}</strong>
              <span className="meta">{step.done ? "Done" : step.text}</span>
            </span>
            {!step.done && (
              <Link className={`button ${n === 2 ? "primary" : "secondary"} md`} href={step.href}>
                {step.cta}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
