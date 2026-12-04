import "dotenv/config";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
// 빠른 응답(Flash 계열) 우선 호출 및 폴백
const DEFAULT_PRIMARY_MODEL = "gemini-4-hydrogen";
const DEFAULT_FALLBACK_MODELS = ["gemini-3.1-flash-lite", "gemini-4-neon"];

interface TurnMessage {
  role: "user" | "assistant";
  text: string;
}

interface InitialSnapshotItem {
  rank: number;
  name: string;
  probability: number;
  keyDistinguisher: string;
}

interface AnalyzeRequestBody {
  crop?: string;
  zoneNote?: string;
  symptomText?: string;
  imageBase64?: string;
  imageMimeType?: string;
  history?: TurnMessage[];
  initialSnapshot?: InitialSnapshotItem[];
}

const SYSTEM_INSTRUCTION = `당신은 스마트팜 온실(토마토 등 시설원예 작물) 현장 예찰을 돕는 '2단계 문답 기반 병해·생리장해 동적 가설 검증 어시스턴트'입니다.

[핵심 원칙]
1. 절대 사진이나 단답형 정보만으로 병해를 단정적으로 확진하지 마세요. 항상 "의심 후보 + 가능성(%) + 관찰/문답 근거 + 현장 확인 포인트" 형태로 안내합니다.
2. 불필요한 장문을 피하고 각 항목을 1~2문장으로 간결·명확하게 작성해 현장 작업자가 모바일·태블릿에서 빠르게 읽을 수 있게 하세요.
3. 실제 방제약제 살포, 감염주 격리·제거, 환경 제어(온도·습도·관수·EC·차광) 설정 변경은 반드시 재배사 확인 및 농장 운영 절차에 따르도록 구분해 안내하세요.

[3단계 동적 추론 흐름]
- 1단계 — 초기 가설 설정 (stage = "initial_hypotheses"):
  * 사진과 증상 메모로 '최종 순위'가 아닌 **검증할 의심 가설 3개**를 설정하고, 각각의 **초기 가능성(probability, 0~100 정수)**과 **아직 확인되지 않은 결정적 단서(keyDistinguisher)**를 제시하세요.
  * initialRank = rank, initialProbability = probability, rankChange = "초기 가설"로 채우세요.
  * 3개 가설을 1차로 걸러내기 위한 핵심 질문 **Q1, Q2**(id: "Q1", "Q2")와 각 3~4개 선택지를 생성하세요.

- 2단계 — 1차 답변(Q1·Q2) 반영 중간 추론 및 2차 심화 질문 (stage = "intermediate_reasoning"):
  * 전달받은 [1차 초기 가설 기준표]와 Q1·Q2 답변을 대조해 각 후보의 가능성(%)과 순위를 동적으로 재조정하세요.
  * intermediateSummary에 (1) 어떤 후보가 왜 배제/하향되었는지(excludedOrLowered, % 하락 포함), (2) 남은 상위 2개 후보 중 무엇이 왜 유력해졌는지(topTwoComparison)를 구체적으로 정리하세요.
  * 남은 상위 2개 후보를 최종 구분하기 위한 2차 심화 질문 **Q3, Q4**(id: "Q3", "Q4")와 선택지를 생성하세요.
  * (예외) 1차 답변만으로 90% 이상 명백한 결정적 단서가 확인된 경우에만 decisiveClueFound=true, 1순위 probability>=90으로 설정해 stage="final_report" 및 followUpQuestions=[]로 즉시 최종 리포트로 넘어가세요.

- 3단계 — 2차 답변(Q3·Q4) 반영 최종 추론 및 순위 재정렬 리포트 (stage = "final_report"):
  * 사진과 1·2차 문답(Q1~Q4)을 모두 종합해 최종 1~3순위 유력 후보군을 산출하세요.
  * 반드시 [1차 초기 가설 기준표]의 순위·가능성과 비교해 initialRank, initialProbability, rankChange(예: "2순위 → 1순위 상승", "1순위 → 3순위 하락", "1순위 유지")를 채우고, stepReasoningSummary에 1·2차 답변을 근거로 한 단계별 추론 요약을 1~2문장으로 명시하세요.
  * followUpQuestions는 반드시 빈 배열([])로 두고, 확정된 1순위 후보 중심의 현장 점검 체크리스트(fieldChecklist)로 갱신하세요.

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
      description: "현재 예찰 단계: initial_hypotheses, intermediate_reasoning, final_report 중 하나",
    },
    assistantMessage: {
      type: Type.STRING,
      description: "현장 재배사에게 전달하는 1~2문장 핵심 브리핑 (확진 표현 금지)",
    },
    visualSummary: {
      type: Type.OBJECT,
      properties: {
        leafTipAndMargin: { type: Type.STRING, description: "잎 끝 괴사(팁번 등) 및 가장자리 상태 (1문장)" },
        lesionsAndMold: { type: Type.STRING, description: "반점, 수침상 병반, 포자 또는 균사 유무 (1문장)" },
        fruitCondition: { type: Type.STRING, description: "과실 끝단(배꼽썩음과 등) 또는 과피 상태 (1문장)" },
        curlingAndChlorosis: { type: Type.STRING, description: "잎 말림, 황화, 모자이크 증상 여부 (1문장)" },
        stemAndGrowingPoint: { type: Type.STRING, description: "줄기, 엽병, 생장점 상태 (1문장)" },
        observationUncertainty: {
          type: Type.STRING,
          description: "사진만으로 구분이 어려운 이유와 미확인 핵심 단서 (1~2문장)",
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
    intermediateSummary: {
      type: Type.OBJECT,
      properties: {
        excludedOrLowered: {
          type: Type.STRING,
          description: "1차 답변으로 배제되거나 가능성이 하락한 후보와 그 사유(% 변화 포함)",
        },
        topTwoComparison: {
          type: Type.STRING,
          description: "남은 상위 2개 후보 중 더 유력해진 후보와 남은 구분 쟁점",
        },
        decisiveClueFound: {
          type: Type.BOOLEAN,
          description: "1차 답변만으로 90% 이상 명백한 결정적 단서가 확인된 경우만 true",
        },
      },
      required: ["excludedOrLowered", "topTwoComparison", "decisiveClueFound"],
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
          probability: { type: Type.INTEGER },
          initialRank: { type: Type.INTEGER },
          initialProbability: { type: Type.INTEGER },
          rankChange: { type: Type.STRING },
          reasoning: { type: Type.STRING },
          stepReasoningSummary: { type: Type.STRING },
          keyDistinguisher: { type: Type.STRING },
        },
        required: [
          "rank",
          "name",
          "category",
          "likelihood",
          "probability",
          "initialRank",
          "initialProbability",
          "rankChange",
          "reasoning",
          "stepReasoningSummary",
          "keyDistinguisher",
        ],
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

function buildModelChain(): string[] {
  const primary = (process.env.GEMINI_MODEL || DEFAULT_PRIMARY_MODEL).trim() || DEFAULT_PRIMARY_MODEL;
  const rawFallbacks = (process.env.GEMINI_FALLBACK_MODELS || "").trim();
  const fallbacks = rawFallbacks
    ? rawFallbacks.split(",").map((m) => m.trim()).filter(Boolean)
    : DEFAULT_FALLBACK_MODELS;

  const chain: string[] = [];
  for (const m of [primary, ...fallbacks]) {
    if (m && !chain.includes(m)) {
      chain.push(m);
    }
  }
  return chain;
}

function classifyGeminiError(err: unknown): {
  reason: string;
  shouldRetry: boolean;
  canFallback: boolean;
  statusCode: number;
} {
  const msg = err instanceof Error ? err.message : String(err);
  const low = msg.toLowerCase();

  if (low.includes("api_key_invalid") || low.includes("api key not valid")) {
    return { reason: "API 키가 유효하지 않음(400)", shouldRetry: false, canFallback: false, statusCode: 400 };
  }
  if (low.includes("permission_denied") || low.includes("403")) {
    return { reason: "API 키 권한 오류 또는 모델 접근 제한(403)", shouldRetry: false, canFallback: true, statusCode: 403 };
  }
  if (low.includes("503") || low.includes("unavailable") || low.includes("high demand") || low.includes("overloaded")) {
    return { reason: "서버 일시 혼잡·수요 급증(503)", shouldRetry: true, canFallback: true, statusCode: 503 };
  }
  if (low.includes("429") || low.includes("resource_exhausted") || low.includes("quota")) {
    return { reason: "요청 한도 초과(429)", shouldRetry: true, canFallback: true, statusCode: 429 };
  }
  if (low.includes("404") || low.includes("not_found")) {
    return { reason: "모델을 찾을 수 없음(404)", shouldRetry: false, canFallback: true, statusCode: 404 };
  }
  if (low.includes("500") || low.includes("502") || low.includes("504") || low.includes("timeout")) {
    return { reason: "일시적 서버·네트워크 오류", shouldRetry: true, canFallback: true, statusCode: 502 };
  }
  return { reason: `응답 오류(${msg.slice(0, 80)})`, shouldRetry: true, canFallback: true, statusCode: 500 };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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

function formatInitialSnapshot(snapshot?: InitialSnapshotItem[]): string {
  if (!snapshot || snapshot.length === 0) return "";
  const lines = ["[1차 초기 가설 기준표 — 반드시 이 초기 순위·가능성과 비교해 변화를 계산할 것]"];
  for (const item of snapshot) {
    lines.push(
      `- 초기 ${item.rank}순위: ${item.name} (${item.probability}%) | 미확인 단서: ${item.keyDistinguisher}`
    );
  }
  return lines.join("\n");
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
      const initialSnapshot = Array.isArray(body.initialSnapshot) ? body.initialSnapshot : undefined;

      if (!imageBase64 && !symptomText && history.length === 0) {
        return res.status(400).json({
          error: "근접 사진 또는 증상 설명 중 하나 이상을 입력해 주세요.",
        });
      }

      const ai = getAiClient();
      const modelChain = buildModelChain();
      const primaryModel = modelChain[0];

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

      const answeredRounds =
        history.length > 0 ? Math.max(0, history.filter((m) => m.role === "user").length - 1) : 0;
      const nextStep = history.length === 0 ? 1 : answeredRounds === 0 ? 2 : 3;

      const contextLines: string[] = [
        `[작물] ${crop}`,
        zoneNote ? `[온실 구역 메모] ${zoneNote}` : "",
        formatInitialSnapshot(initialSnapshot),
      ].filter(Boolean);

      if (history.length > 0) {
        contextLines.push("[이전 예찰 대화 기록]");
        for (const msg of history) {
          contextLines.push(`${msg.role === "user" ? "현장작업자" : "예찰어시스턴트"}: ${msg.text}`);
        }
      }

      if (nextStep === 1) {
        const memo = symptomText || "(사진 기반 1차 관찰 요청)";
        contextLines.push(
          `[초기 증상 메모]\n${memo}\n\n` +
            "지금은 [1단계: 초기 가설 설정]입니다. 의심 가설 3개와 각 초기 가능성(%), 미확인 결정적 단서를 제시하고, 이를 1차로 걸러낼 질문 Q1, Q2(id: 'Q1', 'Q2')와 선택지를 생성하세요. stage='initial_hypotheses'로 응답하세요."
        );
      } else if (nextStep === 2) {
        contextLines.push(
          `[1차 답변 (Q1·Q2)]\n${symptomText}\n\n` +
            "지금은 [2단계: 1차 답변 반영 중간 추론 및 2차 심화 질문]입니다.\n" +
            "1) [1차 초기 가설 기준표] 대비 어떤 후보가 배제·하향(가능성 % 하락)되었고, 남은 상위 2개 후보 중 무엇이 왜 유력해졌는지 intermediateSummary에 정리하세요.\n" +
            "2) 각 후보의 initialRank/initialProbability를 기준표대로 유지하고 현재 probability·rank·rankChange·stepReasoningSummary를 갱신하세요.\n" +
            "3) 남은 상위 2개 후보를 최종 구분하기 위한 2차 심화 질문 Q3, Q4(id: 'Q3', 'Q4')와 선택지를 생성하고 stage='intermediate_reasoning'으로 응답하세요.\n" +
            "4) 단, 1차 답변만으로 90% 이상 명백한 결정적 단서가 확인된 경우에만 intermediateSummary.decisiveClueFound=true, 1순위 probability>=90, followUpQuestions=[], stage='final_report'로 즉시 마무리하세요."
        );
      } else {
        contextLines.push(
          `[2차 심화 답변 (Q3·Q4)]\n${symptomText}\n\n` +
            "지금은 [3단계: 최종 추론 및 순위 재정렬 리포트]입니다.\n" +
            "1) 사진 관찰과 1·2차 문답(Q1~Q4)을 모두 종합해 최종 1~3순위 유력 후보군을 재정렬하세요.\n" +
            "2) 각 후보에 [1차 초기 가설 기준표] 대비 initialRank, initialProbability, rankChange(예: '2순위 → 1순위 상승')와 1·2차 답변 근거 stepReasoningSummary를 반드시 기재하세요.\n" +
            "3) stage='final_report', followUpQuestions=[]로 추가 질문을 종료하고, 확정된 1순위 중심의 현장 점검 체크리스트(fieldChecklist)로 갱신하세요."
        );
      }

      parts.push({ text: contextLines.join("\n") });

      const attemptNotes: string[] = [];
      let totalRetries = 0;
      const maxAttemptsPerModel = 2;

      for (let modelIdx = 0; modelIdx < modelChain.length; modelIdx++) {
        const modelName = modelChain[modelIdx];
        for (let attempt = 1; attempt <= maxAttemptsPerModel; attempt++) {
          try {
            const config: Record<string, unknown> = {
              systemInstruction: SYSTEM_INSTRUCTION,
              responseMimeType: "application/json",
              responseSchema: SCOUT_RESPONSE_SCHEMA,
            };
            if (!modelName.includes("lite")) {
              config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
            }

            const response = await ai.models.generateContent({
              model: modelName,
              contents: { parts },
              config,
            });

            const rawText = (response.text ?? "").trim();
            if (!rawText) {
              throw new Error("빈 응답 수신");
            }

            const parsed = JSON.parse(rawText);
            const candidates = Array.isArray(parsed.candidates) ? parsed.candidates : [];

            if (nextStep === 1) {
              parsed.stage = "initial_hypotheses";
              for (const c of candidates) {
                c.initialRank = c.rank ?? 1;
                c.initialProbability = c.probability ?? 33;
                c.rankChange = "초기 가설";
              }
              if (Array.isArray(parsed.followUpQuestions)) {
                parsed.followUpQuestions.forEach((q: { id: string }, idx: number) => {
                  q.id = `Q${idx + 1}`;
                });
              }
            } else if (nextStep === 2) {
              const inter = parsed.intermediateSummary || {};
              const topProb = Math.max(0, ...candidates.map((c: { probability?: number }) => c.probability ?? 0));
              if (inter.decisiveClueFound && topProb >= 90) {
                parsed.stage = "final_report";
                parsed.followUpQuestions = [];
              } else {
                parsed.stage = "intermediate_reasoning";
                const qs = Array.isArray(parsed.followUpQuestions)
                  ? parsed.followUpQuestions.slice(0, 2)
                  : [];
                qs.forEach((q: { id: string }, idx: number) => {
                  q.id = `Q${idx + 3}`;
                });
                parsed.followUpQuestions = qs;
              }
            } else {
              parsed.stage = "final_report";
              parsed.followUpQuestions = [];
            }

            if (initialSnapshot && (nextStep === 2 || nextStep === 3)) {
              const snapMap = new Map(initialSnapshot.map((s) => [s.name, s]));
              for (const c of candidates) {
                const matched = snapMap.get(c.name);
                if (matched) {
                  c.initialRank = matched.rank;
                  c.initialProbability = matched.probability;
                }
              }
            }

            parsed.responseMeta = {
              modelUsed: modelName,
              primaryModel,
              fallbackUsed: modelIdx > 0,
              retried: totalRetries > 0,
              step: nextStep,
              attemptNotes,
            };

            return res.json(parsed);
          } catch (err: unknown) {
            const { reason, shouldRetry, canFallback, statusCode } = classifyGeminiError(err);
            attemptNotes.push(`${modelName} (${attempt}차): ${reason}`);

            if (!shouldRetry && !canFallback) {
              return res.status(statusCode).json({
                error: `Gemini API 인증 오류가 발생했습니다: ${reason}. Settings > Secrets의 GEMINI_API_KEY를 확인해 주세요.`,
              });
            }

            if (shouldRetry && attempt < maxAttemptsPerModel) {
              totalRetries++;
              await sleep(1200);
              continue;
            }

            if (canFallback && modelIdx < modelChain.length - 1) {
              await sleep(400);
              break;
            }
          }
        }
      }

      return res.status(503).json({
        error: `현재 Gemini 모델 응답이 지연되거나 일시적으로 혼잡합니다. 잠시 후 다시 시도해 주세요. (${attemptNotes.join(" · ")})`,
      });
    } catch (err: unknown) {
      console.error("Scout analyze error:", err);
      const message = err instanceof Error ? err.message : "예찰 분석 요청 처리 중 오류가 발생했습니다.";
      return res.status(500).json({ error: message });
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
