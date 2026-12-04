/** Which survival definition the page shows. Read-only: the definition is chosen in the sidebar (4 December 2026). */
export function DefinitionBadge({ value }: { value: "strict" | "default" }) {
  return <span className="kicker" style={{ alignSelf: "center" }} title="Change the definition in the sidebar">{value === "strict" ? "Strict" : "Default"} definition</span>;
}
