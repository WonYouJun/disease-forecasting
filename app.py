from __future__ import annotations

import io
import json
import os
import time
from datetime import datetime
from pathlib import Path
from typing import Any

import streamlit as st
from google import genai
from google.genai import types
from PIL import Image
from pydantic import BaseModel, Field

BASE_DIR = Path(__file__).resolve().parent

CROP_OPTIONS = ["토마토", "방울토마토", "파프리카", "딸기", "오이·기타"]

SAMPLE_PRESETS = [
    {
        "id": "tipburn",
        "title": "상단 잎 끝 마름",
        "crop": "토마토",
        "zone_hint": "2동 중앙 상부 신엽",
        "symptom_hint": "신엽 잎 끝이 갈색으로 마르며 안쪽으로 살짝 말려 있습니다.",
        "rel_path": "src/assets/images/sample_tipburn_leaf_1796264895781.jpg",
    },
    {
        "id": "gray_mold",
        "title": "줄기·엽병 곰팡이",
        "crop": "토마토",
        "zone_hint": "1동 외벽 측 창가",
        "symptom_hint": "줄기 분지 부위가 무르면서 회갈색 털 같은 포자가 보입니다.",
        "rel_path": "src/assets/images/sample_gray_mold_1796264895736.jpg",
    },
    {
        "id": "blossom_end_rot",
        "title": "과실 끝단 흑변",
        "crop": "토마토",
        "zone_hint": "3동 3화방 비대기 과실",
        "symptom_hint": "초록색 과실 아래쪽 끝단이 검게 함몰되며 가죽처럼 단단합니다.",
        "rel_path": "src/assets/images/sample_blossom_end_rot_1796264896288.jpg",
    },
]

SYSTEM_INSTRUCTION = """당신은 스마트팜 온실(토마토 등 시설원예 작물) 현장 예찰을 돕는 '2단계 문답 기반 병해·생리장해 동적 가설 검증 어시스턴트'입니다.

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

[응답 제약]
- category 값은 다음 중 하나: "생리장해" | "곰팡이·세균 병해" | "바이러스·해충" | "환경·영양 스트레스"
- likelihood 값은 다음 중 하나: "유력" | "가능성 있음" | "낮음"
"""


class VisualSummary(BaseModel):
    leafTipAndMargin: str = Field(description="잎 끝 괴사(팁번 등) 및 가장자리 상태 (1문장)")
    lesionsAndMold: str = Field(description="반점, 수침상 병반, 포자 또는 균사 유무 (1문장)")
    fruitCondition: str = Field(description="과실 끝단(배꼽썩음과 등) 또는 과피 상태 (1문장)")
    curlingAndChlorosis: str = Field(description="잎 말림, 황화, 모자이크 증상 여부 (1문장)")
    stemAndGrowingPoint: str = Field(description="줄기, 엽병, 생장점 상태 (1문장)")
    observationUncertainty: str = Field(description="사진만으로 구분이 어려운 이유와 미확인 핵심 단서 (1~2문장)")


class IntermediateSummary(BaseModel):
    excludedOrLowered: str = Field(description="1차 답변으로 배제되거나 가능성이 하락한 후보와 그 사유(% 변화 포함)")
    topTwoComparison: str = Field(description="남은 상위 2개 후보 중 더 유력해진 후보와 남은 구분 쟁점")
    decisiveClueFound: bool = Field(
        default=False,
        description="1차 답변만으로 90% 이상 명백한 결정적 단서가 확인되어 2차 질문 없이 최종 리포트로 직행할 수 있는 경우만 true",
    )


class CandidateItem(BaseModel):
    rank: int
    name: str
    category: str
    likelihood: str
    probability: int = Field(description="현재 단계 추정 가능성(0~100 정수)")
    initialRank: int = Field(description="1차 초기 가설 설정 당시 순위(1~3)")
    initialProbability: int = Field(description="1차 초기 가설 설정 당시 가능성(0~100 정수)")
    rankChange: str = Field(description="초기 대비 변화 요약 (예: '초기 가설', '2순위 → 1순위 상승', '1순위 → 3순위 하락')")
    reasoning: str = Field(description="현재까지의 관찰·문답 근거 요약 (1~2문장)")
    stepReasoningSummary: str = Field(description="1·2차 답변에 따른 단계별 가능성 변화 추론 요약 (1~2문장)")
    keyDistinguisher: str = Field(description="미확인 결정적 단서 또는 최종 구분 포인트 (1문장)")


class FollowUpQuestion(BaseModel):
    id: str = Field(description="질문 ID: 1차는 Q1, Q2 / 2차는 Q3, Q4")
    question: str
    options: list[str]


class ChecklistItem(BaseModel):
    target: str
    action: str
    doneHint: str


class SafeActionGuidance(BaseModel):
    immediateSafeSteps: list[str]
    growerVerificationRequired: str


class ScoutResponse(BaseModel):
    stage: str = Field(description="initial_hypotheses | intermediate_reasoning | final_report 중 하나")
    assistantMessage: str = Field(description="현장 재배사에게 전달하는 1~2문장 핵심 요약")
    visualSummary: VisualSummary
    intermediateSummary: IntermediateSummary | None = Field(
        default=None,
        description="2단계(1차 답변 후) 또는 3단계(최종)에서 후보 배제·상승 경과 요약",
    )
    candidates: list[CandidateItem]
    followUpQuestions: list[FollowUpQuestion]
    fieldChecklist: list[ChecklistItem]
    safeActionGuidance: SafeActionGuidance


def resolve_candidate_path(relative_candidates: list[str]) -> Path | None:
    search_roots = [BASE_DIR, BASE_DIR.parent, Path.cwd()]
    for root in search_roots:
        for rel in relative_candidates:
            candidate = (root / rel).resolve()
            if candidate.exists() and candidate.is_file():
                return candidate
    return None


def resolve_sample_image(rel_path: str) -> Path | None:
    filename = Path(rel_path).name
    return resolve_candidate_path(
        [
            rel_path,
            f"dist/{rel_path}",
            f"assets/images/{filename}",
            f"src/assets/images/{filename}",
        ]
    )


def get_secret(name: str, default: str = "") -> str:
    try:
        if name in st.secrets:
            val = st.secrets[name]
            if isinstance(val, str) and val.strip():
                return val.strip()
    except Exception:
        pass
    return os.getenv(name, default).strip()


def prepare_image_bytes(raw_bytes: bytes, max_side: int = 1280) -> tuple[bytes, str]:
    with Image.open(io.BytesIO(raw_bytes)) as img:
        rgb_img = img.convert("RGB")
        width, height = rgb_img.size
        if max(width, height) > max_side:
            if width >= height:
                new_size = (max_side, int(height * max_side / width))
            else:
                new_size = (int(width * max_side / height), max_side)
            rgb_img = rgb_img.resize(new_size, Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        rgb_img.save(buf, format="JPEG", quality=86)
        return buf.getvalue(), "image/jpeg"


# 빠른 응답(Flash 계열) 우선 호출 및 폴백
DEFAULT_PRIMARY_MODEL = "gemini-4-hydrogen"
DEFAULT_FALLBACK_MODELS = ["gemini-3.1-flash-lite", "gemini-4-neon"]


def build_model_chain() -> list[str]:
    primary = get_secret("GEMINI_MODEL", DEFAULT_PRIMARY_MODEL) or DEFAULT_PRIMARY_MODEL
    raw_fallbacks = get_secret("GEMINI_FALLBACK_MODELS", "")
    if raw_fallbacks:
        fallbacks = [m.strip() for m in raw_fallbacks.split(",") if m.strip()]
    else:
        fallbacks = list(DEFAULT_FALLBACK_MODELS)

    chain: list[str] = []
    for m in [primary, *fallbacks]:
        if m and m not in chain:
            chain.append(m)
    return chain


def classify_gemini_error(exc: Exception) -> tuple[str, bool, bool]:
    status_code = getattr(exc, "code", None) or getattr(exc, "status_code", None)
    msg = str(exc)
    low = msg.lower()

    if status_code == 400 and ("api_key_invalid" in low or "api key not valid" in low):
        return ("API 키가 유효하지 않음(400)", False, False)
    if status_code == 403 or "permission_denied" in low:
        return ("API 키 권한 오류 또는 모델 접근 제한(403)", False, True)
    if status_code == 503 or "503" in low or "unavailable" in low or "high demand" in low or "overloaded" in low:
        return ("서버 일시 혼잡·수요 급증(503)", True, True)
    if status_code == 429 or "429" in low or "resource_exhausted" in low or "quota" in low:
        return ("요청 한도 초과(429)", True, True)
    if status_code in (500, 502, 504) or any(code in low for code in ("500", "502", "504", "timeout", "timed out", "connection")):
        return ("일시적 서버·네트워크 오류", True, True)
    if status_code == 404 or "404" in low or "not_found" in low:
        return ("모델을 찾을 수 없음(404)", False, True)
    return (f"응답 오류({msg[:80]})", True, True)


def build_generate_config(model_name: str) -> types.GenerateContentConfig:
    kwargs: dict[str, Any] = {
        "system_instruction": SYSTEM_INSTRUCTION,
        "response_mime_type": "application/json",
        "response_schema": ScoutResponse,
    }
    thinking_cfg_cls = getattr(types, "ThinkingConfig", None)
    if thinking_cfg_cls is not None and "lite" not in model_name:
        try:
            thinking_level_enum = getattr(types, "ThinkingLevel", None)
            low_val = getattr(thinking_level_enum, "LOW", "LOW") if thinking_level_enum else "LOW"
            kwargs["thinking_config"] = thinking_cfg_cls(thinking_level=low_val)
        except Exception:
            pass
    return types.GenerateContentConfig(**kwargs)


def format_initial_snapshot(snapshot: list[dict[str, Any]] | None) -> str:
    if not snapshot:
        return ""
    lines = ["[1차 초기 가설 기준표 — 반드시 이 초기 순위·가능성과 비교해 변화를 계산할 것]"]
    for item in snapshot:
        lines.append(
            f"- 초기 {item.get('rank')}순위: {item.get('name')} ({item.get('probability')}%) | 미확인 단서: {item.get('keyDistinguisher', '')}"
        )
    return "\n".join(lines)


def call_gemini_scout(
    *,
    crop: str,
    zone_note: str,
    symptom_text: str,
    image_bytes: bytes | None,
    image_mime: str,
    history: list[dict[str, str]],
    initial_snapshot: list[dict[str, Any]] | None = None,
) -> tuple[dict[str, Any], dict[str, Any]]:
    api_key = get_secret("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError(
            "GEMINI_API_KEY가 설정되어 있지 않습니다. Streamlit Cloud의 App Settings → Secrets에 `GEMINI_API_KEY`를 등록해 주세요."
        )

    model_chain = build_model_chain()
    primary_model = model_chain[0]
    client = genai.Client(api_key=api_key)

    parts: list[Any] = []
    if image_bytes:
        parts.append(types.Part.from_bytes(data=image_bytes, mime_type=image_mime))

    # round_step: 1 = 초기 가설 설정, 2 = Q1·Q2 답변 후 중간 추론, 3 = Q3·Q4 답변 후 최종 리포트
    answered_rounds = max(0, sum(1 for msg in history if msg.get("role") == "user") - 1) if history else 0
    next_step = 1 if not history else (2 if answered_rounds == 0 else 3)

    context_lines = [f"[작물] {crop}"]
    if zone_note.strip():
        context_lines.append(f"[온실 구역 메모] {zone_note.strip()}")

    snapshot_block = format_initial_snapshot(initial_snapshot)
    if snapshot_block:
        context_lines.append(snapshot_block)

    if history:
        context_lines.append("[이전 예찰 대화 기록]")
        for msg in history:
            role_label = "현장작업자" if msg["role"] == "user" else "예찰어시스턴트"
            context_lines.append(f"{role_label}: {msg['text']}")

    if next_step == 1:
        memo = symptom_text.strip() or "(사진 기반 1차 관찰 요청)"
        context_lines.append(
            f"[초기 증상 메모]\n{memo}\n\n"
            "지금은 [1단계: 초기 가설 설정]입니다. "
            "의심 가설 3개와 각 초기 가능성(%), 미확인 결정적 단서를 제시하고, "
            "이를 1차로 걸러낼 질문 Q1, Q2(id: 'Q1', 'Q2')와 선택지를 생성하세요. stage='initial_hypotheses'로 응답하세요."
        )
    elif next_step == 2:
        context_lines.append(
            f"[1차 답변 (Q1·Q2)]\n{symptom_text.strip()}\n\n"
            "지금은 [2단계: 1차 답변 반영 중간 추론 및 2차 심화 질문]입니다.\n"
            "1) [1차 초기 가설 기준표] 대비 어떤 후보가 배제·하향(가능성 % 하락)되었고, 남은 상위 2개 후보 중 무엇이 왜 유력해졌는지 intermediateSummary에 정리하세요.\n"
            "2) 각 후보의 initialRank/initialProbability를 기준표대로 유지하고 현재 probability·rank·rankChange·stepReasoningSummary를 갱신하세요.\n"
            "3) 남은 상위 2개 후보를 최종 구분하기 위한 2차 심화 질문 Q3, Q4(id: 'Q3', 'Q4')와 선택지를 생성하고 stage='intermediate_reasoning'으로 응답하세요.\n"
            "4) 단, 1차 답변만으로 90% 이상 명백한 결정적 단서가 확인된 경우에만 intermediateSummary.decisiveClueFound=true, 1순위 probability>=90, followUpQuestions=[], stage='final_report'로 즉시 마무리하세요."
        )
    else:
        context_lines.append(
            f"[2차 심화 답변 (Q3·Q4)]\n{symptom_text.strip()}\n\n"
            "지금은 [3단계: 최종 추론 및 순위 재정렬 리포트]입니다.\n"
            "1) 사진 관찰과 1·2차 문답(Q1~Q4)을 모두 종합해 최종 1~3순위 유력 후보군을 재정렬하세요.\n"
            "2) 각 후보에 [1차 초기 가설 기준표] 대비 initialRank, initialProbability, rankChange(예: '2순위 → 1순위 상승')와 1·2차 답변 근거 stepReasoningSummary를 반드시 기재하세요.\n"
            "3) stage='final_report', followUpQuestions=[]로 추가 질문을 종료하고, 확정된 1순위 중심의 현장 점검 체크리스트(fieldChecklist)로 갱신하세요."
        )

    parts.append("\n".join(context_lines))

    attempt_notes: list[str] = []
    total_retries = 0
    max_attempts_per_model = 2

    for model_idx, model_name in enumerate(model_chain):
        for attempt in range(1, max_attempts_per_model + 1):
            try:
                response = client.models.generate_content(
                    model=model_name,
                    contents=parts,
                    config=build_generate_config(model_name),
                )
                raw_text = (response.text or "").strip()
                if not raw_text:
                    raise RuntimeError("빈 응답 수신")
                parsed = json.loads(raw_text)

                # 단계별 무결성 보정
                candidates = parsed.get("candidates") or []
                if next_step == 1:
                    parsed["stage"] = "initial_hypotheses"
                    for c in candidates:
                        c["initialRank"] = c.get("rank", 1)
                        c["initialProbability"] = c.get("probability", 33)
                        c["rankChange"] = "초기 가설"
                    for q_idx, q in enumerate(parsed.get("followUpQuestions") or []):
                        q["id"] = f"Q{q_idx + 1}"
                elif next_step == 2:
                    inter = parsed.get("intermediateSummary") or {}
                    top_prob = max((c.get("probability", 0) for c in candidates), default=0)
                    if inter.get("decisiveClueFound") and top_prob >= 90:
                        parsed["stage"] = "final_report"
                        parsed["followUpQuestions"] = []
                    else:
                        parsed["stage"] = "intermediate_reasoning"
                        qs = (parsed.get("followUpQuestions") or [])[:2]
                        for q_idx, q in enumerate(qs):
                            q["id"] = f"Q{q_idx + 3}"
                        parsed["followUpQuestions"] = qs
                else:
                    parsed["stage"] = "final_report"
                    parsed["followUpQuestions"] = []

                # 초기 기준표 스냅샷과 initialRank/initialProbability 정합성 보정
                if initial_snapshot and next_step in (2, 3):
                    snap_by_name = {item["name"]: item for item in initial_snapshot}
                    for c in candidates:
                        matched = snap_by_name.get(c.get("name", ""))
                        if matched:
                            c["initialRank"] = matched["rank"]
                            c["initialProbability"] = matched["probability"]

                meta = {
                    "model_used": model_name,
                    "primary_model": primary_model,
                    "fallback_used": model_idx > 0,
                    "retried": total_retries > 0,
                    "step": next_step,
                    "attempt_notes": attempt_notes,
                }
                return parsed, meta
            except Exception as exc:
                reason, should_retry, can_fallback = classify_gemini_error(exc)
                attempt_notes.append(f"{model_name} ({attempt}차): {reason}")

                if not should_retry and not can_fallback:
                    raise RuntimeError(
                        f"Gemini API 인증 오류가 발생했습니다: {reason}. Streamlit Secrets의 GEMINI_API_KEY를 확인해 주세요."
                    ) from exc

                if should_retry and attempt < max_attempts_per_model:
                    total_retries += 1
                    time.sleep(1.2)
                    continue

                if can_fallback and model_idx < len(model_chain) - 1:
                    time.sleep(0.4)
                    break

    raise RuntimeError(
        "현재 Gemini 모델 응답이 지연되거나 일시적으로 혼잡합니다. 잠시 후 다시 시도해 주세요.\n"
        + " · ".join(attempt_notes)
    )


def init_state() -> None:
    defaults = {
        "crop": "토마토",
        "zone_note": "",
        "symptom_text": "",
        "image_bytes": None,
        "image_mime": "image/jpeg",
        "image_caption": "",
        "history": [],
        "initial_snapshot": None,
        "result": None,
        "response_meta": None,
        "checklist_state": {},
        "error_msg": None,
    }
    for key, val in defaults.items():
        if key not in st.session_state:
            st.session_state[key] = val


def reset_session() -> None:
    st.session_state["zone_note"] = ""
    st.session_state["symptom_text"] = ""
    st.session_state["image_bytes"] = None
    st.session_state["image_mime"] = "image/jpeg"
    st.session_state["image_caption"] = ""
    st.session_state["history"] = []
    st.session_state["initial_snapshot"] = None
    st.session_state["result"] = None
    st.session_state["response_meta"] = None
    st.session_state["checklist_state"] = {}
    st.session_state["error_msg"] = None


def render_scouting_workspace() -> None:
    col_left, col_right = st.columns([5, 7], gap="large")

    with col_left:
        with st.container(border=True):
            st.subheader("01. 근접 사진 · 증상 입력")

            st.session_state["crop"] = st.segmented_control(
                "대상 작물",
                options=CROP_OPTIONS,
                default=st.session_state["crop"],
            ) or "토마토"

            st.session_state["zone_note"] = st.text_input(
                "발견 구역 메모 (선택)",
                value=st.session_state["zone_note"],
                placeholder="예: 2동 남측 외벽, 4번 베드 상단 신엽",
            )

            input_mode = st.radio(
                "사진 입력 방식",
                options=["파일 업로드", "카메라 촬영", "샘플 사진 사용"],
                horizontal=True,
            )

            if input_mode == "파일 업로드":
                uploaded = st.file_uploader(
                    "근접 사진 업로드 (15~30cm 거리 권장)",
                    type=["jpg", "jpeg", "png", "webp"],
                )
                if uploaded is not None:
                    img_bytes, mime = prepare_image_bytes(uploaded.getvalue())
                    st.session_state["image_bytes"] = img_bytes
                    st.session_state["image_mime"] = mime
                    st.session_state["image_caption"] = uploaded.name

            elif input_mode == "카메라 촬영":
                captured = st.camera_input("증상 부위 근접 촬영")
                if captured is not None:
                    img_bytes, mime = prepare_image_bytes(captured.getvalue())
                    st.session_state["image_bytes"] = img_bytes
                    st.session_state["image_mime"] = mime
                    st.session_state["image_caption"] = "현장 카메라 촬영 사진"

            else:
                st.caption("샘플 사진 버튼을 누르면 예시 이미지와 증상 메모가 자동으로 채워집니다.")
                sample_cols = st.columns(3)
                for idx, sample in enumerate(SAMPLE_PRESETS):
                    sample_path = resolve_sample_image(sample["rel_path"])
                    with sample_cols[idx]:
                        if sample_path:
                            st.image(str(sample_path), use_container_width=True)
                        if st.button(sample["title"], key=f"sample_btn_{sample['id']}", use_container_width=True):
                            st.session_state["crop"] = sample["crop"]
                            st.session_state["zone_note"] = sample["zone_hint"]
                            st.session_state["symptom_text"] = sample["symptom_hint"]
                            if sample_path:
                                raw = sample_path.read_bytes()
                                img_bytes, mime = prepare_image_bytes(raw)
                                st.session_state["image_bytes"] = img_bytes
                                st.session_state["image_mime"] = mime
                                st.session_state["image_caption"] = sample["title"]
                            st.rerun()

            if st.session_state["image_bytes"]:
                st.image(
                    st.session_state["image_bytes"],
                    caption=st.session_state["image_caption"] or "첨부된 근접 사진",
                    use_container_width=True,
                )
                if st.button("첨부 사진 지우기", use_container_width=True):
                    st.session_state["image_bytes"] = None
                    st.session_state["image_caption"] = ""
                    st.rerun()

            st.session_state["symptom_text"] = st.text_area(
                "현장 관찰 증상 설명",
                value=st.session_state["symptom_text"],
                placeholder="예: 상단 새잎 끝이 갈색으로 타들어가고, 최근 2일 사이 흐린 날 뒤 급격히 맑아졌습니다.",
                height=100,
            )

            can_start = bool(st.session_state["image_bytes"] or st.session_state["symptom_text"].strip())
            if st.button(
                "1차 관찰 분석 시작",
                type="primary",
                disabled=not can_start,
                use_container_width=True,
            ):
                st.session_state["error_msg"] = None
                with st.spinner("1차 의심 가설 3개와 핵심 질문을 생성하고 있습니다..."):
                    try:
                        parsed, meta = call_gemini_scout(
                            crop=st.session_state["crop"],
                            zone_note=st.session_state["zone_note"],
                            symptom_text=st.session_state["symptom_text"],
                            image_bytes=st.session_state["image_bytes"],
                            image_mime=st.session_state["image_mime"],
                            history=[],
                            initial_snapshot=None,
                        )
                        now_str = datetime.now().strftime("%H:%M")
                        user_msg = st.session_state["symptom_text"].strip() or "근접 사진 1차 예찰 요청"
                        st.session_state["history"] = [
                            {"role": "user", "text": user_msg, "time": now_str},
                            {"role": "assistant", "text": parsed["assistantMessage"], "time": now_str},
                        ]
                        st.session_state["initial_snapshot"] = [
                            {
                                "rank": c.get("rank", i + 1),
                                "name": c.get("name", ""),
                                "probability": c.get("probability", 33),
                                "keyDistinguisher": c.get("keyDistinguisher", ""),
                            }
                            for i, c in enumerate(parsed.get("candidates", []))
                        ]
                        st.session_state["result"] = parsed
                        st.session_state["response_meta"] = meta
                        st.session_state["checklist_state"] = {}
                    except Exception as exc:
                        st.session_state["error_msg"] = str(exc)
                st.rerun()

        # 2단계·3단계 멀티턴 핵심 단서 질문 패널
        result = st.session_state["result"]
        if result:
            with st.container(border=True):
                stage = result.get("stage", "initial_hypotheses")
                step_hint = (
                    "1차 핵심 질문 (Q1·Q2)"
                    if stage == "initial_hypotheses"
                    else ("2차 심화 질문 (Q3·Q4)" if stage == "intermediate_reasoning" else "추론 완료")
                )
                st.subheader(f"02. 핵심 단서 추가 질문 · {step_hint}")

                for turn in st.session_state["history"]:
                    speaker = "예찰 어시스턴트" if turn["role"] == "assistant" else "현장 입력"
                    st.markdown(f"**{speaker}** · `{turn['time']}`")
                    st.write(turn["text"])
                    st.divider()

                questions = result.get("followUpQuestions", [])
                if questions:
                    selected_answers: list[str] = []
                    for q_idx, q in enumerate(questions):
                        q_label = q.get("id") or f"Q{q_idx + 1}"
                        q_key = f"q_pick_{len(st.session_state['history'])}_{q_label}"
                        st.markdown(f"**{q_label}. {q['question']}**")
                        picked = st.multiselect(
                            "해당되는 단서를 선택하세요",
                            options=q.get("options", []),
                            key=q_key,
                            label_visibility="collapsed",
                            placeholder="보기에서 1개 이상 선택",
                        )
                        if picked:
                            selected_answers.append(f"[{q_label}] {q['question']} → {', '.join(picked)}")

                    extra_note = st.text_input(
                        "추가 관찰 메모 (선택)",
                        key=f"extra_note_{len(st.session_state['history'])}",
                        placeholder="예: 야간 습도 90% 이상 지속, 옆줄에도 2주 발견",
                    )
                    if extra_note.strip():
                        selected_answers.append(f"추가 현장 메모: {extra_note.strip()}")

                    btn_label = (
                        "1차 답변 제출 · 중간 추론 보기"
                        if stage == "initial_hypotheses"
                        else "2차 답변 제출 · 최종 순위 도출"
                    )
                    spinner_msg = (
                        "1차 답변을 반영해 가설을 걸러내고 2차 심화 질문을 생성 중입니다..."
                        if stage == "initial_hypotheses"
                        else "1·2차 문답을 종합해 최종 순위와 체크리스트를 산출 중입니다..."
                    )

                    if st.button(
                        btn_label,
                        type="primary",
                        disabled=len(selected_answers) == 0,
                        use_container_width=True,
                    ):
                        combined_answer = "\n".join(selected_answers)
                        st.session_state["error_msg"] = None
                        with st.spinner(spinner_msg):
                            try:
                                parsed, meta = call_gemini_scout(
                                    crop=st.session_state["crop"],
                                    zone_note=st.session_state["zone_note"],
                                    symptom_text=combined_answer,
                                    image_bytes=st.session_state["image_bytes"],
                                    image_mime=st.session_state["image_mime"],
                                    history=st.session_state["history"],
                                    initial_snapshot=st.session_state.get("initial_snapshot"),
                                )
                                now_str = datetime.now().strftime("%H:%M")
                                st.session_state["history"].extend(
                                    [
                                        {"role": "user", "text": combined_answer, "time": now_str},
                                        {"role": "assistant", "text": parsed["assistantMessage"], "time": now_str},
                                    ]
                                )
                                st.session_state["result"] = parsed
                                st.session_state["response_meta"] = meta
                                st.session_state["checklist_state"] = {}
                            except Exception as exc:
                                st.session_state["error_msg"] = str(exc)
                        st.rerun()
                else:
                    st.success(
                        "1·2차 가설 검증이 완료되었습니다. 오른쪽 **유력 의심 후보군(최종 리포트)**과 **현장 점검 체크리스트**를 확인해 주세요."
                    )

    with col_right:
        if st.session_state["error_msg"]:
            st.error(st.session_state["error_msg"])

        result = st.session_state["result"]
        if not result:
            with st.container(border=True):
                st.caption("스마트팜 온실 현장 예찰 어시스턴트")
                st.header("안녕하세요. 온실 작물 병해·생리장해 1차 선별을 도와드립니다.")
                st.write(
                    "사진만으로 단정적인 확진을 내리지 않고, **초기 가설 3개 설정** → **1차 핵심 문답(Q1·Q2) 중간 추론** → **2차 심화 문답(Q3·Q4) 최종 순위 재정렬** 순서로 후보군을 좁혀 현장 점검 포인트를 안내합니다."
                )
                st.divider()
                c1, c2, c3 = st.columns(3)
                with c1:
                    st.markdown("**01. 초기 가설 3개**")
                    st.caption("초기 가능성(%)과 미확인 결정적 단서, Q1·Q2를 제시합니다.")
                with c2:
                    st.markdown("**02. 중간 추론·Q3·Q4**")
                    st.caption("배제/하향 후보와 상위 2개 쟁점을 짚고 심화 질문을 만듭니다.")
                with c3:
                    st.markdown("**03. 최종 순위·점검표**")
                    st.caption("초기 대비 순위·% 변화와 1순위 중심 현장 점검표를 정리합니다.")

            with st.container(border=True):
                st.markdown("**테스트 시작 방법**")
                st.markdown(
                    "1. 왼쪽에서 증상 부위 근접 사진을 업로드하거나 카메라로 촬영해 주세요.\n"
                    "2. 바로 테스트하려면 **샘플 사진 사용** 탭에서 3가지 예시 중 하나를 선택하세요.\n"
                    "3. 사진이 없을 경우 증상 설명만 텍스트로 입력해도 1차 가설 설정을 시작할 수 있습니다."
                )
        else:
            stage = result.get("stage", "initial_hypotheses")
            stage_map = {
                "initial_hypotheses": "1단계 · 초기 의심 가설 3개",
                "intermediate_reasoning": "2단계 · 중간 추론 및 2차 심화",
                "final_report": "3단계 · 최종 순위 재정렬 리포트",
            }
            meta = st.session_state.get("response_meta") or {}
            if meta.get("fallback_used"):
                st.info(
                    f"기본 모델({meta.get('primary_model')}) 일시 혼잡으로 대체 모델 `{meta.get('model_used')}`로 자동 전환해 응답했습니다."
                )
            elif meta.get("retried"):
                st.info(
                    f"일시적 응답 지연 후 재시도를 거쳐 `{meta.get('model_used')}` 모델로 정상 응답했습니다."
                )

            # 중간 추론 결과 요약 카드 (2단계 또는 3단계에서 표시)
            inter = result.get("intermediateSummary")
            if inter and stage in ("intermediate_reasoning", "final_report"):
                with st.container(border=True):
                    header_text = (
                        "중간 추론 결과 (1차 답변 반영)"
                        if stage == "intermediate_reasoning"
                        else "단계별 추론 경과 요약"
                    )
                    st.markdown(f"### {header_text}")
                    i1, i2 = st.columns(2)
                    with i1:
                        st.markdown("**배제·하향 조정 후보**")
                        st.write(inter.get("excludedOrLowered", ""))
                    with i2:
                        st.markdown("**상위 2개 후보 비교 · 유력 사유**")
                        st.write(inter.get("topTwoComparison", ""))
                    if stage == "final_report" and inter.get("decisiveClueFound"):
                        st.info("1차 답변에서 90% 이상 명백한 결정적 단서가 확인되어 즉시 최종 리포트로 전환했습니다.")

            with st.container(border=True):
                section_title = (
                    "검증할 초기 의심 가설 3개"
                    if stage == "initial_hypotheses"
                    else "유력 의심 후보군"
                )
                st.markdown(f"### {section_title} · `{stage_map.get(stage, '예찰 분석')}`")
                if meta.get("model_used"):
                    st.caption(f"응답 모델: {meta['model_used']}")
                st.write(result["assistantMessage"])
                st.divider()

                for item in result.get("candidates", []):
                    prob = item.get("probability", 0)
                    init_rank = item.get("initialRank", item.get("rank", 1))
                    init_prob = item.get("initialProbability", prob)
                    rank_change = item.get("rankChange", "")

                    if stage == "initial_hypotheses":
                        title_line = (
                            f"**가설 {item['rank']}. {item['name']}** — "
                            f"{item['category']} · 초기 가능성 **{prob}%** ({item['likelihood']})"
                        )
                    else:
                        prob_delta = f"{init_prob}% → {prob}%"
                        change_badge = f" · {rank_change}" if rank_change else ""
                        title_line = (
                            f"**{item['rank']}순위. {item['name']}** — "
                            f"{item['category']} · **{prob}%** ({prob_delta}{change_badge}) · {item['likelihood']}"
                        )

                    st.markdown(title_line)
                    st.write(item.get("reasoning", ""))
                    if stage != "initial_hypotheses" and item.get("stepReasoningSummary"):
                        st.markdown(f"**단계별 추론:** {item['stepReasoningSummary']}")
                    clue_prefix = (
                        "미확인 결정적 단서"
                        if stage == "initial_hypotheses"
                        else "구분 포인트"
                    )
                    st.caption(f"{clue_prefix}: {item.get('keyDistinguisher', '')}")
                    st.divider()

            with st.container(border=True):
                st.markdown("### 시각 관찰 요약 및 판별 한계")
                vs = result["visualSummary"]
                v1, v2 = st.columns(2)
                with v1:
                    st.markdown(f"**잎 끝·가장자리 (팁번 등)**\n\n{vs['leafTipAndMargin']}")
                    st.markdown(f"**과실 끝단 (배꼽썩음 등)**\n\n{vs['fruitCondition']}")
                    st.markdown(f"**줄기·생장점 상태**\n\n{vs['stemAndGrowingPoint']}")
                with v2:
                    st.markdown(f"**반점·포자·균사 유무**\n\n{vs['lesionsAndMold']}")
                    st.markdown(f"**잎 말림·황화**\n\n{vs['curlingAndChlorosis']}")
                st.info(f"**사진만으로 단정하기 어려운 이유:** {vs['observationUncertainty']}")

            with st.container(border=True):
                checklist_title = (
                    "### 현장 점검 체크리스트 (1순위 중심 최종 점검)"
                    if stage == "final_report"
                    else "### 현장 점검 체크리스트"
                )
                st.markdown(checklist_title)
                checklist = result.get("fieldChecklist", [])
                for idx, chk in enumerate(checklist):
                    checked = st.checkbox(
                        f"{chk['target']} — {chk['action']}",
                        key=f"chk_{len(st.session_state['history'])}_{idx}",
                    )
                    st.session_state["checklist_state"][idx] = checked
                    st.caption(f"판별 힌트: {chk['doneHint']}")

                st.divider()
                safe = result["safeActionGuidance"]
                s1, s2 = st.columns(2)
                with s1:
                    st.markdown("**현장에서 바로 확인·기록할 사항**")
                    for step in safe.get("immediateSafeSteps", []):
                        st.markdown(f"- {step}")
                with s2:
                    st.warning(
                        f"**재배사 확인·승인 후 실행**\n\n{safe['growerVerificationRequired']}"
                    )


def main() -> None:
    st.set_page_config(
        page_title="온실 예찰 보조 — 병해·생리장해 1차 선별 어시스턴트",
        page_icon="🌿",
        layout="wide",
    )
    init_state()

    header_left, header_right = st.columns([8, 2])
    with header_left:
        st.title("온실 예찰 보조")
    with header_right:
        if st.button("새 예찰 시작", use_container_width=True):
            reset_session()
            st.rerun()

    render_scouting_workspace()

    st.divider()
    st.caption(
        "본 도구는 1차 선별 및 현장 확인 포인트 안내용이며 확진 진단을 대체하지 않습니다. 약제 살포·격리·환경 제어 변경은 재배사 확인 및 농장 운영 절차에 따라 실행하세요."
    )


if __name__ == "__main__":
    main()
