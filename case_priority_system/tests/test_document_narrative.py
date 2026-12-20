import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch, Mock

import pymupdf
from case_priority_system.scripts.document_narrative import (
    extract_court_caption, extractive_case_summary, select_document_context,
    split_party_names, needs_document_analysis, NARRATIVE_VERSION,
    ground_summary_disposition,
)
from case_priority_system.scripts.inference_pipeline import (
    extract_text_from_pdf, extract_parties_from_text, fast_extract_features, tune_case_features,
)
from case_priority_system.scripts.langchain_summarizer import extract_with_ollama
from case_priority_system.scripts.whole_case_analysis import build_case_gist

CAPTION = '''2025 INSC 1155
REPORTABLE
IN THE SUPREME COURT OF INDIA
EXTRAORDINARY APPELLATE JURISDICTION
Petition(s) for Special Leave to Appeal (Crl.) No(s). 969/2025
THE CENTRAL BUREAU OF INVESTIGATION Petitioner(s)
VERSUS
MIR USMAN @ ARA @ MIR USMAN ALI Respondent(s)
O R D E R
1.
The agency challenges the earlier grant of bail and asks for cancellation.
'''

class TestDocumentNarrative(unittest.TestCase):
    def test_caption_uses_both_role_names_not_citation(self):
        expected='THE CENTRAL BUREAU OF INVESTIGATION vs MIR USMAN @ ARA @ MIR USMAN ALI'
        self.assertEqual(extract_court_caption(CAPTION),expected)
        self.assertEqual(extract_parties_from_text(CAPTION,'upload filename'),expected)
        corrected=tune_case_features({'main_parties':'Judge Example'},CAPTION)
        self.assertEqual(corrected['main_parties'],expected)
        self.assertEqual(split_party_names(expected),['THE CENTRAL BUREAU OF INVESTIGATION','MIR USMAN @ ARA @ MIR USMAN ALI'])

    def test_wrapped_caption_and_appellant(self):
        caption='IN THE HIGH COURT\nCIVIL APPEAL No. 123/2026\nALPHA TRADING\nCOMPANY LIMITED\n... Appellant\nVersus\nSTATE OF EXAMPLE\n... Respondent\nJudgment'
        self.assertEqual(extract_court_caption(caption),'ALPHA TRADING COMPANY LIMITED vs STATE OF EXAMPLE')

    def test_incomplete_caption_does_not_invent_opposing_party(self):
        self.assertEqual(extract_court_caption('ALPHA Appellant\nVersus\nThe respondent is unnamed.'),'')

    def test_full_searchable_pdf_includes_late_decision(self):
        with tempfile.TemporaryDirectory() as folder:
            file=Path(folder)/'order.pdf'
            d=pymupdf.open()
            for i in range(8):
                p=d.new_page()
                p.insert_text((50,70),'Late disposition: petition dismissed.' if i==7 else 'Background page '+str(i+1))
            d.save(file);d.close()
            text=extract_text_from_pdf(file)
            self.assertIn('[Page 8]',text)
            self.assertIn('Late disposition: petition dismissed.',text)

    def test_scanned_blank_pages_are_not_readable_text(self):
        with tempfile.TemporaryDirectory() as folder:
            file=Path(folder)/'scanned.pdf';d=pymupdf.open();d.new_page();d.save(file);d.close()
            self.assertFalse(extract_text_from_pdf(file).strip())

    def test_bounded_context_preserves_opening_and_ending(self):
        text=CAPTION+('Middle evidence and submissions. '*1800)+'\nCurrent court: petition dismissed. FINAL_SENTINEL'
        context=select_document_context(text)
        self.assertLessEqual(len(context),14000)
        self.assertIn('CENTRAL BUREAU',context)
        self.assertIn('FINAL_SENTINEL',context)
        self.assertIn('Selected source excerpts',context)

    def test_extract_fallback_includes_late_outcome_not_generic_articles(self):
        text=CAPTION+('\nA witness gives further background about the earlier proceedings and the disputed events. '*50)+'\nThe present petition stands dismissed and the earlier bail order remains in force.\nThe trial court shall complete the trial by 31 December 2026.\nThe Registry shall circulate the order to all courts.'
        summary=fast_extract_features(text,'upload.pdf')['plain_summary']
        self.assertIn('petition stands dismissed',summary)
        self.assertIn('31 December 2026',summary)
        self.assertNotIn('Registry',summary)
        self.assertNotIn('Primary constitutional articles',summary)

    def test_complaint_without_outcome_does_not_claim_judgment(self):
        text='The complainant alleges that the supplier took payment without delivering the goods. The complainant requests a refund from the supplier and supplies the payment receipts.'
        summary=extractive_case_summary(text,'Alpha vs Beta')
        self.assertIn('not reliably identified',summary)
        self.assertNotIn('court granted',summary.lower())

    def test_model_payload_receives_ending_and_room_for_complete_summary(self):
        result={'main_parties':'Alpha vs Beta','case_category':'General Civil','crime_type':'Non-Violent','severity':'No Injury','vulnerability':'Low','influence':'Low','plain_summary':'The present petition was dismissed.'}
        response=Mock();response.json.return_value={'message':{'content':__import__('json').dumps(result)}}
        with patch('case_priority_system.scripts.langchain_summarizer._get_http_session') as get:
            get.return_value.post.return_value=response
            parsed=extract_with_ollama(CAPTION+('Middle. '*5000)+'FINAL_OUTCOME')
            payload=get.return_value.post.call_args.kwargs['json']
        self.assertEqual(parsed['plain_summary'],result['plain_summary'])
        self.assertIn('FINAL_OUTCOME',payload['messages'][1]['content'])
        self.assertEqual(payload['format'],'json')
        self.assertGreaterEqual(payload['options']['num_predict'],1000)

    def test_single_document_gist_keeps_concluding_sentences(self):
        sentences=['The agency contests the grant of bail to the respondent.', 'The earlier proceedings were delayed while evidence was being recorded.', 'The court considers the record and the duration of detention.', 'The present court declines to cancel the earlier bail order.', 'The trial court must complete the remaining evidence by December.']
        doc=SimpleNamespace(analysis={'plain_summary':' '.join(sentences)},doc_type='Order',filename='order.pdf')
        case=SimpleNamespace(documents=[doc])
        gist=build_case_gist(case,'General Civil','Non-Violent',['Alpha','Beta'])
        self.assertIn('declines to cancel',gist)
        self.assertIn('by December',gist)

    def test_explicit_reanalysis_refreshes_legacy_extraction_only(self):
        legacy=SimpleNamespace(priority='High',analysis={})
        fresh=SimpleNamespace(priority='High',analysis={'_narrative_version':NARRATIVE_VERSION})
        self.assertTrue(needs_document_analysis(legacy))
        self.assertFalse(needs_document_analysis(fresh))

    def test_disposed_is_not_changed_to_dismissed(self):
        text='Earlier procedural facts. '*200+'With the aforesaid, this petition stands disposed of.'
        summary='The agency requests cancellation of bail. The petition was thus dismissed, and the respondent must cooperate.'
        fixed=ground_summary_disposition(summary,text)
        self.assertNotIn('dismissed',fixed)
        self.assertIn('this petition stands disposed of',fixed)

    def test_earlier_court_outcome_remains_separate(self):
        source='With the aforesaid, this petition stands disposed of.'
        summary='The High Court dismissed an earlier appeal. The parties then applied to this court.'
        fixed=ground_summary_disposition(summary,source)
        self.assertIn('High Court dismissed',fixed)
        self.assertIn('petition stands disposed of',fixed)

    def test_wrong_recipient_of_direction_uses_source_extracts(self):
        source=CAPTION+'\n39.\nThe Public Prosecutor shall ensure that the victim remains present for further examination.\n40.\nThe Trial Court should complete the trial by 31 December 2026.\n41.\nThis petition stands disposed of.'
        summary='The court ordered the respondent to ensure the victim remains present. The court directed the Public Prosecutor to complete the trial.'
        fixed=ground_summary_disposition(summary,source)
        self.assertNotIn('ordered the respondent to ensure',fixed)
        self.assertIn('Trial Court should complete',fixed)
        self.assertIn('petition stands disposed of',fixed)

if __name__=='__main__': unittest.main()
