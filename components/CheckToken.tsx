"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** Token address input; the error appears only after Analyze. `large` is the Token report's main search; `button`
 * names the action (Overview hero: "Open token report"). */
export function CheckToken({ large = false, initial = "", button = "Analyze" }: { large?: boolean; initial?: string; button?: string }) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const [err, setErr] = useState("");
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = value.trim();
    if (!q) return setErr("Paste a token address first.");
    if (!B58.test(q)) return setErr("Not a Solana address (32–44 base58 characters).");
    setErr("");
    router.push(`/token?address=${q}`);
  };
  return (
    <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 6, width: "100%" }}>
      <div style={{ display: "flex", gap: 8 }}>
        <input className="input" aria-label="Solana token address" aria-invalid={!!err} placeholder="Paste a Solana token address" value={value} onChange={(e) => { setValue(e.target.value); setErr(""); }} spellCheck={false} autoComplete="off" style={{ flex: 1, height: large ? 48 : 38, fontSize: large ? 14 : 13 }} />
        <button type="submit" className="btn btn-sol" style={{ height: large ? 48 : 38, padding: large ? "0 22px" : "0 14px", whiteSpace: "nowrap" }}>{button}</button>
      </div>
      {err && <span className="err" role="alert">{err}</span>}
    </form>
  );
}
