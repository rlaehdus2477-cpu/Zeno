import json, re, os, subprocess, hashlib
from PIL import Image
UA="Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36"
d=json.load(open('monge-out/products.json'))
dry={k:p for k,p in d.items() if re.search(r'\d(\.\d)?\s*kg',p['names'][0] if p['names'] else '',re.I) and not re.search(r'샘플|벳솔루션',p['names'][0])}
os.makedirs('monge-out/detail',exist_ok=True);os.makedirs('monge-out/pack',exist_ok=True);os.makedirs('monge-out/ocr',exist_ok=True)
seen={}
index={}
for k,p in sorted(dry.items(),key=lambda x:int(x[0])):
    det=[u for u in p['imgs'] if '/upload/S201808015b61b8958f183/' in u and 'channel-review' not in u and not u.endswith('5b61bd11c6b9b.png')]
    det=[u.replace('cdn-optimized.imweb.me','cdn.imweb.me') for u in det]
    files=[]
    for u in det:
        h=hashlib.md5(u.encode()).hexdigest()[:10]
        if h not in seen:
            raw='/tmp/'+h
            subprocess.run(['curl','-sS','-L','-A',UA,'--max-time','60','-o',raw,u])
            try:
                im=Image.open(raw).convert('RGB')
                if im.width>860:im=im.resize((860,round(im.height*860/im.width)))
                im.save('monge-out/detail/'+h+'.jpg','JPEG',quality=72)
                subprocess.run(['tesseract','monge-out/detail/'+h+'.jpg','monge-out/ocr/'+h,'-l','kor+eng','--psm','4'],capture_output=True)
                seen[h]={'url':u,'size':[im.width,im.height]}
            except Exception as e:
                seen[h]={'url':u,'error':str(e)}
        files.append(h)
    # 제품 사진 (og)
    if p.get('og'):
        raw='/tmp/og'+k
        subprocess.run(['curl','-sS','-L','-A',UA,'--max-time','60','-o',raw,p['og']])
        try:
            im=Image.open(raw);im.load();im.convert('RGB').save('monge-out/pack/'+k+'.jpg','JPEG',quality=85)
        except Exception as e:print('og fail',k,e)
    index[k]={'name':p['names'][0],'cats':p['cats'],'og':p.get('og'),'detail':files,'url':'https://www.mongekorea.co.kr'+p['href']}
json.dump({'products':index,'images':seen},open('monge-out/detail-index.json','w'),ensure_ascii=False,indent=1)
print(len(index),'products',len(seen),'unique images')
