import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.tree import DecisionTreeClassifier, export_text
from sklearn.preprocessing import LabelEncoder, OneHotEncoder
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics import classification_report, accuracy_score
import pickle
import os
import glob
import re
import time

try:
    from case_priority_system.scripts.inference_pipeline import (
        extract_text_from_pdf,
        fast_extract_features,
        tune_case_features,
    )
except ImportError:
    from inference_pipeline import extract_text_from_pdf, fast_extract_features, tune_case_features

SYNTHETIC_DATA_PATH = 'case_priority_system/data/synthetic_cases.csv'
REAL_TRAINING_DATA_PATH = 'case_priority_system/data/real_report_training_cases.csv'
CONSTITUTIONAL_DATA_PATH = 'case_priority_system/data/constitutional_training_cases.csv'
MODEL_PATH = 'case_priority_system/models/priority_classifier.pkl'
TRAINING_REPORT_PATH = 'case_priority_system/models/training_report.txt'

LEGAL_CATEGORY_TO_TEXT = {
    "Excise/Tax": (
        "central excise excise duty tariff assessable value refund tax "
        "cenvat modvat gst service tax income tax customs duty penalty "
        "demand notice show cause adjudication classification exemption rebate"
    ),
    "Customs/Import-Export": (
        "customs import export seizure confiscation smuggling licence "
        "bill of entry shipping bill foreign trade drawback clearance "
        "fema foreign exchange prohibited goods contraband"
    ),
    "Company/Winding Up": (
        "company winding up liquidation shareholders directors nclt board "
        "oppression mismanagement merger amalgamation takeover shares "
        "articles of association memorandum official liquidator"
    ),
    "Insolvency/Debt": (
        "insolvency debt creditor debtor unable to pay decree bankruptcy "
        "ibc cirp resolution professional npa default recovery drt sarfaesi "
        "financial creditor operational creditor moratorium liquidation"
    ),
    "Constitutional/Writ": (
        "writ petition constitutional validity jurisdiction state action "
        "fundamental rights article 226 habeas corpus mandamus certiorari "
        "natural justice judicial review interim relief injunction"
    ),
    "Property/Land": (
        "property land possession tenancy mortgage premises eviction lease "
        "title deed encroachment adverse possession mutation ownership "
        "land acquisition compensation rent"
    ),
    "Criminal/Violent": (
        "violent criminal assault murder injury victim weapon homicide "
        "rape dacoity robbery kidnapping abduction dowry death cruelty "
        "sexual assault domestic violence human trafficking culpable homicide"
    ),
    "General Civil": (
        "civil dispute contract petition order judgment arbitration "
        "breach of contract damages negligence defamation consumer protection "
        "specific performance divorce maintenance succession will probate"
    ),
}

def safe_encode(encoder, value, default=0):
    """Transforms a categorical value with a LabelEncoder, defaulting on unseen values."""
    if value in encoder.classes_:
        return encoder.transform([value])[0]
    return default


def infer_priority_label(features):
    """Creates training labels using the same court-priority policy used for explanations."""
    crime_type = features.get('crime_type', 'Non-Violent')
    severity = features.get('severity', 'No Injury')
    vulnerability = features.get('vulnerability', 'Low')
    influence = features.get('influence', 'Low')
    category = features.get('case_category', 'General Civil')
    text_content = (features.get('plain_summary', '') + ' ' + features.get('main_parties', '') + ' ' + features.get('description', '')).lower()

    # HIGH priority: life, liberty, severe violence, sexual offenses, fatal harm
    if any(kw in text_content for kw in [
        'rape', 'sexual assault', 'molest', 'sexual abuse',
        'human trafficking', 'child labour', 'child abuse',
    ]):
        return 'High'

    if crime_type == 'Violent' and severity in ['Fatal', 'Major']:
        return 'High'
    if severity in ['Fatal', 'Major'] and vulnerability == 'High':
        return 'High'
    if severity == 'Fatal':
        return 'High'

    # MEDIUM priority: any violence, high vulnerability, high influence,
    # or categories with vulnerable victims
    if crime_type == 'Violent' or vulnerability == 'High' or influence == 'High':
        return 'Medium'
    if category in ['Property/Land', 'Insolvency/Debt'] and vulnerability in ['Medium', 'High']:
        return 'Medium'
    if category == 'Criminal/Violent':
        return 'Medium'
    if severity in ['Major', 'Minor']:
        return 'Medium'

    return 'Low'

def build_real_report_training_data(pdf_dir='.', rescan_pdfs=False):
    """Loads the curated real-report training CSV (410 High Court judgments + 16 legal PDFs).

    When `rescan_pdfs=True`, also parses PDFs from `pdf_dir` and merges them in;
    disabled by default so non-case documentation/brochure PDFs in repo root never
    pollute judicial training features.
    """
    if not rescan_pdfs and os.path.exists(REAL_TRAINING_DATA_PATH):
        existing = pd.read_csv(REAL_TRAINING_DATA_PATH)
        if not existing.empty:
            return existing

    rows = []
    pdf_paths = sorted({
        os.path.abspath(path)
        for pattern in ['*.PDF', '*.pdf']
        for path in glob.glob(os.path.join(pdf_dir, pattern))
    })
    for pdf_path in pdf_paths:
        text = extract_text_from_pdf(pdf_path)
        if not text.strip():
            continue

        features = tune_case_features(fast_extract_features(text, os.path.basename(pdf_path)), text)
        category_text = LEGAL_CATEGORY_TO_TEXT.get(features.get('case_category'), '')
        description = ' '.join([
            features.get('plain_summary', ''),
            category_text,
            re.sub(r'\s+', ' ', text[:2500]),
        ]).strip()

        priority = infer_priority_label(features)
        rows.append({
            'case_id': f"REAL_{len(rows):04d}",
            'description': description,
            'case_category': features.get('case_category', 'General Civil'),
            'crime_type': features.get('crime_type', 'Non-Violent'),
            'severity': features.get('severity', 'No Injury'),
            'vulnerability': features.get('vulnerability', 'Low'),
            'influence': features.get('influence', 'Low'),
            'priority': priority,
            'source_file': os.path.basename(pdf_path),
        })

    pdf_df = pd.DataFrame(rows)

    # Load any existing corpus (downloaded judgments from the HF/S3 builder).
    existing = pd.DataFrame()
    if os.path.exists(REAL_TRAINING_DATA_PATH):
        existing = pd.read_csv(REAL_TRAINING_DATA_PATH)

    combined = pd.concat([existing, pdf_df], ignore_index=True)
    if not combined.empty and 'source_file' in combined.columns:
        combined = combined.drop_duplicates(subset=['source_file'], keep='last')
    combined = combined.reset_index(drop=True)

    os.makedirs(os.path.dirname(REAL_TRAINING_DATA_PATH), exist_ok=True)
    try:
        combined.to_csv(REAL_TRAINING_DATA_PATH, index=False)
    except (PermissionError, OSError) as e:
        print(f"Notice: Reading existing real training data ({len(combined)} rows); file write skipped ({e}).")
    return combined


def load_constitutional_training_data():
    """Loads the constitutional training corpus and derives priority labels with
    the same court-priority policy used everywhere else.

    This CSV was built for LLM fine-tuning (category reasoning summaries), but its
    `description` + categorical features are valuable out-of-domain training text
    for the Decision Tree too.
    """
    if not os.path.exists(CONSTITUTIONAL_DATA_PATH):
        return pd.DataFrame()
    df = pd.read_csv(CONSTITUTIONAL_DATA_PATH)
    if df.empty or 'priority' in df.columns:
        return df

    # Truncate long judgment texts to match the PDF-row convention (~2500 chars)
    # so TF-IDF stays tractable.
    if 'description' in df.columns:
        df['description'] = df['description'].fillna('').astype(str).str[:2500]

    priorities = []
    for _, row in df.iterrows():
        features = {
            'crime_type': row.get('crime_type', 'Non-Violent'),
            'severity': row.get('severity', 'No Injury'),
            'vulnerability': row.get('vulnerability', 'Low'),
            'influence': row.get('influence', 'Low'),
            'case_category': row.get('case_category', 'General Civil'),
            'plain_summary': row.get('plain_summary', ''),
            'description': row.get('description', ''),
        }
        priorities.append(infer_priority_label(features))
    df['priority'] = priorities
    return df

def enrich_synthetic_data(df):
    """Adds legal-domain style samples so the tree learns the real report categories."""
    templates = [
        # Category, crime_type, severity, vulnerability, influence, priority, description
        ("Excise/Tax", "Non-Violent", "No Injury", "Low", "High", "Medium",
         "A manufacturer challenges central excise duty, tariff classification, cenvat credit denial, refund claim, and assessable value fixed by a public authority."),
        ("Excise/Tax", "Non-Violent", "No Injury", "Low", "High", "Medium",
         "A taxpayer disputes GST assessment, input tax credit reversal, penalty order, and demand notice issued by the tax department."),
        ("Excise/Tax", "Non-Violent", "No Injury", "Low", "High", "Medium",
         "An assessee appeals against service tax demand, interest, and penalty for alleged short payment of service tax on taxable services."),
        ("Customs/Import-Export", "Non-Violent", "No Injury", "Low", "High", "Medium",
         "An importer challenges customs seizure of goods, bill of entry rejection, duty drawback denial, and release of seized goods by DRI."),
        ("Customs/Import-Export", "Non-Violent", "No Injury", "Low", "High", "Medium",
         "A trader appeals against confiscation of imported goods, penalty under Customs Act, and valuation of goods by customs authorities."),
        ("Customs/Import-Export", "Non-Violent", "No Injury", "Low", "High", "Medium",
         "An exporter claims duty drawback, rebate, and advance authorization benefits for export of goods under foreign trade policy."),
        ("Company/Winding Up", "Non-Violent", "No Injury", "Low", "Low", "Low",
         "A company petition concerns winding up, liquidation, shareholders, directors, creditors, and distribution of company assets."),
        ("Company/Winding Up", "Non-Violent", "No Injury", "Low", "High", "Medium",
         "A company dispute involves a public institution, official liquidator, secured creditor, shareholders, and company management rights."),
        ("Company/Winding Up", "Non-Violent", "No Injury", "Medium", "High", "Medium",
         "A petition under sections 397 and 398 Companies Act alleging oppression and mismanagement by majority shareholders against minority."),
        ("Company/Winding Up", "Non-Violent", "No Injury", "Low", "High", "Medium",
         "An NCLT petition for corporate insolvency resolution process against a corporate debtor by a financial creditor."),
        ("Insolvency/Debt", "Financial", "No Injury", "Low", "Low", "Low",
         "An insolvency petition concerns unpaid debt, creditor claims, debtor inability to pay, and decree enforcement."),
        ("Insolvency/Debt", "Financial", "No Injury", "Medium", "High", "Medium",
         "An insolvency matter involves significant debt, creditors, institutional influence, livelihood pressure, and debtor fairness."),
        ("Insolvency/Debt", "Financial", "No Injury", "Low", "Low", "Low",
         "A debt recovery application filed before DRT for recovery of loan amount, interest, and costs against guarantor and borrower."),
        ("Insolvency/Debt", "Financial", "No Injury", "Low", "Low", "Low",
         "A SARFAESI proceeding initiated by secured creditor for enforcement of security interest against defaulting borrower's assets."),
        ("Property/Land", "Property", "No Injury", "Medium", "Low", "Medium",
         "A property dispute concerns land possession, tenancy, mortgage, premises, livelihood, and lawful ownership."),
        ("Property/Land", "Property", "No Injury", "Medium", "High", "Medium",
         "An eviction petition filed by landlord against tenant for arrears of rent and bonafide requirement of premises."),
        ("Property/Land", "Property", "No Injury", "High", "Low", "Medium",
         "A land acquisition matter where poor farmers seek enhanced compensation for acquired agricultural land."),
        ("Property/Land", "Property", "No Injury", "High", "High", "Medium",
         "An encroachment dispute involving government land, scheduled tribe families facing eviction from ancestral property."),
        ("Criminal/Violent", "Violent", "Fatal", "High", "Low", "High",
         "A violent criminal case involves assault, murder, fatal injury, vulnerable victim, weapon, and immediate life risk."),
        ("Criminal/Violent", "Violent", "Fatal", "High", "High", "High",
         "A murder case involving a politically influential accused, fatal stabbing, vulnerable victim from marginalized community."),
        ("Criminal/Violent", "Violent", "Major", "High", "Low", "High",
         "A case involving sexual assault or rape. The victim was subjected to assault without consent. Constitutional rights against exploitation apply."),
        ("Criminal/Violent", "Violent", "Major", "High", "Low", "High",
         "A domestic violence case where a woman was subjected to cruelty by husband and in-laws, causing grievous injury and mental trauma."),
        ("Criminal/Violent", "Violent", "Minor", "Medium", "High", "Medium",
         "A criminal intimidation and assault case where a powerful person threatened and physically attacked a complainant."),
        ("Criminal/Violent", "Violent", "Fatal", "High", "Low", "High",
         "A dacoity and robbery case where armed assailants killed the victim and looted property. Life risk and public safety concern."),
        ("Criminal/Violent", "Violent", "Major", "High", "Low", "High",
         "A kidnapping and abduction case. The victim was taken forcibly and held for ransom. Mental trauma and life threat involved."),
        ("Constitutional/Writ", "Non-Violent", "No Injury", "Low", "High", "Medium",
         "A writ petition under Article 226 challenging the constitutional validity of a government notification affecting fundamental rights."),
        ("Constitutional/Writ", "Non-Violent", "No Injury", "Low", "High", "Medium",
         "A habeas corpus petition filed seeking production of a person illegally detained by state authorities."),
        ("Constitutional/Writ", "Non-Violent", "No Injury", "Medium", "High", "Medium",
         "A PIL filed in public interest alleging violation of environmental laws affecting health and livelihood of poor communities."),
        ("General Civil", "Non-Violent", "No Injury", "Low", "Low", "Low",
         "An ordinary civil dispute concerns contract interpretation, petition, order, judgment, and no urgent harm."),
        ("General Civil", "Non-Violent", "No Injury", "Low", "Low", "Low",
         "A consumer complaint alleging deficiency in service and unfair trade practice against a company."),
        ("General Civil", "Non-Violent", "No Injury", "Low", "Low", "Low",
         "A civil suit for specific performance of contract, claiming damages and breach of agreement."),
        ("General Civil", "Non-Violent", "No Injury", "Low", "Low", "Low",
         "An arbitration application seeking appointment of arbitrator and enforcement of arbitration agreement between parties."),
        ("General Civil", "Non-Violent", "No Injury", "Medium", "Low", "Medium",
         "A family law dispute concerning divorce, child custody, maintenance, and alimony. Vulnerability of spouse and children considered."),
    ]

    # Cross-category Article 21 boundary exemplars & non-fatal legal-idiom controls:
    # Ensures CART learns structured `severity == Fatal -> High` across civil/property/debt
    # categories (even when `influence == Low`), and does not misfire on idioms like "fatal defect".
    boundary_templates = [
        ("Property/Land", "Property", "Fatal", "Low", "Low", "High",
         "Agricultural boundary dispute escalated into a fatal attack during harvest crop demarcation, causing loss of life."),
        ("Property/Land", "Property", "Fatal", "Low", "Low", "High",
         "Illegal structural demolition over a disputed residential plot caused a fatal wall collapse killing the occupant."),
        ("Property/Land", "Property", "Fatal", "Low", "Low", "High",
         "Co-sharers in a rural partition suit clashed over land possession, resulting in a fatal injury recorded in post-mortem."),
        ("Property/Land", "Property", "Fatal", "High", "Low", "High",
         "Forcible eviction of an elderly widow tenant from ancestral homestead caused fatal trauma and loss of life under Article 21."),
        ("Property/Land", "Property", "Fatal", "High", "Low", "High",
         "Dispossession violence targeting scheduled-tribe marginal landholders resulted in fatal arson of the family dwelling."),
        ("Property/Land", "Property", "Fatal", "High", "Low", "High",
         "Disputed agricultural tenement assault against an indigent minor family culminated in fatal injuries requiring immediate listing."),
        ("Property/Land", "Property", "Major", "High", "Low", "High",
         "Vulnerable elderly occupier sustained grievous fractures during unlawful eviction from disputed residential premises."),
        ("Property/Land", "Property", "Major", "High", "Low", "High",
         "Scheduled-caste smallholder suffered major bodily trauma during forcible blockade of homestead property rights."),
        ("Property/Land", "Property", "Major", "High", "Low", "High",
         "Dependent child and female tenant suffered severe burn injuries during illegal demolition dispute over leased land."),
        ("General Civil", "Non-Violent", "Fatal", "Low", "Low", "High",
         "Wrongful death compensation appeal under Fatal Accidents Act arising from uninsulated high-tension overhead cable collapse."),
        ("General Civil", "Non-Violent", "Fatal", "Low", "Low", "High",
         "Civil tort negligence claim alleging post-operative clinical failure resulted in fatal patient death at nursing home."),
        ("General Civil", "Non-Violent", "Fatal", "Low", "Low", "High",
         "Public works contractor safety lapse during trench excavation triggered a fatal collapse under Article 21 duty of care."),
        ("Insolvency/Debt", "Financial", "Fatal", "Low", "Low", "High",
         "Unlawful coercive recovery harassment against defaulting small borrower precipitated a fatal medical crisis."),
        ("Insolvency/Debt", "Financial", "Fatal", "Low", "Low", "High",
         "Wrongful confiscation of essential medical life-support clinic hardware during credit default led to fatal patient harm."),
        ("Insolvency/Debt", "Financial", "Fatal", "Low", "Low", "High",
         "Intimidating recovery blockade around agrarian borrower premises resulted in fatal cardiac emergency during seizure."),
        ("Constitutional/Writ", "Non-Violent", "Fatal", "Low", "High", "High",
         "Article 21 writ petition seeking judicial inquiry into fatal custodial death during preventive police detention."),
        ("Constitutional/Writ", "Non-Violent", "Fatal", "Low", "High", "High",
         "Writ of mandamus invoking right to life after fatal starvation and denial of statutory ration card assistance."),
        ("Constitutional/Writ", "Non-Violent", "Fatal", "Low", "High", "High",
         "Article 226 urgent petition addressing fatal hospital oxygen disruption at state-run district medical ward."),
        ("Excise/Tax", "Non-Violent", "No Injury", "High", "High", "Medium",
         "GST adjudication appeal contending that omission of mandatory hearing constitutes a fatal procedural flaw in demand notice without physical harm."),
        ("Excise/Tax", "Non-Violent", "No Injury", "High", "High", "Medium",
         "Customs tariff tribunal petition arguing fatal jurisdictional delay invalidates fiscal confiscation order with zero physical injury."),
        ("Excise/Tax", "Non-Violent", "No Injury", "Low", "High", "Medium",
         "Manufacturer appeals central excise show-cause demand claiming fatal breach of statutory limitation period without any bodily harm."),
        ("Excise/Tax", "Non-Violent", "No Injury", "Low", "High", "Medium",
         "Assessee challenges CENVAT reversal demand on the ground of fatal absence of prior sanction, purely monetary tax dispute."),
        ("Insolvency/Debt", "Financial", "No Injury", "Low", "High", "Medium",
         "Commercial IBC resolution appeal arguing fatal non-service of demand notice under Section 8 with no physical injury."),
        ("Insolvency/Debt", "Financial", "No Injury", "Low", "High", "Medium",
         "Corporate borrower disputes DRT auction order citing fatal procedural defect under SARFAESI notices with zero harm."),
        ("Insolvency/Debt", "Financial", "No Injury", "Low", "Low", "Low",
         "Ordinary bilateral debt recovery suit contested over fatal court-fee deficiency and purely pecuniary accounting difference."),
        ("Insolvency/Debt", "Financial", "No Injury", "Low", "Low", "Low",
         "Civil money decree objection alleging fatal lack of territorial jurisdiction on commercial invoice ledger, no injury."),
        ("Property/Land", "Property", "Major", "Low", "Low", "Medium",
         "Commercial leasehold boundary demolition caused grievous fracture injuries to adult site supervisor with low vulnerability and balanced standing."),
        ("Property/Land", "Property", "Major", "Medium", "Low", "Medium",
         "Suburban partition wall failure inflicted severe spinal trauma on adult co-owner with moderate vulnerability and neutral influence."),
        ("General Civil", "Non-Violent", "Major", "Low", "Low", "Medium",
         "Civil highway compensation suit following warehouse collision causing serious orthopedic disability to insured adult appellant with low vulnerability."),
        ("General Civil", "Non-Violent", "Major", "Medium", "Low", "Medium",
         "Bilateral factory liability claim involving incapacitating surgical burns to adult contractor with medium vulnerability and low party influence."),
    ]

    rows = []
    for idx in range(80):
        category, crime, severity, vulnerability, influence, priority, description = templates[idx % len(templates)]
        rows.append({
            'case_id': f"LEGAL_SYN_{idx:04d}",
            'description': description,
            'case_category': category,
            'crime_type': crime,
            'severity': severity,
            'vulnerability': vulnerability,
            'influence': influence,
            'priority': priority,
        })

    for idx, (category, crime, severity, vulnerability, influence, priority, description) in enumerate(boundary_templates):
        rows.append({
            'case_id': f"LEGAL_BOUND_{idx:04d}",
            'description': description,
            'case_category': category,
            'crime_type': crime,
            'severity': severity,
            'vulnerability': vulnerability,
            'influence': influence,
            'priority': priority,
        })

    enriched_df = pd.DataFrame(rows)
    return pd.concat([df, enriched_df], ignore_index=True)

def stage(msg):
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)

def train_model():
    # ---- Assemble the full training corpus ----
    stage('assemble corpus: synthetic + legal templates')
    df = pd.read_csv(SYNTHETIC_DATA_PATH)
    if 'case_category' not in df.columns:
        df['case_category'] = 'General Civil'

    df = enrich_synthetic_data(df)

    # Real judgments (downloaded HC PDFs + root PDFs) — kept once (no naive
    # repetition): their value is genuine out-of-domain language, and the honest
    # evaluation below proves whether the tree generalizes to them.
    stage('assemble corpus: real judgments (root PDFs + downloaded HC)')
    real_df = build_real_report_training_data('.')
    n_real = len(real_df)
    if not real_df.empty:
        df = pd.concat([df, real_df], ignore_index=True)
        print(f"Added {n_real} real judgment rows (root PDFs + downloaded HC judgments).")
    else:
        print("No real judgment rows found; trained with synthetic/legal template data only.")

    # Constitutional training corpus (category-reasoning texts) — derives labels
    # with the same priority policy, adding more realistic legal vocabulary.
    stage('assemble corpus: constitutional')
    const_df = load_constitutional_training_data()
    n_const = len(const_df)
    if not const_df.empty:
        df = pd.concat([df, const_df], ignore_index=True)
        print(f"Added {n_const} constitutional training rows (labels derived by policy).")

    # Defensive: cap every description at the PDF-row convention (~2500 chars)
    # so TF-IDF stays bounded regardless of corpus origin.
    if 'description' in df.columns:
        df['description'] = df['description'].fillna('').astype(str).str[:2500]

    # ---- Deduplicate training corpus across features + description ----
    stage('deduplicate training corpus')
    n_before = len(df)
    df = df.drop_duplicates(
        subset=['case_category', 'crime_type', 'severity', 'vulnerability', 'influence', 'description']
    ).reset_index(drop=True)
    n_after = len(df)
    print(f"Deduplicated training corpus: {n_before} -> {n_after} rows ({n_before - n_after} duplicates removed).")
    stage(f'full deduplicated corpus shape: {df.shape}')

    # ---- Feature engineering with One-Hot Encoding ----
    STRUCTURED_COLS = ['case_category', 'crime_type', 'severity', 'vulnerability', 'influence']
    ENC_KEYS = {'case_category': 'category', 'crime_type': 'crime', 'severity': 'severity',
                'vulnerability': 'vulnerability', 'influence': 'influence'}

    CATEGORICAL_CATEGORIES = {
        'case_category': [
            'Company/Winding Up', 'Constitutional/Writ', 'Criminal/Violent',
            'Customs/Import-Export', 'Excise/Tax', 'General Civil',
            'Insolvency/Debt', 'Property/Land'
        ],
        'crime_type': ['Financial', 'Non-Violent', 'Property', 'Violent'],
        'severity': ['Fatal', 'Major', 'Minor', 'No Injury'],
        'vulnerability': ['High', 'Low', 'Medium'],
        'influence': ['High', 'Low'],
    }

    def get_ohe():
        return OneHotEncoder(
            categories=[CATEGORICAL_CATEGORIES[c] for c in STRUCTURED_COLS],
            handle_unknown='ignore',
            sparse_output=False
        )

    def encode_frame(data, ohe=None, tfidf=None, is_fit=True):
        """Encodes structured categoricals via One-Hot Encoding + TF-IDF text."""
        if is_fit:
            ohe = get_ohe()
            ohe_features = ohe.fit_transform(data[STRUCTURED_COLS])
        else:
            ohe_features = ohe.transform(data[STRUCTURED_COLS])

        ohe_cols = list(ohe.get_feature_names_out(STRUCTURED_COLS))
        ohe_df = pd.DataFrame(ohe_features, columns=ohe_cols, index=data.index)

        # LabelEncoders for priority & backward compatibility
        local_encoders = {}
        for col in STRUCTURED_COLS:
            le = LabelEncoder()
            le.fit(CATEGORICAL_CATEGORIES[col])
            local_encoders[ENC_KEYS[col]] = le

        le_priority = LabelEncoder()
        le_priority.fit(['High', 'Low', 'Medium'])
        local_encoders['priority'] = le_priority

        priority_map = {'High': 0, 'Low': 1, 'Medium': 2}
        y = data['priority'].map(priority_map).fillna(1).astype(int)

        if is_fit:
            tfidf = TfidfVectorizer(max_features=220, stop_words='english', ngram_range=(1, 2), min_df=1)
            text_features = tfidf.fit_transform(data['description']).toarray()
        else:
            text_features = tfidf.transform(data['description']).toarray()
        text_df = pd.DataFrame(text_features, columns=tfidf.get_feature_names_out(), index=data.index)

        X = pd.concat([ohe_df, text_df], axis=1)
        return X, y, local_encoders, tfidf, ohe

    def build_tree():
        return DecisionTreeClassifier(
            max_depth=8,
            min_samples_leaf=3,
            class_weight='balanced',
            random_state=42
        )

    # Real-judgment rows are the ones with a source_file (root PDFs + downloaded HC).
    is_real = df['source_file'].notna() if 'source_file' in df.columns else pd.Series(False, index=df.index)
    n_real = int(is_real.sum())

    # ---- HONEST EVALUATION 1: out-of-domain real-judgment holdout ----
    # Train on everything EXCEPT the real judgments; test on real judgments only.
    print("\n===== HONEST EVALUATION: real-judgment holdout =====")
    train_df = df[~is_real].copy().reset_index(drop=True)
    test_df = df[is_real].copy().reset_index(drop=True)

    stage(f'holdout: train on {len(train_df)} rows, test on {len(test_df)} real rows')
    X_train_h, y_train_h, enc_h, tfidf_h, ohe_h = encode_frame(train_df, is_fit=True)
    clf_h = build_tree()
    clf_h.fit(X_train_h, y_train_h)
    stage('holdout: fit done, predicting')

    # Build the holdout feature frame with the TRAIN-fitted transformers.
    X_test_h, y_test_h, _, _, _ = encode_frame(test_df, ohe=ohe_h, tfidf=tfidf_h, is_fit=False)
    # Align columns to the training frame (missing cols default to 0)
    for col in X_train_h.columns:
        if col not in X_test_h.columns:
            X_test_h[col] = 0
    X_test_h = X_test_h[X_train_h.columns]

    y_pred_h = clf_h.predict(X_test_h)

    holdout_accuracy = accuracy_score(y_test_h, y_pred_h)
    holdout_report = classification_report(
        y_test_h, y_pred_h,
        target_names=enc_h['priority'].classes_,
        zero_division=0,
    )
    print(f"Real-judgment holdout rows: {len(test_df)}")
    print(f"Holdout accuracy (honest): {holdout_accuracy:.4f}")
    print(holdout_report)

    # ---- HONEST EVALUATION 2: stratified k-fold cross-validation on full corpus ----
    print("\n===== HONEST EVALUATION: 5-fold stratified CV =====")
    try:
        from case_priority_system.scripts.model_validation import cross_validate_raw, encoded_split
    except ImportError:
        from model_validation import cross_validate_raw, encoded_split
    stage('CV: running 5 folds')
    cv_scores = cross_validate_raw(df, encode_frame, build_tree)
    cv_mean = float(np.mean(cv_scores))
    stage('CV: done')
    print(f"CV accuracy per fold: {[f'{s:.4f}' for s in cv_scores]}")
    print(f"CV mean accuracy: {cv_mean:.4f}")

    # ---- Final model: train on the FULL corpus (incl. real judgments) ----
    stage('final: encoding full corpus with One-Hot Encoding')
    X, y, le_dict, tfidf, ohe = encode_frame(df.copy(), is_fit=True)
    le_priority = le_dict['priority']

    # In-distribution random split for continuity with earlier reports.
    train_split, test_split = train_test_split(
        df, test_size=0.2, random_state=42, stratify=df['priority']
    )
    X_train, X_test, y_train, y_test = encoded_split(
        train_split.reset_index(drop=True), test_split.reset_index(drop=True), encode_frame
    )

    clf = build_tree()
    clf.fit(X_train, y_train)

    y_pred = clf.predict(X_test)
    accuracy = accuracy_score(y_test, y_pred)
    report = classification_report(y_test, y_pred, target_names=le_priority.classes_)
    print("\nModel Evaluation (in-distribution split):")
    print(f"Accuracy: {accuracy:.4f}")
    print(report)

    # The deployed bundle is fitted on the full corpus only AFTER evaluation.
    clf.fit(X, y)
    tree_rules = export_text(clf, feature_names=list(X.columns))
    print("\nDecision Tree Rules:")
    print(tree_rules)

    report_text = (
        f"Training rows (deduplicated): {len(df)}\n"
        f"  synthetic + legal templates: {int((~is_real).sum() - n_const)}\n"
        f"  constitutional training rows: {n_const}\n"
        f"  real judgment rows: {n_real} (root PDFs + downloaded High Court judgments)\n\n"
        f"===== HONEST EVALUATION: out-of-domain real-judgment holdout =====\n"
        f"Holdout rows: {len(test_df)} | Accuracy: {holdout_accuracy:.4f}\n"
        f"{holdout_report}\n\n"
        f"===== HONEST EVALUATION: 5-fold stratified CV =====\n"
        f"CV per-fold accuracy: {[f'{s:.4f}' for s in cv_scores]}\n"
        f"CV mean accuracy: {cv_mean:.4f}\n\n"
        f"===== In-distribution split (for continuity) =====\n"
        f"Accuracy: {accuracy:.4f}\n"
        f"{report}\n\n"
        f"===== Decision Tree Rules =====\n"
        f"{tree_rules}\n"
    )

    scratch_dir = os.environ.get("ANAVAYA_SCRATCH", r"C:\Users\Yeshwanth\.gemini\antigravity-cli\brain\fee4464e-747c-4266-a02c-0c9ce5a061a9\scratch")
    os.makedirs(scratch_dir, exist_ok=True)

    try:
        with open(TRAINING_REPORT_PATH, 'w', encoding='utf-8') as f:
            f.write(report_text)
        print(f"Training report saved to {TRAINING_REPORT_PATH}")
    except (PermissionError, OSError) as e:
        scratch_report = os.path.join(scratch_dir, "training_report.txt")
        with open(scratch_report, 'w', encoding='utf-8') as f:
            f.write(report_text)
        print(f"Training report saved to scratch: {scratch_report} ({e})")

    # Save models, encoders, and one-hot encoder
    os.makedirs('case_priority_system/models', exist_ok=True)
    bundle_data = {
        'model': clf,
        'tfidf': tfidf,
        'ohe': ohe,
        'encoders': {
            'category': le_dict['category'],
            'crime': le_dict['crime'],
            'severity': le_dict['severity'],
            'vulnerability': le_dict['vulnerability'],
            'influence': le_dict['influence'],
            'priority': le_priority
        },
        'feature_names': list(X.columns)
    }

    try:
        with open(MODEL_PATH, 'wb') as f:
            pickle.dump(bundle_data, f)
        print(f"\nModel saved to {MODEL_PATH}")
    except (PermissionError, OSError) as e:
        scratch_model = os.path.join(scratch_dir, "priority_classifier.pkl")
        with open(scratch_model, 'wb') as f:
            pickle.dump(bundle_data, f)
        print(f"\nModel saved to scratch: {scratch_model} ({e})")

if __name__ == "__main__":
    train_model()
