import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { Camera, ImagePlus, Leaf, Send, X } from "lucide-react";
import { CROP_OPTIONS, SAMPLE_PRESETS, type SamplePreset } from "../types/scout";

interface PhotoCapturePanelProps {
  crop: string;
  onCropChange: (crop: string) => void;
  zoneNote: string;
  onZoneNoteChange: (zone: string) => void;
  symptomText: string;
  onSymptomTextChange: (text: string) => void;
  previewUrl: string | null;
  onImageSelect: (base64: string, mimeType: string, previewUrl: string) => void;
  onClearImage: () => void;
  onLoadSample: (preset: SamplePreset) => void;
  onSubmitInitial: () => void;
  isLoading: boolean;
  hasResult: boolean;
}

async function compressImageFile(file: File): Promise<{ base64: string; mimeType: string; previewUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("이미지 파일을 읽지 못했습니다."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("지원하지 않는 이미지 형식입니다."));
      img.onload = () => {
        const maxSide = 1280;
        let { width, height } = img;
        if (width > maxSide || height > maxSide) {
          if (width >= height) {
            height = Math.round((height * maxSide) / width);
            width = maxSide;
          } else {
            width = Math.round((width * maxSide) / height);
            height = maxSide;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("이미지 처리 컨텍스트를 생성하지 못했습니다."));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.86);
        resolve({
          base64: dataUrl,
          mimeType: "image/jpeg",
          previewUrl: dataUrl,
        });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function PhotoCapturePanel({
  crop,
  onCropChange,
  zoneNote,
  onZoneNoteChange,
  symptomText,
  onSymptomTextChange,
  previewUrl,
  onImageSelect,
  onClearImage,
  onLoadSample,
  onSubmitInitial,
  isLoading,
  hasResult,
}: PhotoCapturePanelProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [failedSamples, setFailedSamples] = useState<Record<string, boolean>>({});
  const [previewBroken, setPreviewBroken] = useState(false);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setImageError("이미지 파일(JPG, PNG, WEBP)만 업로드할 수 있습니다.");
      return;
    }
    setImageError(null);
    setPreviewBroken(false);
    try {
      const processed = await compressImageFile(file);
      onImageSelect(processed.base64, processed.mimeType, processed.previewUrl);
    } catch (err) {
      setImageError(err instanceof Error ? err.message : "이미지 처리 중 오류가 발생했습니다.");
    }
  };

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    void handleFile(e.target.files?.[0]);
    e.target.value = "";
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    void handleFile(e.dataTransfer.files?.[0]);
  };

  const canSubmit = Boolean(previewUrl || symptomText.trim()) && !isLoading;

  return (
    <section
      id="input-panel"
      className="rounded-xl border border-[#D8E2EE] bg-white p-4 sm:p-5"
    >
      <div className="flex items-baseline justify-between gap-2 pb-3 border-b border-[#EBF0F6]">
        <h2 className="text-base font-bold text-[#0F172A]">01. 근접 사진 · 증상 입력</h2>
        <span className="text-xs font-mono tabular-nums text-[#475569]">1단계 예찰</span>
      </div>

      <div className="mt-4 space-y-4">
        {/* 작물 선택 */}
        <div>
          <label className="block text-xs font-semibold text-[#334155] mb-2">
            대상 작물
          </label>
          <div className="flex flex-wrap gap-1.5">
            {CROP_OPTIONS.map((item) => {
              const active = crop === item;
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => onCropChange(item)}
                  className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] ${
                    active
                      ? "bg-[#1E40AF] text-white"
                      : "border border-[#D8E2EE] bg-[#F8FAFC] text-[#334155] hover:bg-[#EFF4FB]"
                  }`}
                >
                  {item}
                </button>
              );
            })}
          </div>
        </div>

        {/* 온실 위치 메모 */}
        <div>
          <label htmlFor="zone-note" className="block text-xs font-semibold text-[#334155] mb-1.5">
            발견 구역 메모 (선택)
          </label>
          <input
            id="zone-note"
            type="text"
            value={zoneNote}
            onChange={(e) => onZoneNoteChange(e.target.value)}
            placeholder="예: 2동 남측 외벽, 4번 베드 상단 신엽"
            className="w-full min-h-[44px] rounded-lg border border-[#D8E2EE] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:border-[#1E40AF] focus:bg-white focus:outline-none"
          />
        </div>

        {/* 사진 업로드 및 카메라 촬영 */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-semibold text-[#334155]">근접 사진 (잎·과실·줄기)</span>
            {previewUrl && (
              <button
                type="button"
                onClick={onClearImage}
                className="inline-flex min-h-[32px] items-center gap-1 text-xs font-medium text-[#475569] hover:text-[#0F172A]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                <span>사진 지우기</span>
              </button>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleInputChange}
            className="hidden"
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleInputChange}
            className="hidden"
          />

          {previewUrl ? (
            <div className="relative overflow-hidden rounded-lg border border-[#D8E2EE] bg-[#F4F7FB]">
              {previewBroken ? (
                <div className="flex h-56 flex-col items-center justify-center gap-2 bg-[#F4F7FB] text-[#475569]">
                  <Leaf className="h-8 w-8" aria-hidden="true" />
                  <span className="text-xs font-medium">미리보기 이미지를 불러올 수 없습니다</span>
                </div>
              ) : (
                <img
                  src={previewUrl}
                  alt="예찰 대상 작물 근접 사진"
                  referrerPolicy="no-referrer"
                  onError={() => setPreviewBroken(true)}
                  className="h-56 w-full object-cover"
                />
              )}
              <div className="flex items-center justify-between gap-2 border-t border-[#D8E2EE] bg-white px-3 py-2">
                <span className="text-xs text-[#475569] truncate">
                  첨부된 근접 사진이 1차 관찰에 포함됩니다
                </span>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="text-xs font-semibold text-[#1E40AF] hover:underline whitespace-nowrap shrink-0"
                >
                  사진 변경
                </button>
              </div>
            </div>
          ) : (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`rounded-lg border border-dashed p-4 text-center transition-colors ${
                isDragging
                  ? "border-[#1E40AF] bg-[#1E40AF]/5"
                  : "border-[#C2D0E0] bg-[#F8FAFC]"
              }`}
            >
              <p className="text-sm font-medium text-[#0F172A]">
                증상 부위가 잘 보이게 15~30cm 거리에서 촬영해 주세요
              </p>
              <p className="mt-1 text-xs text-[#475569]">
                사진을 여기로 끌어다 놓거나 아래 버튼으로 선택하세요
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[#D8E2EE] bg-white px-3 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#EFF4FB] transition-colors"
                >
                  <Camera className="h-4 w-4 text-[#1E40AF]" aria-hidden="true" />
                  <span>카메라 촬영</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[#D8E2EE] bg-white px-3 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#EFF4FB] transition-colors"
                >
                  <ImagePlus className="h-4 w-4 text-[#1E40AF]" aria-hidden="true" />
                  <span>앨범에서 선택</span>
                </button>
              </div>
            </div>
          )}

          {imageError && (
            <p className="mt-1.5 text-xs font-medium text-[#B91C1C]" role="alert">
              {imageError}
            </p>
          )}
        </div>

        {/* 빠른 테스트용 현장 샘플 사진 */}
        <div>
          <p className="text-xs font-semibold text-[#334155] mb-2">
            샘플 사진으로 바로 테스트하기
          </p>
          <div className="grid grid-cols-3 gap-2">
            {SAMPLE_PRESETS.map((sample) => (
              <button
                key={sample.id}
                type="button"
                onClick={() => {
                  setPreviewBroken(false);
                  onLoadSample(sample);
                }}
                className="group flex flex-col overflow-hidden rounded-lg border border-[#D8E2EE] bg-[#F8FAFC] text-left transition-colors hover:border-[#1E40AF] hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF]"
              >
                <div className="aspect-[4/3] w-full overflow-hidden bg-[#F4F7FB]">
                  {failedSamples[sample.id] ? (
                    <div className="flex h-full w-full items-center justify-center text-[#475569]">
                      <Leaf className="h-5 w-5" aria-hidden="true" />
                    </div>
                  ) : (
                    <img
                      src={sample.imageUrl}
                      alt={sample.title}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedSamples((prev) => ({ ...prev, [sample.id]: true }))
                      }
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                  )}
                </div>
                <div className="px-2 py-1.5">
                  <span className="block text-[11px] font-semibold text-[#0F172A] truncate">
                    {sample.title}
                  </span>
                  <span className="block text-[10px] text-[#475569] truncate">
                    {sample.crop}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* 증상 설명 입력 */}
        <div>
          <label htmlFor="symptom-text" className="block text-xs font-semibold text-[#334155] mb-1.5">
            현장 관찰 증상 설명
          </label>
          <textarea
            id="symptom-text"
            rows={3}
            value={symptomText}
            onChange={(e) => onSymptomTextChange(e.target.value)}
            placeholder="예: 상단 새잎 끝이 갈색으로 타들어가고, 최근 2일 사이 흐린 날 뒤 급격히 맑아졌습니다."
            className="w-full rounded-lg border border-[#D8E2EE] bg-[#F8FAFC] px-3 py-2.5 text-sm leading-relaxed text-[#0F172A] placeholder:text-[#64748B] focus:border-[#1E40AF] focus:bg-white focus:outline-none"
          />
        </div>

        {/* 1차 분석 실행 버튼 */}
        <button
          type="button"
          onClick={onSubmitInitial}
          disabled={!canSubmit}
          className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-[#1E40AF] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:bg-[#94A3B8]"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
          <span>{isLoading ? "관찰 단서 분석 중..." : hasResult ? "새 사진·증상으로 다시 1차 분석" : "1차 관찰 분석 시작"}</span>
        </button>
      </div>
    </section>
  );
}
