from __future__ import annotations

import io
import json
import os
import time
from datetime import datetime
from pathlib import Path
from typing import Any

import streamlit as st
import streamlit.components.v1 as components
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

SYSTEM_INSTRUCTION = """당신은 스마트팜 온실(토마토 등 시설원예 작물) 현장 예찰을 돕는 '병해·생리장해 1차 선별 및 추가 단서 질문 어시스턴트'입니다.

[핵심 원칙]
1. 절대 사진이나 단답형 정보만으로 병해를 단정적으로 확진하지 마세요. 항상 "의심 후보 + 관찰 근거 + 현장 확인 포인트" 형태로 안내합니다.
2. 말투는 현장 재배사·작업자가 모바일·태블릿으로 빠르게 읽고 실행할 수 있도록 명확하고 간결한 실용적 한국어로 작성합니다.
3. 실제 방제약제 살포, 감염주 격리·제거, 환경 제어(온도·습도·관수·EC·차광) 설정 변경은 반드시 재배사 확인 및 농장 운영 절차에 따르도록 구분해 안내하세요.

[단계별 동작 지침]
- 1단계 (초기 사진 또는 증상 입력 시, stage = "initial_triage"):
  * 시각적 특징 5개 항목(잎 끝·가장자리 괴사/팁번, 반점·포자·균사 유무, 과실 끝단 배꼽썩음 등 상태, 잎 말림·황화, 줄기·생장점 상태)을 사진에서 실제로 관찰되는 내용 중심으로 간결히 요약하세요.
  * 1차 의심 유형을 2~3개 후보로 제시하고, 사진만으로 구분이 어려운 이유와 현재 관찰된 핵심 단서를 짚어주세요.
  * 후보군을 좁히는 데 꼭 필요한 핵심 단서 질문 1~2개를 짧게 생성하고, 선택지 3~5개를 함께 제시하세요.

- 2~3단계 (사용자가 추가 단서 선택지나 현장 설명으로 답변한 멀티턴 시, stage = "refined_guidance" 또는 "follow_up"):
  * 기존 사진 관찰과 추가 답변을 결합해 유력 후보 순서를 갱신하세요.
  * 추가 질문은 최대 2~3차까지만 진행합니다. 3차 추가 답변을 받은 뒤에는 더 이상 질문을 생성하지 말고(followUpQuestions = []) stage = "refined_guidance"로 최종 우선순위 요약과 현장 점검 체크리스트만 출력하세요.
  * 단, 사진이 불명확하거나 증상이 복합적·비정형이어서 분석하기 어려운 병증일 경우에만 예외적으로 isDifficultCase = true로 표시하고 4차 추가 질문 1개를 허용합니다. 4차 답변 이후에는 무조건 질문을 끝내고 최종 요약만 출력하세요.
  * 현장에서 바로 확인해야 할 체크포인트와 안전 조치(즉시 확인 vs 재배사 승인 필요)를 구분해 정리하세요.

[응답 제약]
- category 값은 다음 중 하나: "생리장해" | "곰팡이·세균 병해" | "바이러스·해충" | "환경·영양 스트레스"
- likelihood 값은 다음 중 하나: "유력" | "가능성 있음" | "낮음"
"""


class VisualSummary(BaseModel):
    leafTipAndMargin: str = Field(description="잎 끝 괴사(팁번 등) 및 가장자리 상태")
    lesionsAndMold: str = Field(description="반점, 수침상 병반, 포자 또는 균사 유무")
    fruitCondition: str = Field(description="과실 끝단(배꼽썩음과 등) 또는 과피 상태")
    curlingAndChlorosis: str = Field(description="잎 말림, 황화, 모자이크 증상 여부")
    stemAndGrowingPoint: str = Field(description="줄기, 엽병, 생장점 상태")
    observationUncertainty: str = Field(description="사진만으로 구분이 어려운 이유와 핵심 단서")


class CandidateItem(BaseModel):
    rank: int
    name: str
    category: str
    likelihood: str
    reasoning: str
    keyDistinguisher: str


class FollowUpQuestion(BaseModel):
    id: str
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
    stage: str
    assistantMessage: str
    visualSummary: VisualSummary
    candidates: list[CandidateItem]
    followUpQuestions: list[FollowUpQuestion]
    fieldChecklist: list[ChecklistItem]
    safeActionGuidance: SafeActionGuidance
    isDifficultCase: bool = Field(
        default=False,
        description="증상이 복합적이거나 사진 판별이 어려워 3차 답변 후에도 예외적 4차 확인 질문이 필요한 경우만 true",
    )
    difficultCaseReason: str = Field(
        default="",
        description="isDifficultCase가 true인 경우 그 사유를 한 문장으로 설명",
    )


def resolve_candidate_path(relative_candidates: list[str]) -> Path | None:
    """Resolve an asset or HTML path safely relative to __file__ or current working directory."""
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


DEFAULT_PRIMARY_MODEL = "gemini-4-neon"
DEFAULT_FALLBACK_MODELS = ["gemini-4-hydrogen", "gemini-3.1-flash-lite"]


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
    """Return (short_korean_reason, should_retry_same_model, can_fallback_next_model)."""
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


def call_gemini_scout(
    *,
    crop: str,
    zone_note: str,
    symptom_text: str,
    image_bytes: bytes | None,
    image_mime: str,
    history: list[dict[str, str]],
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

    context_lines = [f"[작물] {crop}"]
    if zone_note.strip():
        context_lines.append(f"[온실 구역 메모] {zone_note.strip()}")

    if history:
        context_lines.append("[이전 예찰 대화 기록]")
        for msg in history:
            role_label = "현장작업자" if msg["role"] == "user" else "예찰어시스턴트"
            context_lines.append(f"{role_label}: {msg['text']}")

    follow_up_round = sum(1 for msg in history if msg.get("role") == "user")

    if symptom_text.strip():
        if history:
            if follow_up_round >= 4:
                round_instruction = (
                    "현재 4차 추가 답변까지 모두 완료되었습니다. "
                    "더 이상 followUpQuestions를 생성하지 말고 반드시 빈 배열([])로 둔 채 stage='refined_guidance'로 최종 후보 우선순위 요약과 현장 점검 체크리스트만 출력하세요."
                )
            elif follow_up_round == 3:
                round_instruction = (
                    "현재 3차 추가 답변입니다. 원칙적으로 더 이상 질문을 생성하지 말고 followUpQuestions를 빈 배열([])로 두고 stage='refined_guidance'로 최종 우선순위 요약과 현장 점검 체크리스트만 출력하세요. "
                    "단, 증상이 매우 복합적이거나 사진만으로 분별이 극도로 어려운 병증인 경우에만 예외적으로 isDifficultCase=true, difficultCaseReason 작성 후 4차 질문 1개만 허용합니다."
                )
            elif follow_up_round == 2:
                round_instruction = (
                    "현재 2차 추가 답변입니다. 후보군이 충분히 좁혀졌다면 followUpQuestions=[]로 마무리하고, 꼭 필요한 마지막 3차 단서가 있을 때만 질문 1~2개를 제시하세요."
                )
            else:
                round_instruction = (
                    "위 1차 추가 단서를 반영해 후보군 우선순위를 재조정하고, 아직 구분이 필요하면 2차 핵심 질문 1~2개를, 이미 충분히 좁혀졌다면 followUpQuestions=[]로 최종 요약과 현장 점검 체크리스트를 출력하세요."
                )
            context_lines.append(
                f"[추가 단서 및 현장 답변 ({follow_up_round}차)]\n{symptom_text.strip()}\n\n{round_instruction}"
            )
        else:
            context_lines.append(
                f"[초기 증상 메모]\n{symptom_text.strip()}\n\n1단계(사진/증상 1차 판단)와 2단계(핵심 단서 1~2개 질문 및 선택지)를 생성해 주세요."
            )
    else:
        context_lines.append(
            "첨부된 근접 사진을 바탕으로 1단계(시각 관찰 요약 및 1차 의심 후보 2~3개)와 2단계(후보를 좁히기 위한 짧은 핵심 질문 1~2개와 선택지)를 생성해 주세요."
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
                    config=types.GenerateContentConfig(
                        system_instruction=SYSTEM_INSTRUCTION,
                        response_mime_type="application/json",
                        response_schema=ScoutResponse,
                    ),
                )
                raw_text = (response.text or "").strip()
                if not raw_text:
                    raise RuntimeError("빈 응답 수신")
                parsed = json.loads(raw_text)

                if follow_up_round >= 4:
                    parsed["followUpQuestions"] = []
                    parsed["stage"] = "refined_guidance"
                elif follow_up_round == 3:
                    if parsed.get("isDifficultCase") and parsed.get("followUpQuestions"):
                        parsed["followUpQuestions"] = parsed["followUpQuestions"][:1]
                        parsed["stage"] = "follow_up"
                    else:
                        parsed["followUpQuestions"] = []
                        parsed["stage"] = "refined_guidance"

                meta = {
                    "model_used": model_name,
                    "primary_model": primary_model,
                    "fallback_used": model_idx > 0,
                    "retried": total_retries > 0,
                    "follow_up_round": follow_up_round,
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
                    time.sleep(1.5)
                    continue

                if can_fallback and model_idx < len(model_chain) - 1:
                    time.sleep(0.5)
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
                with st.spinner("근접 사진과 증상 단서를 분석하고 있습니다... (일시 혼잡 시 자동 재시도·전환)"):
                    try:
                        parsed, meta = call_gemini_scout(
                            crop=st.session_state["crop"],
                            zone_note=st.session_state["zone_note"],
                            symptom_text=st.session_state["symptom_text"],
                            image_bytes=st.session_state["image_bytes"],
                            image_mime=st.session_state["image_mime"],
                            history=[],
                        )
                        now_str = datetime.now().strftime("%H:%M")
                        user_msg = st.session_state["symptom_text"].strip() or "근접 사진 1차 예찰 요청"
                        st.session_state["history"] = [
                            {"role": "user", "text": user_msg, "time": now_str},
                            {"role": "assistant", "text": parsed["assistantMessage"], "time": now_str},
                        ]
                        st.session_state["result"] = parsed
                        st.session_state["response_meta"] = meta
                        st.session_state["checklist_state"] = {}
                    except Exception as exc:
                        st.session_state["error_msg"] = str(exc)
                st.rerun()

        # 2단계 멀티턴 추가 단서 질문 패널
        result = st.session_state["result"]
        if result:
            with st.container(border=True):
                st.subheader("02. 핵심 단서 추가 질문")

                for turn in st.session_state["history"]:
                    speaker = "예찰 어시스턴트" if turn["role"] == "assistant" else "현장 입력"
                    st.markdown(f"**{speaker}** · `{turn['time']}`")
                    st.write(turn["text"])
                    st.divider()

                questions = result.get("followUpQuestions", [])
                answered_rounds = sum(1 for turn in st.session_state["history"] if turn.get("role") == "user") - 1

                if questions:
                    if answered_rounds >= 3 and result.get("isDifficultCase"):
                        reason_text = result.get("difficultCaseReason") or "복합 증상 또는 사진 판별 난이도가 높아 예외적으로 4차 확인 질문을 생성했습니다."
                        st.info(f"예외 4차 확인 질문: {reason_text}")

                    selected_answers: list[str] = []
                    for q_idx, q in enumerate(questions):
                        q_key = f"q_pick_{len(st.session_state['history'])}_{q.get('id', q_idx)}"
                        st.markdown(f"**Q{q_idx + 1}. {q['question']}**")
                        picked = st.multiselect(
                            "해당되는 단서를 선택하세요",
                            options=q.get("options", []),
                            key=q_key,
                            label_visibility="collapsed",
                            placeholder="보기에서 1개 이상 선택",
                        )
                        if picked:
                            selected_answers.append(f"{q['question']} → {', '.join(picked)}")

                    extra_note = st.text_input(
                        "추가 관찰 메모 (선택)",
                        key=f"extra_note_{len(st.session_state['history'])}",
                        placeholder="예: 야간 습도 90% 이상 지속, 옆줄에도 2주 발견",
                    )
                    if extra_note.strip():
                        selected_answers.append(f"추가 현장 메모: {extra_note.strip()}")

                    if st.button(
                        "선택한 단서로 후보 우선순위 좁히기",
                        type="primary",
                        disabled=len(selected_answers) == 0,
                        use_container_width=True,
                    ):
                        combined_answer = "\n".join(selected_answers)
                        st.session_state["error_msg"] = None
                        with st.spinner("추가 단서를 반영해 후보 순위를 조정하고 있습니다... (일시 혼잡 시 자동 재시도·전환)"):
                            try:
                                parsed, meta = call_gemini_scout(
                                    crop=st.session_state["crop"],
                                    zone_note=st.session_state["zone_note"],
                                    symptom_text=combined_answer,
                                    image_bytes=st.session_state["image_bytes"],
                                    image_mime=st.session_state["image_mime"],
                                    history=st.session_state["history"],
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
                        "추가 단서 확인이 완료되었습니다. 오른쪽 **유력 의심 후보군**과 **현장 점검 체크리스트**를 확인해 주세요."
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
                    "사진만으로 단정적인 확진을 내리지 않고, **근접 사진 관찰**과 **1~2개의 짧은 추가 질문**을 통해 유력 후보군을 좁히고 현장에서 바로 확인할 체크포인트를 안내합니다."
                )
                st.divider()
                c1, c2, c3 = st.columns(3)
                with c1:
                    st.markdown("**01. 사진 1차 관찰**")
                    st.caption("잎 끝 괴사, 포자·균사, 과실 끝단, 잎 말림과 줄기 상태를 요약합니다.")
                with c2:
                    st.markdown("**02. 핵심 단서 1~2문**")
                    st.caption("발생 엽위, 결로·VPD 변화 등 구분에 필요한 선택지만 묻습니다.")
                with c3:
                    st.markdown("**03. 우선순위·점검표**")
                    st.caption("후보 순위를 갱신하고 현장 표본 점검과 안전 조치 기준을 정리합니다.")

            with st.container(border=True):
                st.markdown("**테스트 시작 방법**")
                st.markdown(
                    "1. 왼쪽에서 증상 부위 근접 사진을 업로드하거나 카메라로 촬영해 주세요.\n"
                    "2. 바로 테스트하려면 **샘플 사진 사용** 탭에서 3가지 예시 중 하나를 선택하세요.\n"
                    "3. 사진이 없을 경우 증상 설명만 텍스트로 입력해도 1차 선별을 시작할 수 있습니다."
                )
        else:
            stage_map = {
                "initial_triage": "1차 관찰 결과",
                "follow_up": "추가 단서 반영 중",
                "refined_guidance": "단서 반영 · 우선순위 조정",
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

            with st.container(border=True):
                final_badge = (
                    "최종 우선순위 요약"
                    if not result.get("followUpQuestions")
                    else stage_map.get(result.get("stage", ""), "예찰 분석")
                )
                st.markdown(f"### 유력 의심 후보군 · `{final_badge}`")
                if meta.get("model_used"):
                    st.caption(f"응답 모델: {meta['model_used']}")
                st.write(result["assistantMessage"])
                st.divider()

                for item in result.get("candidates", []):
                    st.markdown(
                        f"**{item['rank']}순위. {item['name']}** — {item['category']} · **{item['likelihood']}**"
                    )
                    st.write(item["reasoning"])
                    st.caption(f"구분 포인트: {item['keyDistinguisher']}")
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
                st.markdown("### 현장 점검 체크리스트")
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


def render_html_preview_tab() -> None:
    st.subheader("기존 프론트엔드 HTML 화면 연동 확인")
    dist_html = resolve_candidate_path(["dist/index.html"])
    root_html = resolve_candidate_path(["index.html"])

    if dist_html is not None:
        st.caption(f"빌드된 HTML 경로를 찾았습니다: `{dist_html}`")
        html_content = dist_html.read_text(encoding="utf-8")
        components.html(html_content, height=780, scrolling=True)
    elif root_html is not None:
        st.info(
            f"루트 `{root_html.name}` 파일은 Vite/React 번들 엔트리(`/src/main.tsx`)를 참조하므로 Streamlit Cloud 단독 환경에서는 정적 프리뷰만 확인 가능합니다. 실제 예찰 기능은 첫 번째 **온실 예찰 어시스턴트** 탭에서 바로 동작합니다."
        )
        with st.expander("루트 index.html 내용 보기"):
            st.code(root_html.read_text(encoding="utf-8"), language="html")
    else:
        st.warning("연동할 `dist/index.html` 또는 `index.html` 파일을 찾지 못했습니다.")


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

    tab_scout, tab_html = st.tabs(["온실 예찰 어시스턴트", "기존 HTML 화면 확인"])
    with tab_scout:
        render_scouting_workspace()
    with tab_html:
        render_html_preview_tab()

    st.divider()
    st.caption(
        "본 도구는 1차 선별 및 현장 확인 포인트 안내용이며 확진 진단을 대체하지 않습니다. 약제 살포·격리·환경 제어 변경은 재배사 확인 및 농장 운영 절차에 따라 실행하세요."
    )


if __name__ == "__main__":
    main()
