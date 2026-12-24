"use client";

import clsx from "clsx";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useEffect, useState } from "react";

const POCKETS = 10;
const BATCHES = [
  { no: "PX4521A", exp: "03/27", label: "Expires Mar 2027", left: 10 },
  { no: "PX9007C", exp: "11/28", label: "Expires Nov 2028", left: 100 },
];

/**
 * The hero: a strip of tablets being sold one at a time. The counter always takes from the batch that
 * expires first, which is the whole idea of the product, so the animation shows exactly that.
 */
export function BlisterDemo() {
  const reduce = useReducedMotion();
  const [taken, setTaken] = useState(reduce ? 3 : 0);
  const [bills, setBills] = useState(0);

  useEffect(() => {
    if (reduce) return;
    const id = setInterval(() => {
      setTaken((t) => {
        if (t >= POCKETS) return 0;
        return t + 1;
      });
      setBills((b) => b + 1);
    }, 1100);
    return () => clearInterval(id);
  }, [reduce]);

  const firstLeft = Math.max(BATCHES[0].left - (taken % (POCKETS + 1)), 0);

  return (
    <div className="relative mx-auto w-full max-w-[520px]" aria-label="Animation: a strip of tablets sold from the batch that expires first" role="img">
      {/* Strip */}
      <div className="relative rotate-[-4deg] rounded-[22px] bg-gradient-to-br from-[#eef2f1] via-[#d9e1df] to-[#c3cecb] p-5 shadow-[0_30px_60px_-30px_rgba(7,37,32,0.55)] ring-1 ring-white/70">
        <div className="grid grid-cols-5 gap-3">
          {Array.from({ length: POCKETS }).map((_, i) => {
            const empty = i < taken;
            return (
              <div key={i} className="relative aspect-[1/1.15] rounded-[14px] bg-gradient-to-b from-white/80 to-[#cfd8d5] p-1.5 shadow-inner ring-1 ring-black/5">
                <AnimatePresence>
                  {!empty && (
                    <motion.div
                      key="pill"
                      initial={{ scale: 0.9, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ y: -46, rotate: 25, opacity: 0, transition: { duration: 0.45, ease: "easeOut" } }}
                      className="grid h-full w-full place-items-center"
                    >
                      <div className="relative h-[78%] w-[78%] rounded-full bg-gradient-to-br from-white via-[#f4f7f6] to-[#d6e3df] shadow-[inset_0_-3px_6px_rgba(14,59,52,0.18),0_2px_3px_rgba(14,59,52,0.15)]">
                        <span className="absolute top-1/2 left-[18%] h-px w-[64%] bg-[#b9c9c4]" />
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
                {empty && (
                  <div className="absolute inset-1.5 rounded-[10px] border border-dashed border-[#9fb0ab] bg-[repeating-linear-gradient(135deg,rgba(255,255,255,.5)_0_3px,transparent_3px_7px)]" />
                )}
              </div>
            );
          })}
        </div>
        <div className="stamp mt-4 flex justify-between text-[11px] text-[#5f736e]">
          <span>B.No {BATCHES[0].no}</span>
          <span>EXP {BATCHES[0].exp}</span>
          <span>Paranex 500 mg</span>
        </div>
      </div>

      {/* Batch picker */}
      <div className="relative z-10 -mt-6 ml-auto w-[88%] rounded-2xl bg-pine-900 p-4 text-white shadow-2xl">
        <div className="flex items-center justify-between text-xs text-pine-200">
          <span>Counter picks the batch</span>
          <span className="tabular-nums">Bill #{(1042 + bills).toString()}</span>
        </div>
        <div className="mt-3 space-y-2">
          {BATCHES.map((b, i) => {
            const chosen = i === 0;
            const left = i === 0 ? firstLeft : b.left;
            return (
              <div
                key={b.no}
                className={clsx(
                  "relative flex items-center justify-between rounded-xl px-3 py-2.5 text-sm ring-1",
                  chosen ? "bg-mint-500/15 ring-mint-400/60" : "bg-white/[0.04] ring-white/10",
                )}
              >
                <div>
                  <p className="stamp text-[13px]">{b.no}</p>
                  <p className="text-xs text-pine-200">{b.label}</p>
                </div>
                <div className="text-right">
                  <p className="tabular-nums">{left} left</p>
                  {chosen && (
                    <motion.p layoutId="pick" className="text-xs font-medium text-mint-300">
                      Sold first
                    </motion.p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
