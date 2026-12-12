export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 text-[19px] font-bold">
      <div className="grid size-[34px] place-items-center rounded-[9px] bg-gradient-to-br from-[#315bea] to-[#6f97ff] text-white shadow-[0_8px_24px_rgba(47,100,234,.22)]">
        V
      </div>
      <span className={compact ? "max-md:hidden" : ""}>ViraLens</span>
    </div>
  );
}
