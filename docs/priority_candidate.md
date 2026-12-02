# Case-priority candidate · 3 December 2026

The candidate is a deterministic CART tree. Evaluation starts with extracted facts. Scores on judgments measure agreement with the project's policy labels. Intake extraction, translation and agreement with judicial reviewers require separate evaluation.

## Reproduce from the repository root

```powershell
python -m case_priority_system.scripts.collect_priority_judgments
python -m case_priority_system.scripts.train_priority_candidate
```

Collection uses the project's PDF extractor and policy labeler on disjoint batches from [KanoonGPT Indian case laws](https://huggingface.co/datasets/KanoonGPT/indian-case-laws). Downloads can fail or change. Keep the local CSV snapshots fixed for comparisons. The collector skips existing files. Ordered legal words pass through an allowlist. Names, dates, docket fields, filenames and free text are omitted from new exports. This loses context. Filename hashes support matching across batches and are linkable, so store the data privately. Source and scrubbed-description checks cannot rule out related proceedings or near duplicates.

The training command writes candidate.pkl and audit.json under case_priority_system/models/priority_candidate. It uses the serving bundle's fixed categorical schema, adds an explicit blank severity, and fits a fresh text vocabulary on training data. The serving model stays in place.

## Accounting and interpretation

The first 198 additional judgments span 13 courts. A fixed priority-stratified split assigns 158 to training and 40 to evaluation. Together with 421 retained legacy rows, historical training covers 34 High, 479 Medium and 66 Low. Constitutional/writ matters account for 303, customs for five and General Civil for zero. Region and language are often unknown. Judgment language differs from police and public intake.

Training also uses existing templates and combinations across the five categorical features. Split template text families and boundary combinations before augmentation. Include urgent language across priorities, Hindi and Kannada requests, abbreviated, mistyped, multi-paragraph, empty and partially structured variants. These constructed prompts provide limited multilingual exposure. Full multilingual reporting and contested human decisions remain unvalidated. Some boundary combinations are uncommon. Masking a decisive fact may leave identical inputs with different labels.

Before augmentation the training counts are 946 High, 2,245 Medium and 727 Low. Oversampling favors smaller category/channel/region/language groups within each minority tier. Final counts are 5,060 per tier including repeats. Oversampling does not increase independent evidence.

The 1,050-judgment benchmark informed development. The 40-case partition was excluded from the final fit after exploratory training. The separate 229-judgment evaluation batch was collected after model choices were made. It contains nine High cases. The original model previously trained on the template corpus, limiting comparisons on those rows.

Both trees match all policy labels on the 229 complete records. With seeded noise, the candidate matches 213 and the current tree 200. Medium-to-Low errors fall from 29 to 13 and Low-to-Medium errors rise from zero to three. Removing severity on the older benchmark reduces High recall from 58/77 to 55/77, with one High-to-Low error. Keep the candidate offline pending a missing-facts review workflow and independent human evaluation. Use the audit's per-tier precision, recall, support and confusion matrices, including the court and vulnerability breakdowns. Treat zero-support cells as unmeasured.

## Weekly resolved-case review

A reviewer exports append-only CSV batches to a private directory. Use one row per resolved matter, including appeals and revisions under the same stable source identity. Record only intake-time facts, the original model priority and an independently adjudicated final priority. Reconcile contested labels before export. Remove identifiers from text and use broad groups for metadata. Use the same SHA-256 source key as an existing judgment where applicable.

```csv
source_digest,status,pii_checked,split,channel,region,language,case_category,crime_type,severity,vulnerability,influence,description,model_priority,priority
```

Set status to resolved, pii_checked to yes and split to train or test. Use High, Medium or Low and the existing feature vocabulary. Leave missing features empty. Reserve approximately 20% of new matters per priority, spreading each tier across regions, channels and categories. Keep related proceedings together. Preserve the input directory and output ledger between runs.

Run weekly after export from the repository root, substituting private paths.

```powershell
python -m case_priority_system.scripts.train_priority_candidate --reviews D:/private/resolved --out D:/private/priority-review
```

The importer checks recorded split membership and logs disagreements by digest. Training disagreements receive one extra copy before balancing. Test disagreements stay in evaluation. Review every missed High and subgroup support before considering deployment. The repository's expert packet had zero completed priority ratings at this run. The weekly import is operator-run and requires a real adjudicated export.

## Missing severity follow-up

The severity_retry audit removes the generated summary and category vocabulary before masking severity. It measures a second pass of the existing extractor on the remaining excerpt. Only Major or Fatal suggestions are tried. The simulation accepts all proposals. Human confirmation remains necessary because keywords can refer to negated, historical or unrelated harm. The reference policy also uses this extractor, which limits independence.

On 1,050 benchmark records, High recall rose from 55/77 to 63/77, with 20 false High flags in each run. Three of 45 proposals disagreed with recorded severity. On the separate 229 word-filtered records, both runs caught eight of nine High cases. Each set still had one High-to-Low error. The dashboard prompts reviewers to verify unknown or No Injury values because earlier extraction used No Injury as a default. This prompt is advisory.

## Expanded historical snapshot

Run python -m case_priority_system.scripts.expand_priority_judgments after the original collection, then python -m case_priority_system.scripts.train_priority_candidate --expanded. Expanded output goes to models/priority_candidate/expanded under case_priority_system. The snapshot is local and frozen. Source throttling limited the last batches. Future downloads may differ.

The collector caps contributions at 125 per court, strips generated summaries and category terms, and excludes matching source hashes, available court/docket pairs and excerpts with at least 80% Jaccard overlap of four-word sequences. Some earlier partitions lack docket metadata. Counts describe records, and related proceedings may remain.

The batch adds 1,484 judgments across 20 courts and seven extracted categories. Constitutional/writ accounts for 665, customs for eight and General Civil for zero. The priority-stratified split adds 1,187 training records (67 High) and 297 test records (17 High). The resulting 3,382 historical records include 16 legacy local PDFs whose provenance was not independently verified. Training contains 1,766 and evaluation 1,616.

On the 297 new holdouts the expanded tree matched all complete policy labels. With simulated noise it matched 278, compared with 274 for the original candidate and 257 for the serving tree. With severity blank it caught eight of 17 High cases, compared with ten for both earlier trees. The expanded candidate remains offline. Human-assigned priorities are still needed for independent validation.
