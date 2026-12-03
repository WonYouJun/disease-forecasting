import { RotateCcw } from "lucide-react";

interface TopBarProps {
  onReset: () => void;
  hasActiveSession: boolean;
}

export function TopBar({ onReset, hasActiveSession }: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-[#D8E2EE] bg-white/95 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
        <a
          href="#top"
          className="text-base font-bold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0 sm:text-lg"
        >
          온실 예찰 보조
        </a>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#475569]">
          <a
            href="#input-panel"
            className="hover:text-[#1E40AF] transition-colors whitespace-nowrap shrink-0 py-1"
          >
            사진·증상 입력
          </a>
          <a
            href="#clue-panel"
            className="hover:text-[#1E40AF] transition-colors whitespace-nowrap shrink-0 py-1"
          >
            추가 단서 문답
          </a>
          <a
            href="#candidates-panel"
            className="hover:text-[#1E40AF] transition-colors whitespace-nowrap shrink-0 py-1"
          >
            의심 후보군
          </a>
          <a
            href="#checklist-panel"
            className="hover:text-[#1E40AF] transition-colors whitespace-nowrap shrink-0 py-1"
          >
            현장 점검·원칙
          </a>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onReset}
            disabled={!hasActiveSession}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#D8E2EE] bg-white px-3.5 py-2 text-xs font-semibold text-[#0F172A] transition-colors hover:bg-[#F4F7FB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5 text-[#1E40AF]" aria-hidden="true" />
            <span>새 예찰 시작</span>
          </button>
        </div>
      </div>
    </header>
  );
}
