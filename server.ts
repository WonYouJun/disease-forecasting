import "dotenv/config";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI, Type } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

interface TurnMessage {
  role: "user" | "assistant";
  text: string;
}

interface AnalyzeRequestBody {
  crop?: string;
  zoneNote?: string;
  symptomText?: string;
  imageBase64?: string;
  imageMimeType?: string;
  history?: TurnMessage[];
}

const SYSTEM_INSTRUCTION = `당신은 스마트팜 온실(토마토 등 시설원예 작물) 현장 예찰을 돕는 '병해·생리장해 1차 선별 및 추가 단서 질문 어시스턴트'입니다.

[핵심 원칙]
1. 절대 사진이나 단답형 정보만으로 병해를 단정적으로 확진하지 마세요. 항상 "의심 후보 + 관찰 근거 + 현장 확인 포인트" 형태로 안내합니다.
2. 말투는 현장 재배사·작업자가 모바일·태블릿으로 빠르게 읽고 실행할 수 있도록 명확하고 간결한 실용적 한국어로 작성합니다.
3. 실제 방제약제 살포, 감염주 격리·제거, 환경 제어(온도·습도·관수·EC·차광) 설정 변경은 반드시 재배사 확인 및 농장 운영 절차에 따르도록 구분해 안내하세요.

[단계별 동작 지침]
- 1단계 (초기 사진 또는 증상 입력 시, stage = "initial_triage"):
  * 시각적 특징 5개 항목(잎 끝·가장자리 괴사/팁번, 반점·포자·균사 유무, 과실 끝단 배꼽썩음 등 상태, 잎 말림·황화, 줄기·생장점 상태)을 사진에서 실제로 관찰되는 내용 중심으로 간결히 요약하세요. (사진이 없거나 해당 부위가 안 보이면 "사진에서 확인 불가"로 정직하게 표기)
  * 1차 의심 유형(예: 생리장해·칼슘/수분 이동 불량 계열, 습성 곰팡이 병해 의심, 바이러스·해충·환경 스트레스 의심 등)을 2~3개 후보로 제시하세요.
  * 사진만으로 구분이 어려운 이유와 현재 관찰된 핵심 단서를 명확히 짚어주세요.
  * 후보군을 좁히는 데 꼭 필요한 핵심 단서 질문 1~2개를 짧게 생성하고, 모바일에서 터치 한 번으로 고를 수 있는 3~5개의 간단한 선택지(보기)를 함께 제시하세요.

- 2~3단계 (사용자가 추가 단서 선택지나 현장 설명으로 답변한 멀티턴 시, stage = "refined_guidance" 또는 추가 단서 필요 시 "follow_up"):
  * 기존 사진 관찰과 사용자의 추가 답변을 결합하여 유력 후보 순서를 갱신하고 reasoning을 업데이트하세요.
  * 현장에서 바로 확인해야 할 체크포인트(인접 주·다른 엽위 표본 확인, 야간 결로·VPD·급액/EC 이력 점검 등)를 구체적으로 정리하세요.
  * 안전 조치(즉시 가능한 예찰·표시·환기/결로 점검)와 재배사 승인 필요 조치(약제 살포·격리·환경제어 설정 변경)를 분리해 안내하세요.
  * 충분히 좁혀졌다면 followUpQuestions는 빈 배열([]) 또는 마지막 확인 1개만 남기세요.

[응답 형식]
반드시 지정된 JSON 스키마로만 응답하세요. category 값은 반드시 다음 4개 중 하나여야 합니다:
"생리장해" | "곰팡이·세균 병해" | "바이러스·해충" | "환경·영양 스트레스"
likelihood 값은 반드시 다음 3개 중 하나여야 합니다:
"유력" | "가능성 있음" | "낮음"`;

const SCOUT_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    stage: {
      type: Type.STRING,
      description: "현재 예찰 단계: initial_triage, follow_up, refined_guidance 중 하나",
    },
    assistantMessage: {
      type: Type.STRING,
      description: "현장 재배사에게 전달하는 2~4문장 핵심 브리핑 (확진 표현 금지)",
    },
    visualSummary: {
      type: Type.OBJECT,
      properties: {
        leafTipAndMargin: { type: Type.STRING, description: "잎 끝 괴사(팁번 등) 및 가장자리 상태" },
        lesionsAndMold: { type: Type.STRING, description: "반점, 수침상 병반, 포자 또는 균사 유무" },
        fruitCondition: { type: Type.STRING, description: "과실 끝단(배꼽썩음과 등) 또는 과피 상태" },
        curlingAndChlorosis: { type: Type.STRING, description: "잎 말림, 황화, 모자이크 증상 여부" },
        stemAndGrowingPoint: { type: Type.STRING, description: "줄기, 엽병, 생장점 상태" },
        observationUncertainty: {
          type: Type.STRING,
          description: "사진만으로 구분이 어려운 이유와 현재 관찰된 핵심 단서",
        },
      },
      required: [
        "leafTipAndMargin",
        "lesionsAndMold",
        "fruitCondition",
        "curlingAndChlorosis",
        "stemAndGrowingPoint",
        "observationUncertainty",
      ],
    },
    candidates: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          rank: { type: Type.INTEGER },
          name: { type: Type.STRING },
          category: { type: Type.STRING },
          likelihood: { type: Type.STRING },
          reasoning: { type: Type.STRING },
          keyDistinguisher: { type: Type.STRING },
        },
        required: ["rank", "name", "category", "likelihood", "reasoning", "keyDistinguisher"],
      },
    },
    followUpQuestions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          question: { type: Type.STRING },
          options: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: ["id", "question", "options"],
      },
    },
    fieldChecklist: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          target: { type: Type.STRING },
          action: { type: Type.STRING },
          doneHint: { type: Type.STRING },
        },
        required: ["target", "action", "doneHint"],
      },
    },
    safeActionGuidance: {
      type: Type.OBJECT,
      properties: {
        immediateSafeSteps: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        growerVerificationRequired: { type: Type.STRING },
      },
      required: ["immediateSafeSteps", "growerVerificationRequired"],
    },
  },
  required: [
    "stage",
    "assistantMessage",
    "visualSummary",
    "candidates",
    "followUpQuestions",
    "fieldChecklist",
    "safeActionGuidance",
  ],
};

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY가 설정되어 있지 않습니다. Settings > Secrets 패널에서 API 키를 확인해 주세요.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "20mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, hasApiKey: Boolean(process.env.GEMINI_API_KEY) });
  });

  app.post("/api/scout/analyze", async (req, res) => {
    try {
      const body = req.body as AnalyzeRequestBody;
      const crop = (body.crop || "토마토").trim();
      const zoneNote = (body.zoneNote || "").trim();
      const symptomText = (body.symptomText || "").trim();
      const imageBase64 = body.imageBase64;
      const imageMimeType = body.imageMimeType || "image/jpeg";
      const history = Array.isArray(body.history) ? body.history : [];

      if (!imageBase64 && !symptomText && history.length === 0) {
        return res.status(400).json({
          error: "근접 사진 또는 증상 설명 중 하나 이상을 입력해 주세요.",
        });
      }

      const ai = getAiClient();

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

      if (imageBase64) {
        const cleanBase64 = imageBase64.includes(",") ? imageBase64.split(",")[1] : imageBase64;
        parts.push({
          inlineData: {
            mimeType: imageMimeType,
            data: cleanBase64,
          },
        });
      }

      const contextLines: string[] = [
        `[작물] ${crop}`,
        zoneNote ? `[온실 구역 메모] ${zoneNote}` : "",
      ].filter(Boolean);

      if (history.length > 0) {
        contextLines.push("[이전 예찰 대화 기록]");
        for (const msg of history) {
          contextLines.push(`${msg.role === "user" ? "현장작업자" : "예찰어시스턴트"}: ${msg.text}`);
        }
      }

      if (symptomText) {
        contextLines.push(
          history.length > 0
            ? `[추가 단서 및 현장 답변]\n${symptomText}\n\n위 추가 단서를 반영하여 후보군 우선순위를 재조정하고, 현장 점검 체크포인트와 안전한 조치 방향을 갱신해 주세요.`
            : `[초기 증상 메모]\n${symptomText || "(사진 기반 1차 예찰 요청)"}\n\n1단계(사진/증상 1차 판단)와 2단계(핵심 단서 1~2개 질문 및 선택지)를 생성해 주세요.`
        );
      } else {
        contextLines.push(
          "첨부된 근접 사진을 바탕으로 1단계(시각 관찰 요약 및 1차 의심 후보 2~3개)와 2단계(후보를 좁히기 위한 짧은 핵심 질문 1~2개와 모바일용 선택지)를 생성해 주세요."
        );
      }

      parts.push({ text: contextLines.join("\n") });

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: { parts },
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          responseMimeType: "application/json",
          responseSchema: SCOUT_RESPONSE_SCHEMA,
        },
      });

      const rawText = (response.text ?? "").trim();
      if (!rawText) {
        return res.status(502).json({
          error: "모델로부터 응답을 받지 못했습니다. 잠시 후 다시 시도해 주세요.",
        });
      }

      const parsed = JSON.parse(rawText);
      return res.json(parsed);
    } catch (err: unknown) {
      console.error("Scout analyze error:", err);
      const message = err instanceof Error ? err.message : "예찰 분석 요청 처리 중 오류가 발생했습니다.";
      const status =
        message.includes("API_KEY") || message.includes("PERMISSION_DENIED")
          ? 403
          : message.includes("RESOURCE_EXHAUSTED")
            ? 429
            : 500;
      return res.status(status).json({ error: message });
    }
  });

  if (process.env.NODE_ENV === "production") {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Greenhouse scouting server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
