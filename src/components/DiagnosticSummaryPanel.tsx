import { useState } from "react";
import { AlertTriangle, CheckSquare, ClipboardList, Eye, ShieldCheck, Square } from "lucide-react";
import type { ScoutResponse } from "../types/scout";

interface DiagnosticSummaryPanelProps {
  result: ScoutResponse | null;
  isLoading: boolean;
  error: string | null;
}

function getLikelihoodTone(likelihood: string): string {
  if (likelihood.includes("유력")) return "text-[#9A3412]";
  if (likelihood.includes("가능")) return "text-[#1E40AF]";
  return "text-[#475569]";
}

export function DiagnosticSummaryPanel({
  result,
  isLoading,
  error,
}: DiagnosticSummaryPanelProps) {
  const [checkedItems, setCheckedItems] = useState<Record<number, boolean>>({});

  const toggleCheck = (index: number) => {
    setCheckedItems((prev) => ({ ...prev, [index]: !prev[index] }));
  };

  if (error) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-5 text-[#7F1D1D]"
      >
        <div className="flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h3 className="text-sm font-bold">예찰 분석 요청을 완료하지 못했습니다</h3>
            <p className="mt-1 text-sm leading-relaxed">{error}</p>
          </div>
        </div>
      </div>
    );
  }

  if (isLoading && !result) {
    return (
      <div className="rounded-xl border border-[#D8E2EE] bg-white p-6 sm:p-8">
        <p className="text-sm font-semibold text-[#0F172A]">
          근접 사진과 증상 단서를 바탕으로 초기 의심 가설 3개를 설정하고 있습니다...
        </p>
        <p className="mt-1.5 text-xs text-[#475569]">
          초기 가능성(%)과 미확인 결정적 단서, 1차 핵심 질문(Q1·Q2)을 준비 중입니다.
        </p>
        <div className="mt-5 space-y-3">
          <div className="h-16 rounded-lg bg-[#F4F7FB]" />
          <div className="h-24 rounded-lg bg-[#F4F7FB]" />
          <div className="h-20 rounded-lg bg-[#F4F7FB]" />
        </div>
      </div>
    );
  }

  if (!result) {
    return (
      <div className="space-y-4">
        <section className="rounded-xl border border-[#D8E2EE] bg-white p-5 sm:p-6">
          <p className="text-xs font-semibold text-[#1E40AF]">
            스마트팜 온실 현장 예찰 어시스턴트
          </p>
          <h1 className="mt-1.5 text-xl font-bold tracking-tight text-[#0F172A] sm:text-2xl text-balance">
            안녕하세요. 온실 작물 병해·생리장해 1차 선별을 도와드립니다.
          </h1>
          <p className="mt-2.5 text-sm leading-relaxed text-[#334155]">
            확진 판정을 내리기보다, <strong>초기 가설 3개 설정</strong> → <strong>1차 문답(Q1·Q2) 중간 추론</strong> → <strong>2차 심화 문답(Q3·Q4) 최종 순위 재정렬</strong> 순서로 후보군을 좁혀 현장 점검 포인트를 안내합니다.
          </p>

          <div className="mt-5 grid gap-3 sm:grid-cols-3 border-t border-[#EBF0F6] pt-4">
            <div>
              <span className="text-xs font-mono tabular-nums font-semibold text-[#1E40AF]">01</span>
              <h3 className="mt-1 text-sm font-bold text-[#0F172A]">초기 가설 3개</h3>
              <p className="mt-1 text-xs leading-relaxed text-[#475569]">
                초기 가능성(%)과 미확인 결정적 단서, Q1·Q2를 제시합니다.
              </p>
            </div>
            <div>
              <span className="text-xs font-mono tabular-nums font-semibold text-[#1E40AF]">02</span>
              <h3 className="mt-1 text-sm font-bold text-[#0F172A]">중간 추론·Q3·Q4</h3>
              <p className="mt-1 text-xs leading-relaxed text-[#475569]">
                배제·하향 후보와 상위 2개 쟁점을 짚고 심화 질문을 만듭니다.
              </p>
            </div>
            <div>
              <span className="text-xs font-mono tabular-nums font-semibold text-[#1E40AF]">03</span>
              <h3 className="mt-1 text-sm font-bold text-[#0F172A]">최종 순위·점검표</h3>
              <p className="mt-1 text-xs leading-relaxed text-[#475569]">
                초기 대비 순위·% 변화와 1순위 중심 현장 점검표를 정리합니다.
              </p>
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-[#D8E2EE] bg-[#F4F7FB] p-5">
          <h2 className="text-sm font-bold text-[#0F172A]">테스트 시작 방법</h2>
          <ul className="mt-2.5 space-y-2 text-sm text-[#334155]">
            <li>1. 왼쪽 패널에서 증상 부위 근접 사진을 올리거나 카메라로 촬영해 주세요.</li>
            <li>2. 바로 테스트해 보려면 제공된 3가지 샘플 사진 중 하나를 클릭해도 됩니다.</li>
            <li>3. 사진이 없을 경우 관찰한 증상(발생 부위, 색 변화, 번짐 속도)을 글로 적어 시작하세요.</li>
          </ul>
        </section>
      </div>
    );
  }

  const stageTitle =
    result.stage === "initial_hypotheses"
      ? "1단계 · 초기 의심 가설 3개"
      : result.stage === "intermediate_reasoning"
        ? "2단계 · 중간 추론 및 2차 심화"
        : "3단계 · 최종 순위 재정렬 리포트";

  const visualRows = [
    { label: "잎 끝·가장자리 (팁번 등)", value: result.visualSummary.leafTipAndMargin },
    { label: "반점·포자·균사 유무", value: result.visualSummary.lesionsAndMold },
    { label: "과실 끝단 (배꼽썩음 등)", value: result.visualSummary.fruitCondition },
    { label: "잎 말림·황화", value: result.visualSummary.curlingAndChlorosis },
    { label: "줄기·생장점 상태", value: result.visualSummary.stemAndGrowingPoint },
  ];

  const meta = result.responseMeta;
  const inter = result.intermediateSummary;
  const isInitial = result.stage === "initial_hypotheses";

  return (
    <div className="space-y-4">
      {meta?.fallbackUsed && (
        <div className="rounded-lg border border-[#D8E2EE] bg-[#F4F7FB] px-4 py-2.5 text-xs text-[#1E293B]">
          기본 모델({meta.primaryModel}) 일시 혼잡으로 대체 모델{" "}
          <span className="font-mono font-semibold text-[#1E40AF]">{meta.modelUsed}</span>로 자동 전환해 응답했습니다.
        </div>
      )}
      {!meta?.fallbackUsed && meta?.retried && (
        <div className="rounded-lg border border-[#D8E2EE] bg-[#F4F7FB] px-4 py-2.5 text-xs text-[#1E293B]">
          일시적 응답 지연 후 재시도를 거쳐{" "}
          <span className="font-mono font-semibold text-[#1E40AF]">{meta.modelUsed}</span> 모델로 정상 응답했습니다.
        </div>
      )}

      {/* 중간 추론 결과 / 단계별 경과 요약 */}
      {inter && !isInitial && (
        <section className="rounded-xl border border-[#D8E2EE] bg-[#F4F7FB] p-4 sm:p-5">
          <div className="flex items-baseline justify-between gap-2 pb-2.5 border-b border-[#D8E2EE]">
            <h2 className="text-base font-bold text-[#0F172A]">
              {result.stage === "intermediate_reasoning"
                ? "중간 추론 결과 (1차 답변 반영)"
                : "단계별 추론 경과 요약"}
            </h2>
            {result.stage === "final_report" && inter.decisiveClueFound && (
              <span className="text-xs font-semibold text-[#1E40AF]">
                1차 단서 90%+ 확인 · 즉시 최종 전환
              </span>
            )}
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-[#D8E2EE] bg-white p-3">
              <p className="text-xs font-semibold text-[#475569]">배제·하향 조정 후보</p>
              <p className="mt-1 text-sm leading-relaxed text-[#1E293B]">
                {inter.excludedOrLowered}
              </p>
            </div>
            <div className="rounded-lg border border-[#D8E2EE] bg-white p-3">
              <p className="text-xs font-semibold text-[#1E40AF]">상위 2개 후보 비교 · 유력 사유</p>
              <p className="mt-1 text-sm leading-relaxed text-[#1E293B]">
                {inter.topTwoComparison}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* 유력 의심 후보군 (초기 가설 / 재순위화) */}
      <section
        id="candidates-panel"
        className="rounded-xl border border-[#D8E2EE] bg-white p-4 sm:p-5"
      >
        <div className="flex items-baseline justify-between gap-2 pb-3 border-b border-[#EBF0F6]">
          <h2 className="text-base font-bold text-[#0F172A]">
            {isInitial ? "검증할 초기 의심 가설 3개" : "유력 의심 후보군"}
          </h2>
          <div className="flex items-center gap-2 text-xs font-mono tabular-nums">
            {meta?.modelUsed && (
              <>
                <span className="text-[#475569]">{meta.modelUsed}</span>
                <span aria-hidden="true" className="text-[#94A3B8]">·</span>
              </>
            )}
            <span className="text-[#1E40AF] font-semibold">{stageTitle}</span>
          </div>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-[#1E293B]">
          {result.assistantMessage}
        </p>

        <div className="mt-4 divide-y divide-[#EBF0F6] border-t border-[#EBF0F6]">
          {result.candidates.map((candidate) => (
            <div key={`${candidate.rank}-${candidate.name}`} className="py-3.5 first:pt-3 last:pb-1">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-sm font-bold text-[#0F172A]">
                  <span className="font-mono tabular-nums text-[#1E40AF] mr-1.5">
                    {isInitial ? `가설 ${candidate.rank}.` : `${candidate.rank}순위.`}
                  </span>
                  {candidate.name}
                </h3>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-[#475569]">{candidate.category}</span>
                  <span aria-hidden="true" className="text-[#94A3B8]">·</span>
                  {isInitial ? (
                    <span className="font-mono tabular-nums font-semibold text-[#1E40AF]">
                      초기 {candidate.probability}%
                    </span>
                  ) : (
                    <span className="font-mono tabular-nums font-semibold text-[#1E40AF]">
                      {candidate.initialProbability}% → {candidate.probability}%
                      {candidate.rankChange ? ` (${candidate.rankChange})` : ""}
                    </span>
                  )}
                  <span aria-hidden="true" className="text-[#94A3B8]">·</span>
                  <span className={`font-semibold ${getLikelihoodTone(candidate.likelihood)}`}>
                    {candidate.likelihood}
                  </span>
                </div>
              </div>

              <p className="mt-1.5 text-sm leading-relaxed text-[#334155]">
                {candidate.reasoning}
              </p>

              {!isInitial && candidate.stepReasoningSummary && (
                <p className="mt-1.5 text-xs leading-relaxed text-[#1E293B] bg-[#F8FAFC] rounded-md px-2.5 py-1.5 border border-[#EBF0F6]">
                  <strong className="font-semibold text-[#1E40AF]">단계별 추론:</strong>{" "}
                  {candidate.stepReasoningSummary}
                </p>
              )}

              <p className="mt-1.5 text-xs leading-relaxed text-[#475569]">
                <strong className="font-semibold text-[#1E293B]">
                  {isInitial ? "미확인 결정적 단서:" : "구분 포인트:"}
                </strong>{" "}
                {candidate.keyDistinguisher}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* 시각적 관찰 요약 */}
      <section className="rounded-xl border border-[#D8E2EE] bg-white p-4 sm:p-5">
        <div className="flex items-center gap-2 pb-3 border-b border-[#EBF0F6]">
          <Eye className="h-4 w-4 text-[#1E40AF]" aria-hidden="true" />
          <h2 className="text-base font-bold text-[#0F172A]">시각 관찰 요약 및 판별 한계</h2>
        </div>

        <dl className="mt-3 grid gap-2.5 sm:grid-cols-2">
          {visualRows.map((row) => (
            <div
              key={row.label}
              className="rounded-lg border border-[#EBF0F6] bg-[#F8FAFC] px-3 py-2.5"
            >
              <dt className="text-xs font-semibold text-[#475569]">{row.label}</dt>
              <dd className="mt-1 text-sm text-[#0F172A] leading-snug">{row.value}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-3 rounded-lg bg-[#F4F7FB] px-3.5 py-3">
          <p className="text-xs font-semibold text-[#1E293B]">사진만으로 단정하기 어려운 이유</p>
          <p className="mt-1 text-sm leading-relaxed text-[#334155]">
            {result.visualSummary.observationUncertainty}
          </p>
        </div>
      </section>

      {/* 현장 점검 체크리스트 & 안전 운영 원칙 */}
      <section
        id="checklist-panel"
        className="rounded-xl border border-[#D8E2EE] bg-white p-4 sm:p-5"
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#EBF0F6]">
          <div className="flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-[#1E40AF]" aria-hidden="true" />
            <h2 className="text-base font-bold text-[#0F172A]">
              {result.stage === "final_report"
                ? "현장 점검 체크리스트 (1순위 중심 최종 점검)"
                : "현장 점검 체크리스트"}
            </h2>
          </div>
          <span className="text-xs font-mono tabular-nums text-[#475569]">
            {Object.values(checkedItems).filter(Boolean).length}/{result.fieldChecklist.length} 확인
          </span>
        </div>

        <ul className="mt-3 divide-y divide-[#EBF0F6]">
          {result.fieldChecklist.map((item, idx) => {
            const checked = Boolean(checkedItems[idx]);
            return (
              <li key={`${item.target}-${idx}`}>
                <button
                  type="button"
                  onClick={() => toggleCheck(idx)}
                  className="flex w-full min-h-[52px] items-start gap-3 py-3 text-left transition-colors hover:bg-[#F8FAFC] rounded-lg px-2 -mx-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF]"
                >
                  {checked ? (
                    <CheckSquare className="mt-0.5 h-5 w-5 shrink-0 text-[#1E40AF]" aria-hidden="true" />
                  ) : (
                    <Square className="mt-0.5 h-5 w-5 shrink-0 text-[#64748B]" aria-hidden="true" />
                  )}
                  <div className="flex-1 min-w-0">
                    <p
                      className={`text-sm font-semibold ${
                        checked ? "line-through text-[#64748B]" : "text-[#0F172A]"
                      }`}
                    >
                      {item.target}
                    </p>
                    <p className="mt-0.5 text-sm text-[#334155]">{item.action}</p>
                    <p className="mt-1 text-xs text-[#475569]">판별 힌트: {item.doneHint}</p>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>

        <div className="mt-4 border-t border-[#EBF0F6] pt-4 space-y-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#1E40AF]" aria-hidden="true" />
            <h3 className="text-sm font-bold text-[#0F172A]">안전 조치 및 농장 운영 절차 안내</h3>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-[#D8E2EE] bg-[#F8FAFC] p-3">
              <p className="text-xs font-semibold text-[#1E40AF]">현장에서 바로 확인·기록할 사항</p>
              <ul className="mt-1.5 space-y-1 text-xs leading-relaxed text-[#334155]">
                {result.safeActionGuidance.immediateSafeSteps.map((step, idx) => (
                  <li key={idx}>· {step}</li>
                ))}
              </ul>
            </div>

            <div className="rounded-lg border border-[#E5D5B5] bg-[#FDF8EE] p-3">
              <p className="text-xs font-semibold text-[#92400E]">재배사 확인·승인 후 실행</p>
              <p className="mt-1.5 text-xs leading-relaxed text-[#78350F]">
                {result.safeActionGuidance.growerVerificationRequired}
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
