export type ScoutStage = "initial_hypotheses" | "intermediate_reasoning" | "final_report";

export type CandidateCategory =
  | "생리장해"
  | "곰팡이·세균 병해"
  | "바이러스·해충"
  | "환경·영양 스트레스";

export type CandidateLikelihood = "유력" | "가능성 있음" | "낮음";

export interface InitialSnapshotItem {
  rank: number;
  name: string;
  probability: number;
  keyDistinguisher: string;
}

export interface IntermediateSummary {
  excludedOrLowered: string;
  topTwoComparison: string;
  decisiveClueFound: boolean;
}

export interface CandidateItem {
  rank: number;
  name: string;
  category: CandidateCategory | string;
  likelihood: CandidateLikelihood | string;
  probability: number;
  initialRank: number;
  initialProbability: number;
  rankChange: string;
  reasoning: string;
  stepReasoningSummary: string;
  keyDistinguisher: string;
}

export interface VisualSummary {
  leafTipAndMargin: string;
  lesionsAndMold: string;
  fruitCondition: string;
  curlingAndChlorosis: string;
  stemAndGrowingPoint: string;
  observationUncertainty: string;
}

export interface FollowUpQuestion {
  id: string;
  question: string;
  options: string[];
}

export interface ChecklistItem {
  target: string;
  action: string;
  doneHint: string;
}

export interface SafeActionGuidance {
  immediateSafeSteps: string[];
  growerVerificationRequired: string;
}

export interface ResponseMeta {
  modelUsed: string;
  primaryModel: string;
  fallbackUsed: boolean;
  retried: boolean;
  step: number;
  attemptNotes: string[];
}

export interface ScoutResponse {
  stage: ScoutStage;
  assistantMessage: string;
  visualSummary: VisualSummary;
  intermediateSummary?: IntermediateSummary | null;
  candidates: CandidateItem[];
  followUpQuestions: FollowUpQuestion[];
  fieldChecklist: ChecklistItem[];
  safeActionGuidance: SafeActionGuidance;
  responseMeta?: ResponseMeta;
}

export interface TurnMessage {
  role: "user" | "assistant";
  text: string;
  timestamp: string;
}

export interface SamplePreset {
  id: string;
  title: string;
  crop: string;
  zoneHint: string;
  symptomHint: string;
  imageUrl: string;
}

export const CROP_OPTIONS = ["토마토", "방울토마토", "파프리카", "딸기", "오이·기타"] as const;

export const SAMPLE_PRESETS: SamplePreset[] = [
  {
    id: "tipburn",
    title: "상단 잎 끝 마름",
    crop: "토마토",
    zoneHint: "2동 중앙 상부 신엽",
    symptomHint: "신엽 잎 끝이 갈색으로 마르며 안쪽으로 살짝 말려 있습니다.",
    imageUrl: "/src/assets/images/sample_tipburn_leaf_1796264895781.jpg",
  },
  {
    id: "gray_mold",
    title: "줄기·엽병 곰팡이",
    crop: "토마토",
    zoneHint: "1동 외벽 측 창가",
    symptomHint: "줄기 분지 부위가 무르면서 회갈색 털 같은 포자가 보입니다.",
    imageUrl: "/src/assets/images/sample_gray_mold_1796264895736.jpg",
  },
  {
    id: "blossom_end_rot",
    title: "과실 끝단 흑변",
    crop: "토마토",
    zoneHint: "3동 3화방 비대기 과실",
    symptomHint: "초록색 과실 아래쪽 끝단이 검게 함몰되며 가죽처럼 단단합니다.",
    imageUrl: "/src/assets/images/sample_blossom_end_rot_1796264896288.jpg",
  },
];
