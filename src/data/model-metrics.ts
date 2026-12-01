// GENERATED FILE - DO NOT EDIT BY HAND.
// Written by case_priority_system/scripts/evaluate_model.py from the shipped
// models/priority_classifier.pkl. Re-run that script to refresh:
//     python case_priority_system/scripts/evaluate_model.py
// Every figure the landing page publishes comes from here, so the site can
// never quote an accuracy the model did not actually score.

export type ClassMetric = {
  label: string;
  precision: number;
  recall: number;
  f1: number;
  support: number;
};

export type ModelMetrics = {
  generatedAt: string;
  model: {
    type: string;
    max_depth: number | null;
    actual_depth: number;
    leaves: number;
    n_features: number;
    classes: string[];
  };
  corpus: {
    total_rows: number;
    synthetic_and_templates: number;
    real_judgments: number;
    constitutional: number;
    class_distribution: Record<string, number>;
  };
  headline: {
    holdoutAccuracy: number;
    holdoutRows: number;
    holdoutMacroF1: number;
    cvMeanAccuracy: number;
    cvStd: number;
    cvFolds: number;
    policyFidelity: number;
    policyMacroF1: number;
    baselineAccuracy: number;
    baselineClass: string;
  };
  confusionMatrix: { labels: string[]; matrix: number[][] };
  perClass: ClassMetric[];
  holdoutPerClass: ClassMetric[];
  cvPerFold: number[];
  caveat: string;
};

export const MODEL_METRICS: ModelMetrics = {
  "generatedAt": "2026-12-01T13:00:20+00:00",
  "model": {
    "type": "DecisionTreeClassifier (CART)",
    "max_depth": 8,
    "actual_depth": 8,
    "leaves": 21,
    "n_features": 241,
    "classes": [
      "High",
      "Low",
      "Medium"
    ]
  },
  "corpus": {
    "total_rows": 4207,
    "synthetic_and_templates": 2610,
    "real_judgments": 426,
    "constitutional": 1532,
    "class_distribution": {
      "Medium": 2179,
      "High": 1164,
      "Low": 864
    }
  },
  "headline": {
    "holdoutAccuracy": 0.9671361502347418,
    "holdoutRows": 426,
    "holdoutMacroF1": 0.9302511680735176,
    "cvMeanAccuracy": 0.9985731272294889,
    "cvStd": 0.002305674129567806,
    "cvFolds": 5,
    "policyFidelity": 0.9997623009270263,
    "policyMacroF1": 0.9997307050929171,
    "baselineAccuracy": 0.5179462800095079,
    "baselineClass": "Medium"
  },
  "confusionMatrix": {
    "labels": [
      "High",
      "Low",
      "Medium"
    ],
    "matrix": [
      [
        1164,
        0,
        0
      ],
      [
        0,
        864,
        0
      ],
      [
        0,
        1,
        2178
      ]
    ]
  },
  "perClass": [
    {
      "label": "High",
      "precision": 1.0,
      "recall": 1.0,
      "f1": 1.0,
      "support": 1164
    },
    {
      "label": "Low",
      "precision": 0.9988439306358381,
      "recall": 1.0,
      "f1": 0.9994216310005783,
      "support": 864
    },
    {
      "label": "Medium",
      "precision": 1.0,
      "recall": 0.9995410738871042,
      "f1": 0.999770484278173,
      "support": 2179
    }
  ],
  "holdoutPerClass": [
    {
      "label": "High",
      "precision": 0.6818181818181818,
      "recall": 1.0,
      "f1": 0.8108108108108109,
      "support": 30
    },
    {
      "label": "Low",
      "precision": 1.0,
      "recall": 1.0,
      "f1": 1.0,
      "support": 40
    },
    {
      "label": "Medium",
      "precision": 1.0,
      "recall": 0.9606741573033708,
      "f1": 0.9799426934097422,
      "support": 356
    }
  ],
  "cvPerFold": [
    1.0,
    1.0,
    0.9940546967895363,
    0.9988109393579072,
    1.0
  ],
  "caveat": "Ground-truth labels are produced by infer_priority_label(), a codified court-priority policy derived from CONSTITUTION_GUIDELINES.md - not by human judicial annotation. These scores therefore measure how faithfully the tree reproduces that written policy, which is exactly the auditability property the system is designed for. They are not a claim about agreement with judges."
};
