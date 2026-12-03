import { useState } from "react";
import { ArrowRight, Check } from "lucide-react";
import type { FollowUpQuestion, TurnMessage } from "../types/scout";

interface FollowUpCluePanelProps {
  questions: FollowUpQuestion[];
  history: TurnMessage[];
  onSubmitAnswers: (formattedAnswer: string) => void;
  isLoading: boolean;
  stageLabel: string;
}

export function FollowUpCluePanel({
  questions,
  history,
  onSubmitAnswers,
  isLoading,
  stageLabel,
}: FollowUpCluePanelProps) {
  const [selectedByQ, setSelectedByQ] = useState<Record<string, string[]>>({});
  const [extraNote, setExtraNote] = useState("");

  const toggleOption = (qId: string, option: string) => {
    setSelectedByQ((prev) => {
      const current = prev[qId] || [];
      const exists = current.includes(option);
      const next = exists ? current.filter((item) => item !== option) : [...current, option];
      return { ...prev, [qId]: next };
    });
  };

  const handleSubmit = () => {
    const answerParts: string[] = [];
    for (const q of questions) {
      const picked = selectedByQ[q.id] || [];
      if (picked.length > 0) {
        answerParts.push(`${q.question} → ${picked.join(", ")}`);
      }
    }
    if (extraNote.trim()) {
      answerParts.push(`추가 현장 메모: ${extraNote.trim()}`);
    }
    if (answerParts.length === 0) return;
    onSubmitAnswers(answerParts.join("\n"));
    setSelectedByQ({});
    setExtraNote("");
  };

  const hasSelection =
    Object.values(selectedByQ).some((arr) => arr.length > 0) || extraNote.trim().length > 0;

  return (
    <section
      id="clue-panel"
      className="rounded-xl border border-[#DCE2DA] bg-white p-4 sm:p-5"
    >
      <div className="flex items-baseline justify-between gap-2 pb-3 border-b border-[#EEF1EC]">
        <h2 className="text-base font-bold text-[#17211C]">02. 핵심 단서 추가 질문</h2>
        <span className="text-xs font-mono tabular-nums text-[#526058]">{stageLabel}</span>
      </div>

      {/* 멀티턴 대화 기록 */}
      {history.length > 0 && (
        <div className="mt-3 space-y-2.5 border-b border-[#EEF1EC] pb-4">
          {history.map((msg, idx) => (
            <div
              key={`${msg.timestamp}-${idx}`}
              className={`rounded-lg px-3.5 py-2.5 text-sm leading-relaxed ${
                msg.role === "assistant"
                  ? "bg-[#EFF2EE] text-[#17211C]"
                  : "border border-[#DCE2DA] bg-[#FAFBF9] text-[#2B3730]"
              }`}
            >
              <div className="mb-1 flex items-center gap-2 text-[11px] font-medium text-[#526058]">
                <span>{msg.role === "assistant" ? "예찰 어시스턴트" : "현장 입력"}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{msg.timestamp}</span>
              </div>
              <p className="whitespace-pre-line">{msg.text}</p>
            </div>
          ))}
        </div>
      )}

      {/* 1~2개 질문 및 클릭 가능한 선택지 */}
      {questions.length > 0 ? (
        <div className="mt-4 space-y-4">
          {questions.map((q, qIndex) => {
            const picked = selectedByQ[q.id] || [];
            return (
              <div key={q.id} className="space-y-2.5">
                <p className="text-sm font-semibold text-[#17211C]">
                  <span className="font-mono tabular-nums text-[#166534] mr-1.5">
                    Q{qIndex + 1}.
                  </span>
                  {q.question}
                </p>
                <div className="flex flex-wrap gap-2">
                  {q.options.map((opt) => {
                    const isSelected = picked.includes(opt);
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => toggleOption(q.id, opt)}
                        className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#166534] ${
                          isSelected
                            ? "bg-[#166534] text-white"
                            : "border border-[#DCE2DA] bg-[#FAFBF9] text-[#17211C] hover:bg-[#EFF2EE]"
                        }`}
                      >
                        {isSelected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                        <span>{opt}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          <div className="pt-1">
            <label htmlFor="extra-clue-note" className="block text-xs font-semibold text-[#3C4A42] mb-1.5">
              추가 관찰 메모 (선택 — 직접 입력)
            </label>
            <input
              id="extra-clue-note"
              type="text"
              value={extraNote}
              onChange={(e) => setExtraNote(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && hasSelection && !isLoading) {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
              placeholder="예: 야간 습도 90% 이상 지속, 옆줄에도 2주 발견"
              className="w-full min-h-[44px] rounded-lg border border-[#DCE2DA] bg-[#FAFBF9] px-3 py-2 text-sm text-[#17211C] placeholder:text-[#7D8A82] focus:border-[#166534] focus:bg-white focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={handleSubmit}
            disabled={!hasSelection || isLoading}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-[#17211C] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#2A3830] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#166534] disabled:cursor-not-allowed disabled:bg-[#9CA9A0]"
          >
            <span>{isLoading ? "추가 단서 반영 중..." : "선택한 단서로 후보 우선순위 좁히기"}</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          <p className="text-sm text-[#526058]">
            추가 관찰 사항이 있거나 다른 부위 증상을 발견하셨다면 아래에 짧게 입력해 주세요.
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={extraNote}
              onChange={(e) => setExtraNote(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && extraNote.trim() && !isLoading) {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
              placeholder="추가 현장 관찰 내용을 입력하세요"
              className="flex-1 min-h-[44px] rounded-lg border border-[#DCE2DA] bg-[#FAFBF9] px-3 py-2 text-sm text-[#17211C] placeholder:text-[#7D8A82] focus:border-[#166534] focus:bg-white focus:outline-none"
            />
            <button
              type="button"
              onClick={handleSubmit}
              disabled={!extraNote.trim() || isLoading}
              className="min-h-[44px] rounded-lg bg-[#17211C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2A3830] disabled:bg-[#9CA9A0] whitespace-nowrap shrink-0"
            >
              추가 반영
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
