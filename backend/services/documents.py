"""Private Storage + bounded extraction. All object paths originate from authenticated database records."""
import asyncio
from collections import Counter
from io import BytesIO
import csv
import json
import os
import re
import sys
from uuid import uuid4
from zipfile import ZipFile
from pathlib import Path

from fastapi import HTTPException
from PIL import Image, ImageOps
from defusedxml import ElementTree

MIME = {"txt":"text/plain","csv":"text/csv","pdf":"application/pdf","png":"image/png","jpg":"image/jpeg",
        "jpeg":"image/jpeg","docx":"application/vnd.openxmlformats-officedocument.wordprocessingml.document"}


def image_data(raw, mime):
    expected = "PNG" if mime == "image/png" else "JPEG"
    with Image.open(BytesIO(raw), formats=[expected]) as photo:
        if photo.width*photo.height > 12_000_000 or getattr(photo,"n_frames",1)!=1:
            raise ValueError()
        photo=ImageOps.exif_transpose(photo).convert("RGB")
        photo.thumbnail((1920,1920))
        out=BytesIO()
        photo.save(out,format="JPEG",quality=88)
        return out.getvalue()


def extract(raw,ext):
    pages=[]
    if ext in ("png","jpeg","jpg"):
        image_data(raw,MIME[ext])
        return []
    if ext=="pdf":
        from pypdf import PdfReader
        if not raw.startswith(b"%PDF-") or b"%%EOF" not in raw[-2048:]:
            raise ValueError()
        pdf=PdfReader(BytesIO(raw))
        if pdf.is_encrypted or len(pdf.pages)>150:
            raise ValueError()
        for i,page in enumerate(pdf.pages,1):
            pages.append((i,page.extract_text() or ""))
            if sum(len(s) for _,s in pages)>500000:
                raise ValueError()
    elif ext=="docx":
        with ZipFile(BytesIO(raw)) as z:
            if len(z.infolist())>1000 or sum(i.file_size for i in z.infolist())>32_000_000:
                raise ValueError()
            if any(i.filename.lower().endswith("vbaproject.bin") for i in z.infolist()):
                raise ValueError()
            body=ElementTree.fromstring(z.read("word/document.xml"))
            pages=[(None,"\n".join("".join(t.text or "" for t in p.findall(".//{*}t")) for p in body.findall(".//{*}p")))]
            if not pages[0][1].strip():
                pages=[(None,"\n".join(t.text or "" for t in body.findall(".//{*}t")))]
    elif ext in ("txt","csv"):
        text=raw.decode("utf-8-sig")
        if "\0" in text or len(text)>500000:
            raise ValueError()
        if ext=="csv":
            reader=csv.reader(text.splitlines())
            head=next(reader)
            if not head or len(head)>200: raise ValueError()
            count=0
            from decimal import Decimal, InvalidOperation
            totals=[Decimal(0) for _ in head]
            numeric=[True]*len(head)
            for row in reader:
                if not row: continue
                count+=1
                for n in range(len(head)):
                    if n>=len(row) or not numeric[n]: continue
                    try:
                        val=Decimal(row[n].strip())
                        if not val.is_finite() or abs(val)>10**15 or val.as_tuple().exponent < -8: raise ValueError()
                        totals[n]+=val
                    except (InvalidOperation,ValueError):
                        numeric[n]=False
            text=f"CSV • {count} data rows • {len(head)} columns\nNumeric totals: "+", ".join(
                f"{head[i]} = {totals[i]}" for i,v in enumerate(numeric) if v)+"\n"+text
        pages=[(None,text)]
    else: raise ValueError()
    chunks=[]
    for page,body in pages:
        text=body.replace("\0","").strip()
        for i in range(0,len(text),1350):
            if text[i:i+1500].strip():
                chunks.append({"page":page,"body":text[i:i+1500]})
    if not chunks or len(chunks)>512 or sum(len(c["body"]) for c in chunks)>580000:
        raise ValueError()
    return chunks


def worker():
    try:
        if sys.platform=="linux":
            import resource
            resource.setrlimit(resource.RLIMIT_AS,(768*1024**2,768*1024**2))
            resource.setrlimit(resource.RLIMIT_CPU,(10,10))
        chunks=extract(sys.stdin.buffer.read(10485761),sys.argv[1])
        sys.stdout.buffer.write(json.dumps(chunks,ensure_ascii=False).encode())
    except Exception:
        sys.exit(1)


async def parse(raw,ext):
    # Keep application keys out of the parser process.
    env={k:v for k,v in os.environ.items() if k.upper() in {"SYSTEMROOT","TEMP","TMP","TMPDIR","PATH","LANG","WINDIR","LD_LIBRARY_PATH"}}
    proc=await asyncio.create_subprocess_exec(sys.executable,"-I",str(Path(__file__).resolve()),ext,
        env=env,stdin=asyncio.subprocess.PIPE,stdout=asyncio.subprocess.PIPE,stderr=asyncio.subprocess.DEVNULL)
    try:
        async with asyncio.timeout(20):
            data,_=await proc.communicate(raw)
        if proc.returncode: raise ValueError()
        return json.loads(data)
    except (ValueError,TimeoutError):
        raise HTTPException(422,"Use a valid static image up to 12 MP, UTF-8 text, DOCX or a text PDF up to 150 pages. Scanned or encrypted files need conversion first.") from None
    finally:
        if proc.returncode is None:
            proc.kill()
            await proc.wait()


async def storage(db,token,method,path,raw=None,mime=None):
    import httpx
    headers={"Authorization":"Bearer "+token,"apikey":db.config.supabase_anon_key.get_secret_value()}
    if mime: headers["Content-Type"]=mime
    url=db.config.supabase_url+"/storage/v1/object/pa-documents/"+path
    try:
        r=await db.client.request(method,url,headers=headers,content=raw,timeout=35)
    except httpx.HTTPError:
        raise HTTPException(503,"Storage could not be reached. Refresh Documents to check the result.") from None
    if method=="DELETE" and r.status_code==404: return None
    if not r.is_success:
        raise HTTPException(502,"Storage rejected this request. Check the private bucket and its policies.")
    return r.content


async def doc(db,token,key,action,info=None):
    value=await db.call("/rest/v1/rpc/pa_doc",token,{"p_id":str(key),"p_action":action,"p_info":info or ([] if action=="ready" else {})})
    if not value: raise HTTPException(404,"Document unavailable or still processing.")
    return value


async def upload(db,token,name,raw):
    suffix=name.rsplit(".",1)[-1].lower()
    if not raw or not name.isprintable() or "/" in name or "\\" in name or "." not in name or suffix not in MIME:
        raise HTTPException(422,"Choose a PDF, DOCX, UTF-8 TXT or CSV, JPG or PNG.")
    chunks=await parse(raw,suffix)
    uid=str(uuid4())
    meta=await doc(db,token,uid,"create",{"name":name,"mime":MIME[suffix],"size":len(raw)})
    await storage(db,token,"POST",meta["object_path"],raw,MIME[suffix])
    return await doc(db,token,uid,"ready",chunks)


def rank(parts,query,limit=6):
    words=Counter(w for w in re.findall(r"[\w\u0b80-\u0bff]+",query.lower()) if len(w)>2)
    def score(chunk):
        text=chunk["text"].lower()
        return sum(min(text.count(w),4)*len(w) for w in words)
    hits=sorted(parts,key=score,reverse=True)
    if len(hits)<=limit: return hits
    if max(map(score,hits),default=0)==0 or re.search("summari|overview|compare|translate|முழு",query,re.I):
        return [parts[round(i*(len(parts)-1)/(limit-1))] for i in range(limit)]
    return hits[:limit]


async def retrieve(db,token,keys,question):
    sources=[]; images=[]
    for num,key in enumerate(dict.fromkeys(keys),1):
        data=await doc(db,token,key,"read")
        if data["mime_type"].startswith("image/"):
            raw=await storage(db,token,"GET",data["object_path"])
            images.append(await asyncio.to_thread(image_data,raw,data["mime_type"]))
            sources.append((f"D{num} image",data["original_name"],"Image "+str(len(images))))
        else:
            for c in rank(data["parts"],question):
                label=f"D{num} "+("page "+str(c["page"])+" " if c["page"] else "")+"part "+str(c["part"])
                sources.append((label,data["original_name"],c["text"]))
    return sources,images


if __name__=="__main__":
    worker()
