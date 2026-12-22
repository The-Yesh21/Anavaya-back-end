"""Grounded document context and captions; never assigns priority or legal opinions."""
import re

NARRATIVE_VERSION = 2

def needs_document_analysis(document):
    """Only used by an explicit Analyze action; existing records are not changed on read."""
    return not document.priority or (document.analysis or {}).get("_narrative_version") != NARRATIVE_VERSION

_LEFT_ROLE = re.compile(r"\b(?:petitioner|appellant|plaintiff|applicant)(?:\(s\)|/s|s)?\b", re.I)
_RIGHT_ROLE = re.compile(r"\b(?:respondent|defendant|opposite\s+part(?:y|ies))(?:\(s\)|/s|s)?\b", re.I)
_CAPTION_JUNK = re.compile(
    r"^(?:\[Page \d+\]|\d+|\d{4}\s+INSC\b.*|REPORTABLE|NON[- ]REPORTABLE|"
    r"IN THE\b.*|.*\bJURISDICTION\b.*|(?:CRIMINAL|CIVIL|WRIT)\s+(?:APPEAL|PETITION)\b.*|"
    r"(?:PETITION|SPECIAL LEAVE|SLP|ARISING|WITH|CORAM|BEFORE)\b.*|[\[(_].*)$", re.I)

def _normalize_role_label(raw: str) -> str:
    lower = re.sub(r"\s+", " ", (raw or "").strip()).lower()
    if lower.startswith("petitioner"):
        return "Petitioner"
    if lower.startswith("appellant"):
        return "Appellant"
    if lower.startswith("plaintiff"):
        return "Plaintiff"
    if lower.startswith("applicant"):
        return "Applicant"
    if lower.startswith("respondent"):
        return "Respondent"
    if lower.startswith("defendant"):
        return "Defendant"
    if "opposite" in lower:
        return "Opposite Party"
    return raw.strip().title()


def extract_party_roles(text):
    """Extract verified opposing caption names with their explicit role labels."""
    head = text[:10000]
    for versus in re.finditer(r"\bversus\b|\bvs\.(?=\s)|\bv\.(?=\s)", head, re.I):
        pre, post = head[:versus.start()], head[versus.end():]
        left_roles = list(_LEFT_ROLE.finditer(pre))
        right_role = _RIGHT_ROLE.search(post[:1000])
        if not left_roles or not right_role:
            continue
        right_suffix = post[right_role.end():].split("\n", 1)[0]
        left_suffix = pre[left_roles[-1].end():].split("\n", 1)[0]
        if any(not re.fullmatch(r"[\s().,/s…-]*", suffix, re.I) for suffix in [left_suffix, right_suffix]):
            continue
        def name_before_role(block, role):
            candidates = block[:role.start()].rstrip(" .…\t\r\n")
            lines = []
            for line in reversed(candidates.splitlines()):
                line = re.sub(r"\s+", " ", line).strip(" .…\t")
                if not line:
                    if lines: break
                    continue
                if _CAPTION_JUNK.fullmatch(line):
                    if lines: break
                    continue
                lines.insert(0, line)
                if len(lines) >= 4: break
            result = " ".join(lines).strip(" .…")
            result = re.sub(r"^\d+[.)]\s*", "", result)
            return result if 2 <= len(result) <= 240 and result.lower() not in {"the", "a", "an", "unknown"} else ""
        left = name_before_role(pre, left_roles[-1])
        right = name_before_role(post, right_role)
        if left and right and left.casefold() != right.casefold():
            return [
                {"name": left, "role": _normalize_role_label(left_roles[-1].group(0))},
                {"name": right, "role": _normalize_role_label(right_role.group(0))},
            ]
    return []


def extract_court_caption(text):
    """Read both opposing names at role labels, not court/citation/advocate headings."""
    roles = extract_party_roles(text)
    if len(roles) == 2:
        return f"{roles[0]['name']} vs {roles[1]['name']}"
    return ""

def split_party_names(value):
    if isinstance(value, list): return [str(p).strip() for p in value if str(p).strip()]
    value = str(value or "")
    if re.search(r"\s+(?:vs\.?|versus|v\.)\s+", value, re.I):
        return [p.strip() for p in re.split(r"\s+(?:vs\.?|versus|v\.)\s+", value, flags=re.I) if p.strip()]
    return [p.strip() for p in re.split(r"[;,]| and ", value) if p.strip()]

def select_document_context(text, max_chars=14000):
    """Bound the model input with explicit opening, distributed middle and ending excerpts."""
    if len(text) <= max_chars: return text
    head_size, tail_size = max_chars // 5, max_chars * 2 // 5
    middle = text[head_size:-tail_size]
    decisions = []
    for match in re.finditer(r"[^.!?]{0,150}\b(?:not persuaded|we (?:allow|dismiss|direct)|petition stands)[^.!?]{0,500}[.!?]", text, re.I):
        decisions.append(re.sub(r"\s+", " ", match[0]).strip())
        if len(decisions) == 3: break
    decision_text = "\n".join(decisions)[:1000]
    budget = max_chars - head_size - tail_size - 1800
    windows = []
    count = 8
    width = budget // count
    for i in range(count):
        start = int(i * max(0, len(middle) - width) / (count - 1))
        windows.append(middle[start:start + width])
    return ("[Selected source excerpts; intervening text omitted, not a complete transcript]\n"
            "[Opening and caption]\n" + text[:head_size] +
            "\n[Distributed middle excerpts]\n" + "\n[... excerpt boundary ...]\n".join(windows) +
            "\n[Possible disposition passages: check for quotations and compare with the ending]\n" + decision_text +
            "\n[Document ending: distinguish the present court's order from quoted earlier cases]\n" + text[-tail_size:])[:max_chars]

def ground_summary_disposition(summary, text):
    """Reject a conflicting current-case outcome when the source ending states it explicitly.

    This is a narrow safeguard, not a general factuality validator. Earlier court
    outcomes remain distinct; absence of an explicit source outcome is not guessed.
    """
    ending = text[-max(3000, len(text)//5):]
    # If a generated direction assigns a clear source duty to a different actor,
    # prefer source extracts rather than attempting another speculative rewrite.
    actor = r"(?:public prosecutor|trial court|respondent(?:\s*-\s*accused)?|accused|petitioner|appellant)"
    duties = []
    for paragraph in re.split(r"(?m)^\s*\d+[.)]\s*", ending):
        paragraph = re.sub(r"\s+", " ", paragraph)
        duty = re.search(r"\b(" + actor + r")\s+(?:shall|must|should|is duty bound)\b", paragraph, re.I)
        if duty: duties.append((duty[1].lower(), paragraph.lower()))
    actions = [(r"\bensure\w*\b", r"\bvictim\b"), (r"\bcomplet\w*\b", r"\btrial\b")]
    for sentence in re.split(r"(?<=[.!?])\s+", summary):
        lower = sentence.lower()
        for action in actions:
            if not all(re.search(word, lower) for word in action): continue
            relevant = [who for who, source in duties if all(re.search(word, source) for word in action)]
            if len(set(relevant)) == 1 and relevant[0] not in lower and re.search(actor, lower, re.I):
                return extractive_case_summary(text, extract_court_caption(text) or "Unknown")
    tail = re.sub(r"\s+", " ", ending)
    pattern = r"\b(?:this|the|present)\s+(petition|appeal|application)s?\s+(?:is|are|stands?|was|were)\s+(allowed|dismissed|disposed\s+of)\b"
    outcomes = list(re.finditer(pattern, tail, re.I))
    if not outcomes: return summary
    source = outcomes[-1]
    expected = source[2].lower()
    kept=[]
    conflict=False
    found=False
    claim_pattern = (
        r"\b(?:petition|appeal|application)s?\b[^.!?]{0,60}\b(allowed|dismissed|disposed\s+of)\b"
        r"|\b(allowed|dismissed|disposed\s+of)\s+(?:this|the|present)?\s*(?:petition|appeal|application)s?\b"
    )
    for sentence in re.split(r"(?<=[.!?])\s+", summary):
        claim=re.search(claim_pattern,sentence,re.I)
        earlier=re.search(r"\b(?:earlier|previous|high court|sought|seeks?|requested)\b",sentence,re.I)
        if claim and not earlier:
            matched_outcome = (claim[1] or claim[2]).lower()
            if matched_outcome != expected:
                conflict=True
                continue
            found=True
        kept.append(sentence)
    if conflict or not found:
        kept.append("Current disposition recorded in the source: " + source[0] + ".")
    return " ".join(kept)

def extractive_case_summary(text, parties):
    """Source sentences from the background AND ending; no invented outcome when absent."""
    clean = re.sub(r"(?m)^\s*\[Page \d+\]\s*$", "", text)
    clean = re.sub(r"(?m)^\s*\d+\s*$", "", clean)
    clean = re.sub(r"(?im)^\s*(?:page\s+\d+\s+of\s+\d+|confidential|draft|exhibit\s+[a-z0-9-]+)\s*$", "", clean)
    first = re.search(r"(?m)^\s*1[.)]\s*", clean)
    if first and first.start() < 4000:
        clean = clean[first.end():]
    clean = re.sub(r"(?m)^\s*\d+[.)]\s*", "\n\n", clean)
    header_noise = re.compile(
        r"^(?:Digitally signed|Signature Not|REPORTABLE|NON[- ]REPORTABLE|IN THE\b|BEFORE\b|"
        r"CORAM\b|New Delhi|DATED?\s*:|CASE\s*(?:NO|NUMBER|ID)|FIR\s*(?:NO|NUMBER)|"
        r"WRIT PETITION|CRIMINAL APPEAL|CIVIL APPEAL|SPECIAL LEAVE|SLP\b|VERSUS\b|VS\.)",
        re.I,
    )
    paragraphs = re.split(r"\n\s*\n", clean)
    sentences = []
    for paragraph in paragraphs:
        paragraph = re.sub(r"\s+", " ", paragraph).strip(' “”—')
        if not paragraph or header_noise.match(paragraph):
            continue
        for sentence in re.split(r"(?<=[.!?])\s+(?=[A-Z“\"])", paragraph):
            sentence = sentence.strip(' “”—')
            if 24 <= len(sentence) <= 1000 and not header_noise.match(sentence):
                sentences.append(sentence)
    if not sentences:
        return "Insufficient readable narrative to summarise this document. Review the source document."
    background = next((s for s in sentences[:max(1, len(sentences) // 2)] if re.search(
        r"\b(?:challeng\w*|seek\w*|alleg\w*|disput\w*|filed|petition|complaint|arrest\w*|assault\w*|fraud|property|claim\w*|accused|injur\w*|transfer\w*|non[- ]payment)\b", s, re.I)), sentences[0])
    # The tail is essential: earlier paragraphs often quote previous/cited dispositions.
    tail = sentences[max(0, min(len(sentences) * 4 // 5, len(sentences) - 5)):]
    outcome = [s for s in tail if re.search(
        r"\b(?:we (?:direct|hold|allow|dismiss|are not|are of)|court (?:directs|holds|should|must)|"
        r"(?:appeal|petition|application)\w* (?:is |are |stands? )?(?:allowed|dismissed|disposed)|"
        r"shall|duty bound|bail order|set aside|not persuaded|trial is completed)\b", s, re.I)]
    picked = []
    outcome = [s for s in outcome if not re.search(r"\b(?:registry|digitally signed|pending applications)\b", s, re.I)]
    for s in outcome[-3:]:
        if s != background and s not in picked: picked.append(s)
    parts = []
    if parties and parties != "Unknown": parts.append(f"Parties: {parties}.")
    parts.append("Background: " + background)
    holding = next((s for s in sentences[:max(1,len(sentences)//2)]
                    if re.search(r"\b(?:not persuaded|we decline|we hold)\b",s,re.I) and s != background), "")
    if holding: parts.append("Court's reasoning: " + holding)
    if picked:
        parts.append("From the document's concluding section: " + " ".join(picked))
    else:
        context = next((s for s in sentences[len(sentences)//3:len(sentences)*2//3] if s != background), "")
        if context: parts.append("Further context: " + context)
        parts.append("A final disposition was not reliably identified by the extractive fallback; review the document ending.")
    return " ".join(parts)
