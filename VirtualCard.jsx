import React, { useEffect, useRef, useState } from "react";
import { FlipHorizontal2, ShieldCheck } from "lucide-react";
import { money } from "./shared.js";

const motionQuery = "(prefers-reduced-motion: reduce)";

function Balance({ cents }) {
  const [shown, setShown] = useState(cents);
  const last = useRef(cents);
  useEffect(() => {
    const start = last.current;
    const reduce = matchMedia(motionQuery);
    const finish = () => {
      last.current = cents;
      setShown(cents);
    };
    if (start == null || cents == null || start === cents || reduce.matches) {
      finish();
      return;
    }
    let frame;
    const since = performance.now();
    function draw(now) {
      const t = Math.max(0, (now - since) / 620);
      if (t >= 1 || reduce.matches) return finish();
      last.current = Math.round(cents + (start - cents) * (1 - t) ** 3);
      setShown(last.current);
      frame = requestAnimationFrame(draw);
    }
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [cents]);
  const value = cents == null ? "—" : money(shown ?? cents);
  return (
    <div className="card-value">
      <span>Available balance</span>
      <strong
        aria-hidden="true"
        className={value.length > 7 ? "long-value" : ""}
      >
        {value}
      </strong>
      <span className="balance-text" aria-live="polite">
        {cents == null ? "Not available" : money(cents)}
      </span>
    </div>
  );
}

const contours = (
  <svg
    className="contours"
    viewBox="0 0 500 300"
    preserveAspectRatio="none"
    aria-hidden="true"
  >
    {Array.from({ length: 24 }, (_, i) => (
      <path
        key={i}
        transform={"translate(" + -i * 3 + " " + i * 7 + ")"}
        d="M-20 105 Q109 226 221 103 T428 55 Q495 94 598 -42"
      />
    ))}
  </svg>
);

export default function VirtualCard({ card, state, Scene, Logo }) {
  const [back, setBack] = useState(false);
  function tilt(e) {
    if (e.pointerType !== "mouse" || matchMedia(motionQuery).matches) return;
    const { style } = e.currentTarget;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    style.setProperty("--pitch", (0.5 - y) * 13 + "deg");
    style.setProperty("--yaw", (x - 0.5) * 17 + "deg");
    style.setProperty("--glint", x * 100 + "%");
  }
  function reset(e) {
    for (const key of ["--pitch", "--yaw", "--glint"])
      e.currentTarget.style.removeProperty(key);
  }
  const label = back ? "Show card front" : "Flip card";
  return (
    <section
      className={"card-stage" + (card?.frozen ? " locked" : "")}
      onPointerMove={tilt}
      onPointerLeave={reset}
      onPointerCancel={reset}
    >
      <div className="card-tilt">
        <div className={"card-rotor" + (back ? " turned" : "")}>
          <div className="plastic" aria-hidden={back}>
            {contours}
            <div className="spread">
              <strong className="line">
                <Logo />
                KeepAlive
              </strong>
              <span className="card-status" role="status">
                {state}
              </span>
            </div>
            <div className="mini">
              <Scene level={card?.frozen ? 12 : 45} />
            </div>
            <Balance cents={card ? card.balance : 0} />
            <div className="card-number">
              •••• •••• •••• {card?.last4 || "••••"}
            </div>
          </div>
          <div className="plastic plastic-back" aria-hidden={!back}>
            <span className="line">
              <ShieldCheck size={18} /> Private virtual card
            </span>
            <div className="magstripe" />
            <div className="card-back-info">
              <span>
                {card?.last4 ? `Ending in ${card.last4}` : "KeepAlive"} ·
                Sandbox
              </span>
              <small>
                {card?.loaded &&
                !card.activationPending &&
                card.status !== "failed"
                  ? "View the full number using the details button."
                  : "Activate your card to unlock private details."}
              </small>
            </div>
            <span className="card-number">CVV •••</span>
          </div>
        </div>
        <button
          type="button"
          className="flip-card"
          aria-label={label}
          onClick={() => setBack(!back)}
        >
          <span>
            <FlipHorizontal2 size={15} />
            {back ? "Front" : "Flip"}
          </span>
        </button>
      </div>
    </section>
  );
}
