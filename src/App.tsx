import { useState } from "react";
import { DiagnosticSummaryPanel } from "./components/DiagnosticSummaryPanel";
import { FollowUpCluePanel } from "./components/FollowUpCluePanel";
import { PhotoCapturePanel } from "./components/PhotoCapturePanel";
import { TopBar } from "./components/TopBar";
import type { InitialSnapshotItem, SamplePreset, ScoutResponse, TurnMessage } from "./types/scout";

function formatNowTime(): string {
  const now = new Date();
  return now.toLocaleTimeString("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

async function urlToBase64(imageUrl: string): Promise<{ base64: string; mimeType: string }> {
  const res = await fetch(imageUrl);
  if (!res.ok) {
    throw new Error("샘플 이미지를 불러오지 못했습니다.");
  }
  const blob = await res.blob();
  const mimeType = blob.type || "image/jpeg";
  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("이미지 인코딩에 실패했습니다."));
    reader.readAsDataURL(blob);
  });
  return { base64, mimeType };
}

export default function App() {
  const [crop, setCrop] = useState<string>("토마토");
  const [zoneNote, setZoneNote] = useState<string>("");
  const [symptomText, setSymptomText] = useState<string>("");
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [imageMimeType, setImageMimeType] = useState<string>("image/jpeg");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const [history, setHistory] = useState<TurnMessage[]>([]);
  const [initialSnapshot, setInitialSnapshot] = useState<InitialSnapshotItem[] | null>(null);
  const [result, setResult] = useState<ScoutResponse | null>(null);
  const [analysisVersion, setAnalysisVersion] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const handleImageSelect = (base64: string, mimeType: string, preview: string) => {
    setImageBase64(base64);
    setImageMimeType(mimeType);
    setPreviewUrl(preview);
    setError(null);
  };

  const handleClearImage = () => {
    setImageBase64(null);
    setImageMimeType("image/jpeg");
    setPreviewUrl(null);
  };

  const handleLoadSample = async (preset: SamplePreset) => {
    setError(null);
    setCrop(preset.crop);
    setZoneNote(preset.zoneHint);
    setSymptomText(preset.symptomHint);
    setPreviewUrl(preset.imageUrl);
    try {
      const encoded = await urlToBase64(preset.imageUrl);
      setImageBase64(encoded.base64);
      setImageMimeType(encoded.mimeType);
    } catch (err) {
      setError(err instanceof Error ? err.message : "샘플 사진을 준비하지 못했습니다.");
    }
  };

  const runAnalysis = async (
    nextInputText: string,
    currentHistory: TurnMessage[],
    activeImageBase64: string | null,
    activeMimeType: string,
    activeSnapshot: InitialSnapshotItem[] | null
  ) => {
    setIsLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/scout/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          crop,
          zoneNote,
          symptomText: nextInputText,
          imageBase64: activeImageBase64 ?? undefined,
          imageMimeType: activeMimeType,
          history: currentHistory.map((item) => ({
            role: item.role,
            text: item.text,
          })),
          initialSnapshot: activeSnapshot ?? undefined,
        }),
      });

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload?.error || `서버 오류 (${response.status})`);
      }

      const parsed = payload as ScoutResponse;
      const userTurnText =
        nextInputText.trim() || (activeImageBase64 ? "근접 사진 1차 예찰 요청" : "증상 분석 요청");

      if (currentHistory.length === 0) {
        setInitialSnapshot(
          parsed.candidates.map((c) => ({
            rank: c.rank,
            name: c.name,
            probability: c.probability,
            keyDistinguisher: c.keyDistinguisher,
          }))
        );
      }

      setHistory([
        ...currentHistory,
        { role: "user", text: userTurnText, timestamp: formatNowTime() },
        { role: "assistant", text: parsed.assistantMessage, timestamp: formatNowTime() },
      ]);
      setResult(parsed);
      setAnalysisVersion((v) => v + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "예찰 요청 중 문제가 발생했습니다.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmitInitial = () => {
    if (!imageBase64 && !symptomText.trim()) return;
    setInitialSnapshot(null);
    void runAnalysis(symptomText, [], imageBase64, imageMimeType, null);
  };

  const handleSubmitFollowUp = (formattedAnswer: string) => {
    void runAnalysis(formattedAnswer, history, imageBase64, imageMimeType, initialSnapshot);
  };

  const handleReset = () => {
    setZoneNote("");
    setSymptomText("");
    setImageBase64(null);
    setImageMimeType("image/jpeg");
    setPreviewUrl(null);
    setHistory([]);
    setInitialSnapshot(null);
    setResult(null);
    setError(null);
    setAnalysisVersion((v) => v + 1);
  };

  const stageLabel = !result
    ? "대기 중"
    : result.stage === "initial_hypotheses"
      ? "1차 핵심 질문 (Q1·Q2)"
      : result.stage === "intermediate_reasoning"
        ? "2차 심화 질문 (Q3·Q4)"
        : "추론 완료";

  return (
    <div id="top" className="min-h-screen flex flex-col bg-white text-[#0F172A]">
      <TopBar
        onReset={handleReset}
        hasActiveSession={Boolean(result || previewUrl || symptomText.trim() || history.length > 0)}
      />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 sm:px-6 sm:py-6 lg:px-8">
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
          {/* 왼쪽: 사진·증상 입력 및 2단계 멀티턴 추가 단서 질문 */}
          <div className="space-y-5 lg:col-span-5">
            <PhotoCapturePanel
              crop={crop}
              onCropChange={setCrop}
              zoneNote={zoneNote}
              onZoneNoteChange={setZoneNote}
              symptomText={symptomText}
              onSymptomTextChange={setSymptomText}
              previewUrl={previewUrl}
              onImageSelect={handleImageSelect}
              onClearImage={handleClearImage}
              onLoadSample={(preset) => void handleLoadSample(preset)}
              onSubmitInitial={handleSubmitInitial}
              isLoading={isLoading}
              hasResult={Boolean(result)}
            />

            {result && (
              <FollowUpCluePanel
                stage={result.stage}
                questions={result.followUpQuestions}
                history={history}
                onSubmitAnswers={handleSubmitFollowUp}
                isLoading={isLoading}
                stageLabel={stageLabel}
              />
            )}
          </div>

          {/* 오른쪽: 초기 가설 / 중간 추론 / 최종 순위 재정렬 리포트 */}
          <div className="lg:col-span-7">
            <DiagnosticSummaryPanel
              key={analysisVersion}
              result={result}
              isLoading={isLoading}
              error={error}
            />
          </div>
        </div>
      </main>

      <footer className="border-t border-[#D8E2EE] bg-[#F8FAFC]">
        <div className="mx-auto flex max-w-7xl flex-col gap-1 px-4 py-4 text-xs text-[#475569] sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <span>
            본 도구는 1차 선별 및 현장 확인 포인트 안내용이며, 확진 진단을 대체하지 않습니다.
          </span>
          <span>
            약제 살포·격리·환경 제어 변경은 재배사 확인 및 농장 운영 절차에 따라 실행하세요.
          </span>
        </div>
      </footer>
    </div>
  );
}
