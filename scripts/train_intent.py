"""Train a tiny, offline first-turn intent model (NOT a rescue-success predictor).
Requires Python 3.10+ and scikit-learn 1.8.0, NumPy. No external API or data.
Reproducibly exports a character-ngram binary-feature linear classifier for TypeScript.
"""
import json, pathlib, unicodedata
import numpy as np
from collections import Counter
from sklearn.feature_extraction.text import CountVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, f1_score, confusion_matrix, classification_report
ROOT=pathlib.Path(__file__).resolve().parents[1]
def norm(t): return " ".join(unicodedata.normalize("NFKC",t).lower().split())
def grams(t):
    t=" "+norm(t)+" "
    return [t[i:i+n] for n in range(3,6) for i in range(len(t)-n+1)]
def load(name):
    entries=[json.loads(x) for x in (ROOT/"data"/name).read_text().splitlines() if x]
    return [(r["customer_turns"][0],r["gold"]["action"]) for r in entries if r["customer_turns"] and r["gold"]["action"]]
train=load("sample_conversations.jsonl")
x,y=zip(*train)
vec=CountVectorizer(analyzer=grams,binary=True,min_df=2,max_features=2800)
X=vec.fit_transform(x)
model=LogisticRegression(C=0.55,max_iter=1000,random_state=42)
model.fit(X,y)
artifact={"version":"pilot-first-turn-char-3-5-logreg-v1","labels":model.classes_.tolist(),"vocab":{k:int(v) for k,v in vec.vocabulary_.items()},"weights":np.round(model.coef_,6).tolist(),"bias":np.round(model.intercept_,6).tolist(),"trainingRows":len(train)}
(ROOT/"src/lib/agent/model/intent.json").write_text(json.dumps(artifact,ensure_ascii=False,separators=(",",":"))+"\n")
majority=Counter(y).most_common(1)[0][0]
report=["# Offline intent model evaluation","","Character 3–5 gram binary features + multinomial logistic regression (scikit-learn).",
"Trained on first customer turns with nonempty action labels from the supplied pilot conversations. Gold labels are conversation outcomes, so this is a proxy for intent, not ground truth turn-level annotation.",
"No-reply and unlabeled/ambiguous examples are excluded from these scores. The same pilot templates repeat; training accuracy is not independent. Both holdout files were supplied with the previous implementation, are small and not real independent customer traffic.",
"Raw softmax scores are **uncalibrated**; never interpret them as rescue probability or consent. The product treats this model as advisory or a proposal-only fallback; the deterministic policy still owns every write.",
f"Training rows: {len(train)}; features: {len(vec.vocabulary_)}; majority baseline: {majority}. Fixed model seed 42.",""]
for name in ["sample_conversations.jsonl","holdout_conversations.jsonl","holdout2_conversations.jsonl"]:
    records=load(name); a,b=zip(*records); Z=vec.transform(a); pred=model.predict(Z); prob=model.predict_proba(Z).max(axis=1)
    high=prob>=.80
    report.extend([f"## {name}",f"- Eligible first turns: {len(b)}",f"- Accuracy: {accuracy_score(b,pred):.1%}",f"- Macro F1: {f1_score(b,pred,average='macro',zero_division=0):.3f}",f"- Majority baseline accuracy: {accuracy_score(b,[majority]*len(b)):.1%}",f"- Score ≥ 0.80: {high.sum()}/{len(b)}; accuracy at threshold: {accuracy_score(np.array(b)[high],pred[high]):.1%}" if high.any() else "- No examples reach 0.80 score", "", "Per-class metrics:", "~~~",classification_report(b,pred,zero_division=0), "~~~","Confusion matrix (rows gold, columns predicted):","~~~",str(sorted(set(b)|set(pred))),str(confusion_matrix(b,pred,labels=sorted(set(b)|set(pred)))),"~~~",""])
(ROOT/"docs/ML_MODEL_EVALUATION.md").write_text("\n".join(report))
print("Exported model and evaluation report",len(train),len(vec.vocabulary_))
