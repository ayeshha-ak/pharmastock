"use client";

import { motion, useReducedMotion } from "framer-motion";

/** Batches as dots: the closer to the centre, the closer to the distributor's return deadline. */
const DOTS = [
  { r: 32, a: 40, tone: "#d2473c", label: "Coughzen B CO4471D: return by 19 Jan" },
  { r: 46, a: 160, tone: "#d99a06", label: "Rehydrex ORS: sell or return by 8 Feb" },
  { r: 60, a: 250, tone: "#d99a06", label: "Ibuzen 400: 1,800 tablets at risk" },
  { r: 80, a: 300, tone: "#2fb58d", label: "Montifix: will sell in time" },
  { r: 92, a: 95, tone: "#2fb58d", label: "Fexonex: will sell in time" },
  { r: 72, a: 15, tone: "#2fb58d", label: "Paranex syrup: will sell in time" },
];

export function ExpiryRadar() {
  const reduce = useReducedMotion();
  return (
    <svg viewBox="-110 -110 220 220" className="w-full max-w-[420px]" role="img" aria-label="Expiry radar: batches closer to the centre must be returned sooner">
      {[100, 75, 50, 25].map((r) => (
        <circle key={r} r={r} fill="none" stroke="rgba(174,212,202,0.25)" strokeDasharray={r === 25 ? "0" : "2 4"} />
      ))}
      <circle r={25} fill="rgba(210,71,60,0.12)" />
      <text y={4} textAnchor="middle" className="fill-pine-100 text-[7px]" style={{ fontFamily: "var(--font-stamp)" }}>
        deadline
      </text>
      {!reduce && (
        <motion.g animate={{ rotate: 360 }} transition={{ duration: 9, repeat: Infinity, ease: "linear" }}>
          <path d="M0 0 L100 0 A100 100 0 0 0 86.6 -50 Z" fill="url(#sweep)" />
        </motion.g>
      )}
      <defs>
        <linearGradient id="sweep" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="rgba(47,181,141,0)" />
          <stop offset="100%" stopColor="rgba(47,181,141,0.35)" />
        </linearGradient>
      </defs>
      {DOTS.map((d) => {
        const rad = (d.a * Math.PI) / 180;
        const x = Math.cos(rad) * d.r;
        const y = Math.sin(rad) * d.r;
        return (
          <g key={d.label}>
            <title>{d.label}</title>
            {d.tone === "#d2473c" && !reduce && (
              <motion.circle cx={x} cy={y} r={4} fill="none" stroke={d.tone} animate={{ r: [4, 11], opacity: [0.8, 0] }} transition={{ duration: 1.6, repeat: Infinity }} />
            )}
            <circle cx={x} cy={y} r={4} fill={d.tone} stroke="#0e3b34" strokeWidth={1.5} />
          </g>
        );
      })}
    </svg>
  );
}
