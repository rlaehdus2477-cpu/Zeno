import json,re,os,subprocess,html,hashlib,urllib.parse
from PIL import Image,ImageChops
UA="Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36"
def get(u):
    r=subprocess.run(['curl','-sS','-L','-A',UA,'--max-time','40','-H','Accept-Language: ko-KR,ko;q=0.9',u],capture_output=True);return r.stdout
os.makedirs('photo-out/img',exist_ok=True)
miss=json.load(open('.github/photo/missing.json'))
pages={}
def page(u):
    if u not in pages:pages[u]=get(u).decode('utf-8','ignore')
    return pages[u]
def absu(base,u):return urllib.parse.urljoin(base,html.unescape(u))
res={}
for p in miss:
    u=p['url'];h=page(u) if u else ''
    og=re.search(r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']([^"\']+)',h) or re.search(r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\']og:image',h)
    imgs=[]
    for m in re.finditer(r'<img\b[^>]*>',h,re.I):
        tag=m.group(0);src=re.search(r'(?:data-src|src)=["\']([^"\']+)',tag);alt=re.search(r'alt=["\']([^"\']*)',tag)
        if src and not src.group(1).startswith('data:'):imgs.append([absu(u,src.group(1)),html.unescape(alt.group(1)) if alt else ''])
    res[p['id']]={'og':absu(u,og.group(1)) if og else '','imgs':imgs[:80],'title':(re.search(r'<title>(.*?)</title>',h,re.S).group(1).strip() if re.search(r'<title>(.*?)</title>',h,re.S) else '')[:120]}
    if og:
        raw='/tmp/'+p['id']
        subprocess.run(['curl','-sS','-L','-A',UA,'--max-time','60','-o',raw,absu(u,og.group(1))])
        try:
            im=Image.open(raw);im.load();im=im.convert('RGB')
            bg=Image.new('RGB',im.size,im.getpixel((0,0)));bb=ImageChops.difference(im,bg).convert('L').point(lambda v:255 if v>16 else 0).getbbox()
            if bb:im=im.crop((max(0,bb[0]-8),max(0,bb[1]-8),min(im.width,bb[2]+8),min(im.height,bb[3]+8)))
            im.thumbnail((450,450));im.save('photo-out/img/'+p['id']+'.webp','WEBP',quality=86,method=6)
            res[p['id']]['saved']=list(im.size)
        except Exception as e:res[p['id']]['err']=str(e)
json.dump(res,open('photo-out/result.json','w'),ensure_ascii=False,indent=1)
# 목록형 페이지(오리젠 두원펫, 퓨리나 PPVD) 원본 HTML 보관
for u in ['https://www.doowonpet.co.kr/orijen/','https://www.purinapetcare.co.kr/ppvd/pro_plan.php','https://apac.orijenpetfoods.com/ko-KR/dogs/','https://apac.orijenpetfoods.com/ko-KR/cats/','https://apac.orijenpetfoods.com/ko-KR/dog/','https://apac.orijenpetfoods.com/ko-KR/cat/']:
    open('photo-out/'+re.sub(r'\W+','_',u)[:80]+'.html','w').write(page(u))
print(sum(1 for v in res.values() if 'saved' in v),'saved of',len(res))
