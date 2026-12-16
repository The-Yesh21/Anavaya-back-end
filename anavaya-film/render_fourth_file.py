"""Render The Fourth File from the narration, public demo, and workspace capture."""
from pathlib import Path
from functools import lru_cache
import json
import math
import subprocess
import tempfile

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.io import wavfile
from scipy.signal import butter, sosfilt

D = Path(__file__).resolve().parent
CASE = json.loads((D.parent / "fixtures/dashboard/cases/ANV-2026-0051.json").read_text(encoding="utf8"))
W, H, FPS, LENGTH = 1280, 720, 25, 65
PAPER, INK, STEEL, CRIMSON = "#f6f2ea", "#192e42", "#526e82", "#92354a"
FONT = Path("C:/Windows/Fonts")


@lru_cache(None)
def font(size, face):
    return ImageFont.truetype(str(FONT / (face + ".ttf")), int(size))


def ease(t):
    t = max(0, min(1, t))
    return t*t*(3-2*t)


def text(d, xy, value, size, color=INK, face="segoeui"):
    d.text(xy, value, font=font(size, face), fill=color, anchor="lt")


def plate(d, box, fill, outline=None, radius=10):
    d.rounded_rectangle(tuple(map(int, box)), radius, fill, outline, width=2)


def folder(d, x, y, w, h, title, index):
    plate(d, (x+5,y+10,x+w+5,y+h+10), "#b9b9af")
    plate(d, (x,y-14,x+w*.29,y+25), STEEL)
    plate(d, (x,y,x+w,y+h), "#faf7ee", "#8e9aa0")
    text(d,(x+24,y+21),index,19,STEEL,"consola")
    text(d,(x+24,y+57),title,32,INK,"georgia")
    for n in range(3):
        d.line((x+25,y+118+n*15,x+w*(.78-.08*n),y+118+n*15),fill="#b5babc",width=2)


rng = np.random.default_rng(47)
yy, xx = np.mgrid[:H,:W]
glow = np.exp(-((xx-900)/530)**2-((yy-270)/400)**2)
grain = rng.normal(0,0.85,(H,W))
def texture(base, lift):
    arr = np.array(base)+glow[:,:,None]*np.array(lift)+grain[:,:,None]
    return Image.fromarray(np.uint8(np.clip(arr,0,255)))


day = texture([239,235,225],[13,12,12])
night = texture([15,30,45],[17,29,34])
capture = Image.open(D / "Fourth-file-dashboard.png").convert("RGB")
capture = capture.crop((0,0,capture.width,min(capture.height,int(capture.width*.52))))
capture.thumbnail((1056,405), Image.Resampling.LANCZOS)
trace = CASE["case_level"]["path_steps"]["steps"]
output = D / "Anavaya - The Fourth File.mp4"


def frame(t):
    dark = 30.92 <= t < 54.8 or t >= 60.5
    img = (night if dark else day).copy()
    d = ImageDraw.Draw(img)
    fg, muted = (PAPER,"#adc0ca") if dark else (INK,STEEL)
    text(d,(58,32),"ANAVAYA   /   CONCEPT FILM",16,muted,"consola")
    if t < 10.3:
        text(d,(74,142),"The fourth",82,INK,"georgia")
        text(d,(74,234),"file.",112,INK,"georgia")
        text(d,(79,450),"INTAKE   /   ARRIVAL ORDER",17,STEEL,"consola")
        for i,label in enumerate(["Land petition","Civil filing","Debt claim","Police report"]):
            p=ease((t-.18-i*.62)/.7)
            x=575+i*36+(1-p)*725
            y=158+i*63
            folder(d,x,y,405,176,label,f"FILE   /   0{i+1}")
    elif t < 18.16:
        u=t-10.3
        text(d,(76,140),"First in line.",86,INK,"georgia")
        for i in range(4):
            x=81+i*288
            plate(d,(x,332,x+251,465),INK if i==0 else PAPER,STEEL)
            text(d,(x+24,362),f"0{i+1}",57,PAPER if i==0 else INK,"consola")
        width=int(1118*ease((u-1.2)/2.3))
        d.line((81,478,81+width,478), fill=STEEL,width=3)
        if u>3.2:
            text(d,(75,518+18*(1-ease(u-3.2))),"Which file needs attention first?",43,INK,"georgia")
    elif t < 30.92:
        u=t-18.16
        text(d,(74,103),"Reading the evidence",61,INK,"georgia")
        for i,l in enumerate(["Case record","First information report","Police report"]):
            p=ease((u-.35*i)/.9)
            folder(d,90+i*21-(1-p)*490,218+i*54,450,183,l,"04   /   EVIDENCE")
        d.line((590,371,590+int(90*ease((u-2)/1.2)),371),fill=STEEL,width=3)
        for i,(k,v) in enumerate([("READER","Local language model"),("OUTPUT","Structured facts"),("SEVERITY",CASE["case_level"]["features"]["severity"])]):
            p=ease((u-[2.0,4.6,9.4][i])/.6)
            y=220+i*115; x=704+(1-p)*600
            text(d,(x,y),k,17,STEEL,"consola");text(d,(x,y+26),v,34,INK,"georgia")
    elif t < 43.78:
        u=t-30.92
        text(d,(75,102),"The decision tree",64,fg,"georgia")
        text(d,(78,196),"RECORDED PATH   /   DEMONSTRATION CASE 0051",17,muted,"consola")
        nodes=["Violent case type?","No injury?","Minor severity?"]
        for i,question in enumerate(nodes):
            x=78+i*382; y=319
            p=ease((u-.6-i*1.45)/.8)
            if i:
                d.line((x-94,y+45,x-94+92*p,y+45),fill=muted,width=3)
            if p>0:
                plate(d,(x,y+(1-p)*25,x+285,y+117+(1-p)*25),"#243c50","#68849a")
                text(d,(x+16,y+20+(1-p)*25),question,25,fg)
                text(d,(x+16,y+69+(1-p)*25),trace[i]["result"].upper(),21,muted,"consola")
        if u>9.45:
            p=ease((u-9.45)/.23);y=492+(1-p)*38
            plate(d,(820,y,1185,y+88),CRIMSON)
            text(d,(851,y+20),"HIGH PRIORITY",43,PAPER,"segoeuib")
    elif t < 54.8:
        u=t-43.78
        text(d,(71,88),"A reviewable record",57,fg,"georgia")
        if u<4.72:
            for i,label in enumerate(["Extracted facts","Priority + tree path","Rule-based constitutional analysis"]):
                x=91+(1-ease((u-i*.5)/.75))*1250
                y=212+i*97
                text(d,(x,y),f"0{i+1}  /",22,muted,"consola");text(d,(x+106,y-7),label,40,fg)
        else:
            y=196+int(48*(1-ease((u-4.72)/.65)))
            img.paste(capture,((W-capture.width)//2,y))
            text(d,(89,625),"ANAVAYA DASHBOARD   /   PUBLIC DEMONSTRATION RECORD",16,muted,"consola")
    elif t < 60.5:
        u=t-54.8
        for i in range(3):
            folder(d,90+i*32,213+i*44,363,154,["Land petition","Civil filing","Debt claim"][i],f"FILE   /   0{i+1}")
        x=190+470*ease(u/1.8)
        folder(d,x,347-144*ease(u/1.8),405,192,"Police report","FILE   /   04")
        plate(d,(x+26,354-144*ease(u/1.8)+135,x+214,530-144*ease(u/1.8)),CRIMSON)
        text(d,(x+40,499-144*ease(u/1.8)),"HIGH PRIORITY",19,PAPER,"segoeuib")
    else:
        text(d,(80,229),"Anavaya",126,fg,"georgia")
        text(d,(88,428),"Case priority, with a reason you can inspect.",35,muted)
    if 18.16 <= t < 30.92:
        text(d,(78,618),"FastAPI intake   /   PDF text   /   Ollama reader or rule-based fallback",20,STEEL,"consola")
    elif 30.92 <= t < 43.78:
        text(d,(78,618),"Merged case facts   /   CART classifier   /   Recorded decision path",20,muted,"consola")
    for cut in (10.3,18.16,30.92,43.78,54.8,60.5):
        # A passing sheet covers the cut, then reveals the next composition.
        if abs(t-cut)<.26:
            x=int(-1500+3000*ease((t-cut+.26)/.52))
            d.polygon([(x,0),(x+1430,0),(x+1360,H),(x-70,H)],fill="#e6e2d8")
            d.line([(x+1430,0),(x+1360,H)],fill=STEEL,width=3)
            break
    d.line((58,673,1222,673),fill=muted,width=1)
    d.line((58,673,58+1164*t/LENGTH,673),fill=fg,width=3)
    return img


def soundtrack(path):
    sr, voice = wavfile.read(D / "The-fourth-file-narration.wav")
    mix=np.zeros(LENGTH*sr); mix[:len(voice)]=voice.astype(float)/32768*.88
    def add(start,signal):
        i=round(start*sr); n=min(len(signal),len(mix)-i); mix[i:i+n]+=signal[:n]
    for i,t in enumerate([.7,1.32,1.94,2.56,10.3,18.16,20,22.8,27.7,32.1,33.55,35,48.5,56.5]):
        z=np.arange(round(.32*sr))/sr
        noise=sosfilt(butter(2,[900,5300],btype="bandpass",fs=sr,output="sos"),rng.normal(0,1,len(z)))
        add(t,.06*noise*np.sin(np.pi*z/.32)**2*np.exp(-8*z))
    z=np.arange(round(.45*sr))/sr
    add(40.59,.24*np.sin(2*np.pi*(83*z+1.5*(1-np.exp(-22*z))))*np.exp(-15*z))
    for t,note in [(1,146.83),(10.3,110),(18.16,146.83),(30.92,130.81),(43.78,146.83),(60.5,196)]:
        z=np.arange(4*sr)/sr
        add(t,.027*np.sin(np.pi*z/4)**2*(np.sin(2*np.pi*note*z)+.45*np.sin(2*np.pi*note*1.5*z)))
    wavfile.write(path,sr,np.int16(32767*mix/max(1,np.max(np.abs(mix))/.94)))


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        audio=Path(tmp)/"mix.wav"
        soundtrack(audio)
        args=["ffmpeg","-hide_banner","-loglevel","error","-y","-f","rawvideo","-pix_fmt","rgb24","-s",f"{W}x{H}","-r",str(FPS),"-i","pipe:0","-i",str(audio),"-c:v","libx264","-preset","veryfast","-crf","18","-pix_fmt","yuv420p","-c:a","aac","-b:a","160k","-movflags","+faststart",str(output)]
        with subprocess.Popen(args,stdin=subprocess.PIPE) as encoder:
            for i in range(LENGTH*FPS):
                encoder.stdin.write(frame(i/FPS).tobytes())
            encoder.stdin.close()
            if encoder.wait(): raise RuntimeError("Film encode failed")
