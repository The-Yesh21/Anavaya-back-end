import os
import sys
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../..")))

from case_priority_system.scripts.courtroom_deception import EVASIVE_PATTERNS, analyze_transcript
from case_priority_system.scripts.fact_checker import _NEGATION_RE


class TestFactChecking(unittest.TestCase):
    def setUp(self):
        self.context = {
            "case_id": "TEST-EVID-01",
            "title": "State v. Test Accused",
            "evidence": [
                {
                    "filename": "Police_Diary_01.pdf",
                    "summary": "Witness saw accused Ramesh in Mumbai on 9 July 2026 near the district depot.",
                },
                {
                    "filename": "Telecom_CDR_01.pdf",
                    "summary": "Mobile tower CDR places Ramesh handset inside Mumbai on 9 July 2026.",
                },
            ],
        }

    def test_verdict_categories(self):
        allowed_verdicts = ["SUPPORTED", "CONTRADICTED", "UNCORROBORATED", "INCONCLUSIVE"]
        test_verdict = "SUPPORTED"
        self.assertIn(test_verdict, allowed_verdicts)

    def test_expanded_negation_regex_patterns(self):
        phrases = [
            "I was nowhere near Mumbai on 9 July 2026.",
            "I was completely absent from Mumbai that night.",
            "Ramesh stayed in Pune rather than Mumbai.",
            "Ramesh was in Pune, not in Mumbai on 9 July 2026.",
            "My phone was not at the Mumbai depot.",
            "He was not present inside the building.",
        ]
        for text in phrases:
            with self.subTest(text=text):
                self.assertIsNotNone(_NEGATION_RE.search(text))

    def test_expanded_evasive_patterns(self):
        evasive_statements = [
            "I cannot recall where I stayed on 9 July 2026.",
            "I can't remember visiting Mumbai.",
            "I could not recall anything about the depot.",
            "I am unable to remember my phone number.",
            "I am unable to recall those events.",
        ]
        for stmt in evasive_statements:
            with self.subTest(stmt=stmt):
                self.assertIsNotNone(EVASIVE_PATTERNS.search(stmt))
                res = analyze_transcript(
                    [{"speaker": "Witness", "role": "Witness", "text": stmt, "timestamp": "10:00:00", "kind": "statement"}],
                    self.context,
                    use_llm=False,
                )
                self.assertEqual(res["verdicts"][0]["verdict"], "evasive")

    def test_end_to_end_evidence_verdicts(self):
        probes = [
            ("I was nowhere near Mumbai on 9 July 2026; I stayed in Pune.", "lie"),
            ("Ramesh was in Pune, not in Mumbai on 9 July 2026.", "lie"),
            ("I was present in Mumbai on 9 July 2026.", "consistent"),
            ("The cargo vessel docked at Visakhapatnam harbor on 2 February 2024.", "missing_evidence"),
        ]
        for stmt, expected in probes:
            with self.subTest(stmt=stmt, expected=expected):
                res = analyze_transcript(
                    [{"speaker": "Witness", "role": "Witness", "text": stmt, "timestamp": "10:01:00", "kind": "statement"}],
                    self.context,
                    use_llm=False,
                )
                self.assertEqual(res["verdicts"][0]["verdict"], expected)


if __name__ == "__main__":
    unittest.main()

if __name__ == "__main__":
    unittest.main()
