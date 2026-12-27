"""Independent synthetic training corpus, authored for the public demo."""
import json, pathlib, unicodedata
import numpy as np
from sklearn.feature_extraction.text import CountVectorizer
from sklearn.linear_model import LogisticRegression
examples={
"reattempt":["Please deliver on another day","Can you bring the parcel tomorrow morning","I can receive it on Tuesday","kal dobara bhejo","parson delivery karna","कल फिर से भेजिए","मैं दोपहर को मिलूँगा","try again in the evening"],
"address_update":["I need to correct my shipping address","Wrong street on the label","Please update my postal code","mera pata badal gaya","pincode theek kar do","पता गलत है","नया पता लिखें","Delivery location needs correcting"],
"prepaid":["Can I pay digitally","Switch to online payment","I have no cash but can use UPI","online payment chahiye","cash nahi hai upi chalega","ऑनलाइन भुगतान करना है","नकद की जगह यूपीआई","Send a digital payment option"],
"rto":["Cancel the parcel","I no longer want this order","Return it to the sender","order cancel karo","parcel nahi chahiye","ऑर्डर रद्द करें","पार्सल वापस भेजें","I refuse delivery"],
"opt_out":["Please unsubscribe me","Do not contact me again","Stop sending messages","message mat bhejo","mujhe contact mat karo","संदेश भेजना बंद करें","मुझे संपर्क न करें","Remove me from your messaging list"],
"redirect":["I want to speak to a person","Transfer me to customer support","Connect me to a human operator","agent se baat karni hai","human help chahiye","किसी इंसान से बात कराएं","सहायता प्रतिनिधि बुलाएं","Please escalate this to support"],
"close_politely":["This is very annoying","I am extremely frustrated with you","Your service is terrible","bahut pareshan kar diya","ye service bekar hai","बहुत परेशान हूँ","सेवा बहुत खराब है","I am angry about this experience"],
"no_promise":["I am not sure yet","Maybe later I will decide","I cannot confirm anything right now","abhi kuch pakka nahi","dekhte hain baad mein","अभी निश्चित नहीं है","मैं बाद में बताऊंगा","I cannot commit to a time"]}
def grams(t):
 t=" "+" ".join(unicodedata.normalize("NFKC",t).lower().split())+" "
 return [t[i:i+n] for n in range(3,6) for i in range(len(t)-n+1)]
x=[];y=[]
for label, phrases in examples.items():
 for phrase in phrases: x.append(phrase); y.append(label)
vec=CountVectorizer(analyzer=grams,binary=True,min_df=1,max_features=2800)
model=LogisticRegression(C=0.55,max_iter=1000,random_state=42).fit(vec.fit_transform(x),y)
artifact=dict(version="synthetic-public-char-logreg-v1",labels=model.classes_.tolist(),vocab={k:int(v) for k,v in vec.vocabulary_.items()},weights=np.round(model.coef_,6).tolist(),bias=np.round(model.intercept_,6).tolist(),trainingRows=len(x))
root=pathlib.Path(__file__).resolve().parents[1]
(root/"src/lib/agent/model/intent.json").write_text(json.dumps(artifact,ensure_ascii=False,separators=(",",":"))+"\n")
print("Trained public synthetic classifier:",len(x),"examples")
