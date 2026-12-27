import model from "./model/intent.json";

/** Local learned classifier. Scores are uncalibrated and can only suggest a next step. */
export function learnedIntent(text:string) {
  const tokens=[..." "+text.normalize("NFKC").toLowerCase().trim().replace(/\s+/gu," ")+" "];
  const features=new Set<number>();
  const vocab=model.vocab as Record<string,number>;
  for(let n=3;n<=5;n++) for(let i=0;i+n<=tokens.length;i++){
    const id=vocab[tokens.slice(i,i+n).join("")];
    if(typeof id==="number") features.add(id);
  }
  if(features.size<4) return null;
  const scores=model.weights.map((w,i)=>model.bias[i]+[...features].reduce((sum,j)=>sum+w[j],0));
  const max=Math.max(...scores), exp=scores.map(x=>Math.exp(x-max)), total=exp.reduce((a,b)=>a+b,0);
  const i=scores.indexOf(max);
  return {intent:model.labels[i],score:exp[i]/total,features:features.size,model:model.version};
}
