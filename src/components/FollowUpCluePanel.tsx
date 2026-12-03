import { useState } from "react";
import { ArrowRight, Check } from "lucide-react";
import type { FollowUpQuestion, TurnMessage } from "../types/scout";

interface FollowUpCluePanelProps {
  questions: FollowUpQuestion[];
  history: TurnMessage[];
  onSubmitAnswers: (formattedAnswer: string) => void;
  isLoading: boolean;
  stageLabel: string;
  isDifficultCase?: boolean;
  difficultCaseReason?: string;
}

export function FollowUpCluePanel({
  questions,
  history,
  onSubmitAnswers,
  isLoading,
  stageLabel,
  isDifficultCase,
  difficultCaseReason,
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
  const answeredRounds = Math.max(0, history.filter((m) => m.role === "user").length - 1);

  return (
    <section
      id="clue-panel"
      className="rounded-xl border border-[#D8E2EE] bg-white p-4 sm:p-5"
    >
      <div className="flex items-baseline justify-between gap-2 pb-3 border-b border-[#EBF0F6]">
        <h2 className="text-base font-bold text-[#0F172A]">02. 핵심 단서 추가 질문</h2>
        <span className="text-xs font-mono tabular-nums text-[#475569]">{stageLabel}</span>
      </div>

      {/* 멀티턴 대화 기록 */}
      {history.length > 0 && (
        <div className="mt-3 space-y-2.5 border-b border-[#EBF0F6] pb-4">
          {history.map((msg, idx) => (
            <div
              key={`${msg.timestamp}-${idx}`}
              className={`rounded-lg px-3.5 py-2.5 text-sm leading-relaxed ${
                msg.role === "assistant"
                  ? "bg-[#F4F7FB] text-[#0F172A]"
                  : "border border-[#D8E2EE] bg-white text-[#1E293B]"
              }`}
            >
              <div className="mb-1 flex items-center gap-2 text-[11px] font-medium text-[#475569]">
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
          {answeredRounds >= 3 && isDifficultCase && (
            <div className="rounded-lg border border-[#E5D5B5] bg-[#FDF8EE] px-3.5 py-2.5 text-xs text-[#78350F]">
              <strong className="font-semibold">예외 4차 확인 질문:</strong>{" "}
              {difficultCaseReason || "증상이 복합적이거나 판별이 까다로워 마지막 추가 확인 질문을 생성했습니다."}
            </div>
          )}

          {questions.map((q, qIndex) => {
            const picked = selectedByQ[q.id] || [];
            return (
              <div key={q.id} className="space-y-2.5">
                <p className="text-sm font-semibold text-[#0F172A]">
                  <span className="font-mono tabular-nums text-[#1E40AF] mr-1.5">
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
                        className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] ${
                          isSelected
                            ? "bg-[#1E40AF] text-white"
                            : "border border-[#D8E2EE] bg-[#F8FAFC] text-[#0F172A] hover:bg-[#EFF4FB]"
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
            <label htmlFor="extra-clue-note" className="block text-xs font-semibold text-[#334155] mb-1.5">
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
              className="w-full min-h-[44px] rounded-lg border border-[#D8E2EE] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:border-[#1E40AF] focus:bg-white focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={handleSubmit}
            disabled={!hasSelection || isLoading}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-[#0F172A] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1E293B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:bg-[#94A3B8]"
          >
            <span>{isLoading ? "추가 단서 반영 중..." : "선택한 단서로 후보 우선순위 좁히기"}</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <div className="mt-4 rounded-lg border border-[#D8E2EE] bg-[#F4F7FB] px-3.5 py-3 text-sm text-[#0F172A]">
          추가 단서 확인이 완료되었습니다. 오른쪽 <strong>유력 의심 후보군</strong>과{" "}
          <strong>현장 점검 체크리스트</strong>를 확인해 주세요.
        </div>
      )}
    </section>
  );
}
