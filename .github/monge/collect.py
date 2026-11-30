import re, json, os, subprocess, html, urllib.parse, io
from PIL import Image
UA="Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36"
BASE="https://www.mongekorea.co.kr"
def get(url):
    r=subprocess.run(["curl","-sS","-L","-A",UA,"--max-time","40",url],capture_output=True)
    return r.stdout
cats={"dog-monge":"/monge","dog-mono":"/41","dog-bwild":"/bwild","dog-special":"/59","cat-monge":"/monge-cat","cat-mono":"/42","cat-bwild":"/bwild-cat","cat-lechat":"/60"}
os.makedirs("monge-out/img",exist_ok=True)
products={}
for cat,path in cats.items():
    for page in range(1,4):
        h=get(BASE+path+("" if page==1 else "/?page=%d"%page)).decode("utf-8","ignore")
        found=0
        for m in re.finditer(r'href="(/(?:[\w-]+/)?\?idx=\d+|/shop_view/\?idx=\d+)"[^>]*>(.*?)</a>',h,re.S):
            href=m.group(1); idx=re.search(r'idx=(\d+)',href).group(1)
            txt=re.sub(r'<[^>]+>',' ',m.group(2)); txt=html.unescape(re.sub(r'\s+',' ',txt)).strip()
            p=products.setdefault(idx,{"idx":idx,"href":href,"cats":[],"names":[]})
            if cat not in p["cats"]:p["cats"].append(cat)
            if txt and txt not in p["names"]:p["names"].append(txt)
            found+=1
        if found==0:break
# 상세 페이지
for idx,p in products.items():
    h=get(BASE+p["href"]).decode("utf-8","ignore")
    t=re.search(r'<title>(.*?)</title>',h,re.S); p["title"]=html.unescape(t.group(1).strip()) if t else ""
    og=re.search(r'property="og:image" content="([^"]+)"',h); p["og"]=og.group(1) if og else ""
    imgs=[]
    for u in re.findall(r'(https://cdn(?:-optimized)?\.imweb\.me/(?:upload|thumbnail)/[^"\'\s)]+?\.(?:jpe?g|png|gif|webp))',h,re.I):
        u=html.unescape(u)
        if u not in imgs:imgs.append(u)
    p["imgs"]=imgs
    txt=re.sub(r'<script.*?</script>|<style.*?</style>',' ',h,flags=re.S)
    txt=html.unescape(re.sub(r'\s+',' ',re.sub(r'<[^>]+>',' ',txt)))
    p["text"]=txt[:6000]
json.dump(products,open("monge-out/products.json","w"),ensure_ascii=False,indent=1)
print(len(products),"products")
