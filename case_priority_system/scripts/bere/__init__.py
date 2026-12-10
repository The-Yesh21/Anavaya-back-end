"""BERE (Bail Eligibility and Recommendation Engine) for ANAVAYA.

Decoupled from CART case prioritisation and CHAKSHU behaviour modules.
The LLM extracts parameters with source quotes; the legal knowledge base informs;
the deterministic rule engine evaluates; the judiciary decides.
"""

from .service import (
    BERE_ENGINE_VERSION,
    apply_bail_corrections,
    evaluate_case_bail,
    evaluate_parameters_dict,
)

__all__ = [
    "BERE_ENGINE_VERSION",
    "apply_bail_corrections",
    "evaluate_case_bail",
    "evaluate_parameters_dict",
]
